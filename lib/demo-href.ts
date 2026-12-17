/** The address of a demo's detail page. Kept apart from demos.ts (which reads the disk) so pages in the browser can use it. */
export function demoHref(branch: string): string {
  return `/demos/${encodeURIComponent(branch)}`;
}
