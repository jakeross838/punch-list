// iPhone: the pages of a plan PDF as pictures, drawn on the phone by the app's own PlanPages module
// (modules/plan-pages), so a PDF of any size works and nothing is sent anywhere. Where the module is
// not there (Android, an older build), only pictures are picked.

import { requireOptionalNativeModule } from 'expo';
import { getDocumentAsync } from 'expo-document-picker';
import { ImageManipulator } from 'expo-image-manipulator';
import { PlanReadError, type PlanFile, type SheetPicture } from './planFiles';

interface PlanPagesModule {
  count(uri: string): Promise<number>;
  draw(uri: string, page: number, side: number): Promise<SheetPicture>;
  close(): Promise<void>;
}

const native = requireOptionalNativeModule<PlanPagesModule>('PlanPages');

/** Whether a PDF's pages can be drawn here. */
export const canDrawPages = native !== null;

/** A plan from Files: a PDF, or a picture. Null when nothing was picked. */
export async function pickPlanFile(): Promise<{ kind: 'pdf'; file: PlanFile } | { kind: 'picture'; picture: SheetPicture } | null> {
  const result = await getDocumentAsync({ type: canDrawPages ? ['application/pdf', 'image/*'] : 'image/*', copyToCacheDirectory: true, multiple: false });
  const a = result.canceled ? null : result.assets[0];
  if (!a) return null;
  if (a.mimeType === 'application/pdf' || /\.pdf$/i.test(a.name)) return { kind: 'pdf', file: { uri: a.uri, name: a.name, size: a.size ?? null, width: null, height: null } };
  const img = await ImageManipulator.manipulate(a.uri).renderAsync();
  return { kind: 'picture', picture: { uri: a.uri, width: img.width, height: img.height } };
}

export async function countPages(file: PlanFile): Promise<number> {
  if (!native) throw new PlanReadError('A PDF cannot be opened here. Add a picture of the plan.');
  try {
    return await native.count(file.uri);
  } catch {
    throw new PlanReadError('That PDF could not be opened. If it has a password, save it without one.');
  }
}

/** A page, counting from 1, as a picture whose longer side is side pixels. */
export async function drawPage(file: PlanFile, page: number, side: number): Promise<SheetPicture> {
  if (!native) throw new PlanReadError('A PDF cannot be opened here. Add a picture of the plan.');
  return native.draw(file.uri, page, side);
}

/** Lets go of the PDF once its pages are drawn. */
export function closePages(): void {
  void native?.close().catch(() => undefined);
}
