/** Format a percent-encoded filesystem path for display only.
 *
 * Decode exactly once so a literal "%20" in a filename remains "%20".
 * Keep malformed segments as-is instead of failing to render the path.
 * Never use the result for filesystem access or navigation.
 */
export function displayPath(path: string): string {
  return path.split('/').map((segment) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      return segment;
    }
  }).join('/');
}
