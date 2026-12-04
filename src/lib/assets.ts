/** Prefixes a root-absolute public path with the app base path (e.g. `/SimLogic` on GitHub Pages). */
export function assetPath(path: string): string {
  // Must be a NEXT_PUBLIC_ read so the value is inlined into the browser bundle.
  const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${base}${normalized}`;
}
