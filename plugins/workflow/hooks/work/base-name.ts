/** The last part of a path, or the path itself when it has none. */
export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1) || path
}
