/**
 * Whether a request for a rank icon comes from a page of this site drawing
 * it, judged by the browser's fetch metadata, or by the referring page in
 * browsers that send none.
 */
export function isOwnImageRequest(headers: Headers): boolean {
  const site = headers.get("sec-fetch-site");
  if (site) return site === "same-origin" && headers.get("sec-fetch-dest") === "image";

  const from = headers.get("referer");
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  return from != null && URL.canParse(from) && new URL(from).host === host;
}
