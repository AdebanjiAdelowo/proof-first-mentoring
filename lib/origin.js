/** True only for requests sent by this site's own pages. */
export function sameOrigin(request) {
  const origin = request.headers.get('origin');
  try { return !!origin && new URL(origin).host === (request.headers.get('host') || new URL(request.url).host); } catch { return false; }
}
