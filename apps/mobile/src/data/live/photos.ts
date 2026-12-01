// Moving the pictures themselves, apart from the data, so the camera never waits: a photo taken
// here is kept as it came, made smaller (2048 on the long side) a couple of minutes later, signal
// or not, so a week of photos with no signal still fits on the phone, and uploaded to the private
// photos bucket when there is a signal; once it is up, its row says where it is, and the other
// phones bring it down to show it. Each photo's file on this phone is in photo_files.
//
// An iPhone moves the app's folder with every update of the app, so the address written down for
// a picture goes stale though the picture is still there. When the app opens, the list is put
// right first: each picture gets its address in the folder as it is today, one that is on the
// server and not on the phone is brought down again, and one an earlier build gave up sending
// (it looked for it at its old address) is sent.

import { PHOTO_FOLDER, repairPhotoFiles, type KeptFile } from '@punch/core';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { config } from '../config';
import { photoHere, photoHome } from '../photoFiles';
import { supabase } from '../powersync/supabase';
import { db } from './db';

export const BUCKET = 'photos';
const LONG_SIDE = 2048;
/** A plan sheet keeps more of its detail: its room names are small. */
const PLAN_LONG_SIDE = 4096;

type Row = Record<string, unknown>;

let running = false;
let again = false;
let timer: ReturnType<typeof setInterval> | null = null;
let unwatch: (() => void) | null = null;
/** Pictures that would not come down: tried again the next time the app opens. */
const missing = new Set<string>();
/** A photo is made smaller once it has been on the phone this long: Claude may still be reading it as it came. */
const SHRINK_AFTER_MS = 2 * 60_000;
/** How many are made smaller at a time, so the phone is never busy for long. */
const SHRINK_AT_ONCE = 10;
/** The list of photo files was put right since the app opened. */
let repaired = false;

function folder(): Directory {
  const dir = new Directory(Paths.document, PHOTO_FOLDER);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

async function accessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

const authHeaders = (token: string) => ({ Authorization: `Bearer ${token}`, apikey: config.supabaseAnonKey });

/** A storage path in a URL, each part escaped. */
const inUrl = (path: string) => path.split('/').map(encodeURIComponent).join('/');

/** The picture made smaller for sending and keeping, as a new file next to it; the original if that fails. */
async function smaller(id: string, uri: string, most = LONG_SIDE): Promise<string> {
  try {
    const whole = await ImageManipulator.manipulate(uri).renderAsync();
    const long = Math.max(whole.width, whole.height);
    const image =
      long > most
        ? await ImageManipulator.manipulate(uri)
            .resize(whole.width >= whole.height ? { width: most } : { height: most })
            .renderAsync()
        : whole;
    const saved = await image.saveAsync({ compress: 0.75, format: SaveFormat.JPEG });
    const kept = new File(folder(), `${id}-up.jpg`);
    if (kept.exists) kept.delete();
    await new File(saved.uri).move(kept);
    return kept.uri;
  } catch (e) {
    console.warn('Making a photo smaller', e);
    return uri;
  }
}

/** The picture made smaller and kept in its place, the one as it came deleted. Its file from then on. */
async function keepSmaller(id: string, uri: string, kind: 'photo' | 'plan'): Promise<string> {
  if (uri.endsWith('-up.jpg')) return uri;
  const small = await smaller(id, uri, kind === 'plan' ? PLAN_LONG_SIDE : LONG_SIDE);
  if (small === uri) return uri;
  await db.execute('UPDATE photo_files SET uri = ? WHERE id = ?', [small, id]);
  try {
    new File(uri).delete();
  } catch {
    // Kept as it came; the smaller one is what shows from now on.
  }
  return small;
}

/** Whether the picture is on this phone. An address the phone cannot read counts as not here. */
const exists = (uri: string): boolean => {
  try {
    return uri !== '' && new File(uri).exists;
  } catch {
    return false;
  }
};

/**
 * Puts the phone's list of photo files right, once each time the app opens: see the top of this
 * file. Nothing here needs a signal.
 */
async function repairFiles(): Promise<void> {
  if (repaired) return;
  const rows = await db.getAll<Row>(
    `SELECT f.id, f.uri, f.uploaded, p.storage_path, p.removed FROM photo_files f JOIN photos p ON p.id = f.id
     UNION ALL
     SELECT f.id, f.uri, f.uploaded, s.storage_path, s.removed FROM photo_files f JOIN plan_sheets s ON s.id = f.id`,
  );
  const files: KeptFile[] = rows.map((r) => ({
    id: String(r.id),
    uri: String(r.uri ?? ''),
    uploaded: Number(r.uploaded) === 1,
    onServer: typeof r.storage_path === 'string' && r.storage_path !== '',
    removed: Number(r.removed) === 1,
  }));
  const repairs = repairPhotoFiles(files, photoHome(), exists);
  if (repairs.length > 0) {
    await db.writeTransaction(async (tx) => {
      for (const fix of repairs) {
        if (fix.forget) {
          await tx.execute('DELETE FROM photo_files WHERE id = ?', [fix.id]);
          continue;
        }
        if (fix.uri) await tx.execute('UPDATE photo_files SET uri = ? WHERE id = ?', [fix.uri, fix.id]);
        if (fix.sendAgain) await tx.execute('UPDATE photo_files SET uploaded = 0 WHERE id = ?', [fix.id]);
      }
    });
  }
  repaired = true;
}

/** Makes the pictures waiting to go up smaller, a few at a time, with no signal needed. */
async function shrinkWaiting(): Promise<void> {
  // As days: the photo's time is as the phone wrote it, in any of the forms the database reads.
  const before = Date.now() / 86_400_000 + 2_440_587.5 - SHRINK_AFTER_MS / 86_400_000;
  const rows = await db.getAll<Row>(
    `SELECT f.id, f.uri, 'photo' AS kind FROM photo_files f JOIN photos p ON p.id = f.id
       WHERE f.uploaded = 0 AND p.removed = 0 AND f.uri NOT LIKE '%-up.jpg' AND julianday(p.created_at) < ?
     UNION ALL
     SELECT f.id, f.uri, 'plan' AS kind FROM photo_files f JOIN plan_sheets s ON s.id = f.id
       WHERE f.uploaded = 0 AND s.removed = 0 AND f.uri NOT LIKE '%-up.jpg' AND julianday(s.created_at) < ?
     LIMIT ${SHRINK_AT_ONCE}`,
    [before, before],
  );
  for (const r of rows) {
    const uri = photoHere(String(r.uri ?? ''));
    if (exists(uri)) await keepSmaller(String(r.id), uri, r.kind === 'plan' ? 'plan' : 'photo');
  }
}

/** Sends one picture up. False when it could not go (no signal, or signed out): the rest wait too. */
async function upload(token: string, r: Row, kind: 'photo' | 'plan' = 'photo'): Promise<boolean> {
  const id = String(r.id);
  const table = kind === 'plan' ? 'plan_sheets' : 'photos';
  // In the folder as it is today: the address written down may be from before an update.
  let uri = photoHere(String(r.uri ?? ''));
  if (!exists(uri)) {
    // The picture is gone from this phone: there is nothing to send.
    await db.execute('UPDATE photo_files SET uploaded = 1 WHERE id = ?', [id]);
    return true;
  }
  uri = await keepSmaller(id, uri, kind);
  const path = kind === 'plan' ? `${String(r.job_id)}/plans/${id}.jpg` : `${String(r.job_id)}/${id}.jpg`;
  const result = await new File(uri).upload(`${config.supabaseUrl}/storage/v1/object/${BUCKET}/${inUrl(path)}`, {
    httpMethod: 'POST',
    headers: { ...authHeaders(token), 'Content-Type': 'image/jpeg', 'x-upsert': 'false' },
    mimeType: 'image/jpeg',
  });
  // Already there: an earlier try landed before the signal dropped.
  const up = (result.status >= 200 && result.status < 300) || /already exists|duplicate/i.test(result.body);
  if (!up) {
    console.warn('Uploading a photo', result.status, result.body);
    return false;
  }
  await db.writeTransaction(async (tx) => {
    await tx.execute(`UPDATE ${table} SET storage_path = ? WHERE id = ?`, [path, id]);
    await tx.execute('UPDATE photo_files SET uploaded = 1 WHERE id = ?', [id]);
  });
  return true;
}

/** Brings one picture down to show. False when nothing more should be tried now. */
async function download(token: string, r: Row): Promise<boolean> {
  const id = String(r.id);
  const path = String(r.storage_path);
  const file = new File(folder(), `${id}.jpg`);
  try {
    await File.downloadFileAsync(`${config.supabaseUrl}/storage/v1/object/authenticated/${BUCKET}/${inUrl(path)}`, file, { headers: authHeaders(token), idempotent: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    // Not there, or not allowed: no use asking again now. Anything else is the signal.
    if (/\b(400|403|404)\b/.test(message)) {
      missing.add(id);
      return true;
    }
    return false;
  }
  await db.execute('INSERT INTO photo_files (id, uri, uploaded) VALUES (?, ?, 1)', [id, file.uri]);
  return true;
}

async function work(): Promise<void> {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    do {
      again = false;
      // First, and with or without a signal: every picture at its address in today's folder.
      await repairFiles();
      // With or without a signal: a week of photos has to fit on the phone.
      await shrinkWaiting();
      const token = await accessToken();
      if (!token) return;
      const up = await db.getAll<Row>(
        'SELECT f.id, f.uri, p.job_id FROM photo_files f JOIN photos p ON p.id = f.id WHERE f.uploaded = 0 AND p.removed = 0 ORDER BY p.created_at',
      );
      for (const r of up) if (!(await upload(token, r))) return;
      const plansUp = await db.getAll<Row>(
        'SELECT f.id, f.uri, s.job_id FROM photo_files f JOIN plan_sheets s ON s.id = f.id WHERE f.uploaded = 0 AND s.removed = 0 ORDER BY s.created_at',
      );
      for (const r of plansUp) if (!(await upload(token, r, 'plan'))) return;
      const down = await db.getAll<Row>(
        `SELECT p.id, p.storage_path FROM photos p LEFT JOIN photo_files f ON f.id = p.id WHERE f.id IS NULL AND p.storage_path IS NOT NULL AND p.removed = 0
         UNION ALL
         SELECT s.id, s.storage_path FROM plan_sheets s LEFT JOIN photo_files f ON f.id = s.id WHERE f.id IS NULL AND s.storage_path IS NOT NULL AND s.removed = 0
         LIMIT 40`,
      );
      for (const r of down) {
        if (missing.has(String(r.id))) continue;
        if (!(await download(token, r))) return;
      }
    } while (again);
  } catch (e) {
    // No signal, most likely: tried again in a minute, or when a photo changes.
    console.warn('Moving photos', e);
  } finally {
    running = false;
  }
}

/** Starts moving pictures, now and whenever a photo is added or comes down. */
export function startPhotos(): void {
  if (unwatch) return;
  unwatch = db.onChange({ onChange: () => void work() }, { tables: ['photos', 'plan_sheets', 'photo_files'], throttleMs: 1500 });
  timer = setInterval(() => void work(), 60_000);
  void work();
}

export function stopPhotos(): void {
  unwatch?.();
  unwatch = null;
  if (timer) clearInterval(timer);
  timer = null;
  missing.clear();
  repaired = false;
}

/**
 * Counts the pictures taken on this phone that have not gone up yet. One whose photo was removed
 * before it went is not waiting: it is never sent.
 */
export const PHOTOS_WAITING = `SELECT count(*) AS n FROM photo_files f
  WHERE f.uploaded = 0
    AND (EXISTS (SELECT 1 FROM photos p WHERE p.id = f.id AND p.removed = 0) OR EXISTS (SELECT 1 FROM plan_sheets s WHERE s.id = f.id AND s.removed = 0))`;

/** Pictures taken on this phone that have not gone up yet. */
export async function photosWaiting(): Promise<number> {
  const r = await db.getOptional<Row>(PHOTOS_WAITING);
  return Number(r?.n ?? 0);
}

/** Signing out clears the pictures from the phone too. */
export function deletePhotoFiles(): void {
  const dir = new Directory(Paths.document, PHOTO_FOLDER);
  if (dir.exists) dir.delete();
}
