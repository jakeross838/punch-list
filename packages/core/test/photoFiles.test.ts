import { describe, expect, it } from 'vitest';
import { photoFileNow, repairPhotoFiles, type KeptFile } from '../src/index';

// An iPhone gives the app's folder a new name with every update of the app.
const BEFORE = 'file:///var/mobile/Containers/Data/Application/11111111-AAAA-4BBB-8CCC-000000000001/Documents/photos';
const TODAY = 'file:///var/mobile/Containers/Data/Application/22222222-DDDD-4EEE-8FFF-000000000002/Documents/photos';

describe("a photo's file after the app is updated", () => {
  it('is looked for by its name in the folder as it is today', () => {
    expect(photoFileNow(`${BEFORE}/p1.jpg`, TODAY)).toBe(`${TODAY}/p1.jpg`);
    expect(photoFileNow(`${BEFORE}/p1-up.jpg`, `${TODAY}/`)).toBe(`${TODAY}/p1-up.jpg`);
    expect(photoFileNow(`${BEFORE}/p1.heic`, TODAY)).toBe(`${TODAY}/p1.heic`);
  });

  it('keeps the address of a picture already in today\'s folder', () => {
    expect(photoFileNow(`${TODAY}/p1.jpg`, TODAY)).toBe(`${TODAY}/p1.jpg`);
    expect(photoFileNow(`${TODAY}/p1.jpg`, `${TODAY}/`)).toBe(`${TODAY}/p1.jpg`);
  });

  it('leaves alone what is not a file kept in a photos folder', () => {
    for (const uri of ['', 'https://example.test/photos/p1.jpg', 'blob:https://example.test/1234', 'data:image/jpeg;base64,AAAA', 'ph://ABCD/L0/001', 'file:///tmp/camera/p1.jpg']) {
      expect(photoFileNow(uri, TODAY)).toBe(uri);
    }
    // The preview page has no folder: every address stays as it is.
    expect(photoFileNow(`${BEFORE}/p1.jpg`, '')).toBe(`${BEFORE}/p1.jpg`);
  });
});

describe("putting the phone's list of photo files right when the app opens", () => {
  const file = (id: string, over: Partial<KeptFile> = {}): KeptFile => ({ id, uri: `${BEFORE}/${id}.jpg`, uploaded: true, onServer: true, removed: false, ...over });
  /** The pictures that are really on the phone, by name: they moved to today's folder with the app. */
  const onPhone = (...names: string[]) => (uri: string) => names.some((n) => uri === `${TODAY}/${n}`);

  it('gives a picture that moved with the app its address today', () => {
    expect(repairPhotoFiles([file('a')], TODAY, onPhone('a.jpg'))).toEqual([{ id: 'a', uri: `${TODAY}/a.jpg` }]);
  });

  it('changes nothing for a picture that is where the list says', () => {
    expect(repairPhotoFiles([file('a', { uri: `${TODAY}/a.jpg` })], TODAY, onPhone('a.jpg'))).toEqual([]);
    // Waiting to go up, and found: it goes up as usual.
    expect(repairPhotoFiles([file('b', { uri: `${TODAY}/b.jpg`, uploaded: false, onServer: false })], TODAY, onPhone('b.jpg'))).toEqual([]);
  });

  it('forgets a picture that is on the server and not on the phone, so it comes down again', () => {
    expect(repairPhotoFiles([file('a')], TODAY, onPhone())).toEqual([{ id: 'a', forget: true }]);
    expect(repairPhotoFiles([file('a', { uri: `${TODAY}/a.jpg` })], TODAY, onPhone())).toEqual([{ id: 'a', forget: true }]);
  });

  it('sends a picture an earlier build gave up on while its address was stale', () => {
    // Marked as sent with nothing sent: the file was there all along, in the folder as it moved.
    const stuck = file('a', { uploaded: true, onServer: false });
    expect(repairPhotoFiles([stuck], TODAY, onPhone('a.jpg'))).toEqual([{ id: 'a', uri: `${TODAY}/a.jpg`, sendAgain: true }]);
    expect(repairPhotoFiles([{ ...stuck, uri: `${TODAY}/a.jpg` }], TODAY, onPhone('a.jpg'))).toEqual([{ id: 'a', sendAgain: true }]);
  });

  it('does not send a removed photo, and still gives it its address', () => {
    const removed = file('a', { uploaded: true, onServer: false, removed: true });
    expect(repairPhotoFiles([removed], TODAY, onPhone('a.jpg'))).toEqual([{ id: 'a', uri: `${TODAY}/a.jpg` }]);
  });

  it('leaves a picture that is in neither place as it is', () => {
    expect(repairPhotoFiles([file('a', { uploaded: false, onServer: false })], TODAY, onPhone())).toEqual([]);
    expect(repairPhotoFiles([file('a', { uploaded: true, onServer: false })], TODAY, onPhone())).toEqual([]);
  });

  it('takes a whole list at once, each picture on its own', () => {
    const list = [
      file('moved'),
      file('gone'),
      file('here', { uri: `${TODAY}/here.jpg` }),
      file('small', { uri: `${BEFORE}/small-up.jpg`, uploaded: false, onServer: false }),
    ];
    expect(repairPhotoFiles(list, TODAY, onPhone('moved.jpg', 'here.jpg', 'small-up.jpg'))).toEqual([
      { id: 'moved', uri: `${TODAY}/moved.jpg` },
      { id: 'gone', forget: true },
      { id: 'small', uri: `${TODAY}/small-up.jpg` },
    ]);
  });
});
