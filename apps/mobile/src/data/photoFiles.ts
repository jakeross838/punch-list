// iPhone: the camera hands back a picture in a temporary folder, so each photo is copied into the
// app's own documents, named for the photo, where it stays until it is uploaded. The phone moves
// that folder with every update of the app, so a picture is always looked for in the folder as it
// is today, by its name.

import { PHOTO_FOLDER, photoFileNow } from '@punch/core';
import { Directory, File, Paths } from 'expo-file-system';

export async function keepPhoto(uri: string, id: string): Promise<string> {
  if (!uri.startsWith('file:')) return uri;
  const folder = new Directory(Paths.document, PHOTO_FOLDER);
  if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
  const ext = (uri.split('?')[0]!.match(/\.(jpe?g|png|heic)$/i)?.[1] ?? 'jpg').toLowerCase();
  const kept = new File(folder, `${id}.${ext}`);
  if (!kept.exists) await new File(uri).copy(kept);
  return kept.uri;
}

let home: string | null = null;

/** The photos folder's address as it is today. */
export function photoHome(): string {
  home ??= new Directory(Paths.document, PHOTO_FOLDER).uri;
  return home;
}

/** A kept picture's address today, whichever build wrote it down. */
export const photoHere = (uri: string): string => photoFileNow(uri, photoHome());
