// Preview page: the pages of a plan PDF as pictures, drawn in the page itself.

import { getDocumentAsync } from 'expo-document-picker';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as pdfjsWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { PlanReadError, type PlanFile, type SheetPicture } from './planFiles';

// The PDF is read on the page itself: the page may not start workers of its own.
(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = pdfjsWorker;

export const canDrawPages = true;

type Task = ReturnType<typeof pdfjs.getDocument>;
let opened: { file: PlanFile; task: Task } | null = null;

async function open(file: PlanFile) {
  if (opened?.file !== file) {
    closePages();
    if (!file.blob) throw new PlanReadError('That PDF could not be opened.');
    opened = { file, task: pdfjs.getDocument({ data: new Uint8Array(await file.blob.arrayBuffer()), disableFontFace: true, useSystemFonts: false }) };
  }
  return opened!.task.promise;
}

/** A plan from the computer: a PDF, or a picture. Null when nothing was picked. */
export async function pickPlanFile(): Promise<{ kind: 'pdf'; file: PlanFile } | { kind: 'picture'; picture: SheetPicture } | null> {
  const result = await getDocumentAsync({ type: ['application/pdf', 'image/*'], multiple: false, base64: false });
  const a = result.canceled ? null : result.assets[0];
  if (!a) return null;
  if (a.mimeType === 'application/pdf' || /\.pdf$/i.test(a.name)) return { kind: 'pdf', file: { uri: a.uri, name: a.name, size: a.size ?? null, width: null, height: null, blob: a.file } };
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new window.Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new PlanReadError('That picture could not be opened.'));
    el.src = a.uri;
  });
  return { kind: 'picture', picture: { uri: a.uri, width: img.naturalWidth, height: img.naturalHeight } };
}

export async function countPages(file: PlanFile): Promise<number> {
  try {
    return (await open(file)).numPages;
  } catch {
    throw new PlanReadError('That PDF could not be opened. If it has a password, save it without one.');
  }
}

/** A page, counting from 1, as a picture whose longer side is side pixels. */
export async function drawPage(file: PlanFile, page: number, side: number): Promise<SheetPicture> {
  const sheet = await (await open(file)).getPage(page);
  const base = sheet.getViewport({ scale: 1 });
  const viewport = sheet.getViewport({ scale: side / Math.max(base.width, base.height) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  await sheet.render({ canvas, viewport }).promise;
  sheet.cleanup();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  if (!blob) throw new PlanReadError('That page could not be drawn.');
  return { uri: URL.createObjectURL(blob), width: canvas.width, height: canvas.height };
}

/** Lets go of the PDF once its pages are drawn. */
export function closePages(): void {
  void opened?.task.destroy();
  opened = null;
}
