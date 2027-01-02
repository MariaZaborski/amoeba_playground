/**
 * Wraps a decoder so only the newest picture is used: a decode that was overtaken by a newer one, or that
 * finished while the screen can't take a new picture (an export is running), is closed and dropped.
 */
export function createImageOpener<Picture extends { close(): void }>(
  decode: (file: File) => Promise<Picture>,
  canAccept: () => boolean,
): (file: File) => Promise<Picture | null> {
  let latest = 0;
  return async (file) => {
    const id = ++latest;
    const image = await decode(file);
    if (id !== latest || !canAccept()) {
      image.close();
      return null;
    }
    return image;
  };
}
