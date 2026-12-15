/** The parts of a Vite manifest chunk that hold its stylesheets. */
interface StyledChunk {
  imports?: string[];
  css?: string[];
}

/**
 * Lists the stylesheets that a page must link for a Vite entry: the CSS of the
 * entry and of every chunk it imports, as Vite's backend integration guide
 * describes. CSS of chunks loaded later with dynamic imports is linked by the
 * client when it loads them.
 *
 * @param manifest the Vite manifest.
 * @param entry the manifest key of the entry.
 * @returns the stylesheet files, in import order and without duplicates.
 */
export default function manifestStylesheets(
  manifest: Record<string, StyledChunk>,
  entry: string
): string[] {
  const seen = new Set<string>();
  const files = new Set<string>();

  const visit = (key: string) => {
    const chunk = manifest[key];
    if (!chunk || seen.has(key)) {
      return;
    }
    seen.add(key);
    chunk.css?.forEach((file) => files.add(file));
    chunk.imports?.forEach(visit);
  };

  visit(entry);
  return [...files];
}
