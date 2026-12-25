// The drawings each tool opens with, so that it shows what it does before anyone brings a file. They are drawn by
// demo-art/build.mjs and ship with the app.

/** Whether the page should open its demo: `?blank` in the address asks for an empty page. */
export const wantsDemo = (): boolean => !new URLSearchParams(location.search).has('blank');

/** One of the app's own drawings as a file, as if it had been picked. */
export async function demoFile(url: string, name: string): Promise<File> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`the demo ${name} did not load`);
  return new File([await response.blob()], name, { type: 'image/png' });
}
