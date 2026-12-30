/**
 * The JSON body of a response loaded through the hidden WebView, which hands back the page's HTML:
 * the JSON arrives wrapped in the elements the WebView renders it in. Throws when there is none.
 */
export function webViewJson<T = any>(html: string | undefined, url: string): T {
  const text = (html ?? '').replace(/<[^>]*>/g, '').trim();
  if (!text) throw new Error(`Empty response from ${url}`);
  return JSON.parse(text) as T;
}

const EPISODE = '$episode$';

/** The id of an episode: `<anime id>$episode$<the site's episode id>`. */
export function toEpisodeId(animeId: string, siteId: string): string {
  return `${animeId}${EPISODE}${siteId}`;
}

/**
 * The site's own id in an episode id: the part after `$episode$`, without the `$sub`, `$dub`,
 * `$auto` or `$both` some older ids end in. Undefined when `id` has no `$episode$`.
 */
export function siteEpisodeId(id: string): string | undefined {
  if (!id.includes(EPISODE)) return undefined;
  return id.split(EPISODE)[1]!.replace(/\$(sub|dub|auto|both)$/i, '');
}
