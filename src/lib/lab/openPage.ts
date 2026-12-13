/**
 * Opens a staff page as a fresh page load, the same as pressing refresh on it.
 * The lab asked for this: moving between pages in place sometimes kept the
 * previous patient's order on screen until the page was refreshed.
 */
export function openPage(href: string) {
  window.location.assign(href);
}
