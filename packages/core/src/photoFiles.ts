// Where a photo's file is on the phone. An iPhone moves an app's whole folder when the app is
// updated, so the address a build wrote down for a picture stops working with the next build, though
// the picture itself moved along with the folder. What stays true is the file's name in the app's
// photos folder: the address is worked out again from that each time it is read, and put right in
// the phone's own list when the app opens.

/** The name every build gives the folder the pictures are kept in. */
export const PHOTO_FOLDER = 'photos';

const KEPT = new RegExp(`^file:.*/${PHOTO_FOLDER}/([^/?#]+)$`);

/**
 * A kept picture's address in the photos folder as it is today, whatever folder it was written
 * down in. Anything that is not a file kept in a photos folder (a web address, a picture still in
 * the photo library, nothing at all) comes back as it was.
 */
export function photoFileNow(uri: string, folderUri: string): string {
  const name = KEPT.exec(uri)?.[1];
  if (!name || !folderUri) return uri;
  return `${folderUri.replace(/\/+$/, '')}/${name}`;
}

/** One line of the phone's list of photo files, with what the photo's own row says. */
export interface KeptFile {
  id: string;
  uri: string;
  /** The phone has it down as sent, or as come down from the server. */
  uploaded: boolean;
  /** Its row says where it is on the server. */
  onServer: boolean;
  /** The photo was removed, or its row is no longer on this phone: nothing of it is sent. */
  removed: boolean;
}

/** What to put right for one photo file. */
export interface FileRepair {
  id: string;
  /** Its address today, when the one written down was for an earlier folder. */
  uri?: string;
  /** The picture is not on this phone but is on the server: forgotten here, so it comes down again. */
  forget?: true;
  /** The picture is here and never reached the server, though the list says it went: sent again. */
  sendAgain?: true;
}

/**
 * What to put right in the phone's list of photo files when the app opens. A picture found under
 * today's folder gets today's address. One that is on the server and not on the phone is forgotten,
 * so it comes down again. One that is on the phone, marked sent, and not on the server was given up
 * on while its address was stale: it is sent again, unless the photo was removed since. A picture
 * that is in neither place is left as it is; there is nothing to do for it.
 */
export function repairPhotoFiles(files: KeptFile[], folderUri: string, exists: (uri: string) => boolean): FileRepair[] {
  const repairs: FileRepair[] = [];
  for (const f of files) {
    const now = photoFileNow(f.uri, folderUri);
    if (exists(now)) {
      const moved = now !== f.uri;
      const stuck = f.uploaded && !f.onServer && !f.removed;
      if (moved || stuck) repairs.push({ id: f.id, ...(moved ? { uri: now } : {}), ...(stuck ? { sendAgain: true } : {}) });
    } else if (f.onServer) {
      repairs.push({ id: f.id, forget: true });
    }
  }
  return repairs;
}
