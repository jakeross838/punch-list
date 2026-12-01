// Preview page: a picture from the camera or the photo library is already a blob or data URL that
// this tab can show, so it is kept as it is, and its address never changes.

export async function keepPhoto(uri: string, _id: string): Promise<string> {
  return uri;
}

export function photoHome(): string {
  return '';
}

export const photoHere = (uri: string): string => uri;
