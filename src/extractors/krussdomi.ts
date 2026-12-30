import { type ExtractorContext, type ISource, type ISubtitle } from '../models';
import type { PolyURL } from '../utils/url-polyfill';
import { hlsVariants } from './hls';
import { toUrl } from './url';

/**
 * The player page holds its setup as devalue-serialized JSON inside a `<script>`, HTML-escaped:
 * `{"manifest":[0,"https://…/master.m3u8"],"subtitles":[1,[[0,{"language":[0,"eng"],…}]]]}`.
 * The leading numbers are devalue's back-references, so every value is matched by its own key.
 *
 * The `VidStreaming` server lists an HLS master (`.m3u8`), the `BirdStream` one a DASH manifest
 * (`.mpd`), and the DASH one writes its URL with four slashes (`https:////bl.krussdomi.com/…`).
 */
const MANIFEST = /"manifest":\[\d+,"(https?:\/{2,}[^"]+\.(?:m3u8|mpd))"/;
/** A subtitle object; its keys come in a different order per server, so each is read on its own. */
const SUBTITLE = /\{[^{}]*"src":\[\d+,"(https?:\/\/[^"]+)"[^{}]*\}/g;

const unescapeHtml = (html: string): string =>
  html
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&');

/** Krussdomi's player, which kaa.al (and the sites sharing its backend) embed for every server. */
export function Krussdomi(ctx: ExtractorContext) {
  const { axios, USER_AGENT, PolyURL } = ctx;

  /**
   * @param videoUrl the embed URL (`…/cat-player/player?id=<video id>&source=<source>&ln=<lang>`)
   * @param referer the page that embedded it
   */
  const extract = async (videoUrl: string | PolyURL, referer?: string): Promise<ISource> => {
    const url = toUrl(PolyURL, videoUrl);
    const { data } = await axios.get(url.href, {
      headers: { 'User-Agent': USER_AGENT, 'Referer': referer || url.origin },
    });

    const player = unescapeHtml(String(data));
    const listed = player.match(MANIFEST)?.[1];
    if (!listed) throw new Error('Krussdomi: the player listed no manifest');
    const manifest = listed.replace(/(https?:)\/{2,}/, '$1//');

    const subtitles: ISubtitle[] = [];
    for (const track of player.matchAll(SUBTITLE)) {
      const [entry, src] = track;
      if (!src) continue;
      const name = entry.match(/"name":\[\d+,"([^"]*)"/)?.[1];
      const language = entry.match(/"language":\[\d+,"([^"]*)"/)?.[1];
      subtitles.push({ url: src, lang: name || language || 'Unknown' });
    }

    const headers = { 'Referer': url.href, 'User-Agent': USER_AGENT };

    // Fetching the manifest also proves the server still serves it: BirdStream lists a DASH
    // manifest that answers 404, and the caller should fall back rather than get a dead URL.
    let manifestBody: string;
    try {
      const answer = await axios.get(manifest, { headers });
      manifestBody = String(answer.data);
    } catch {
      throw new Error(`Krussdomi: the manifest ${manifest} didn't answer`);
    }

    // A DASH manifest names its renditions inside its own XML.
    if (/\.mpd$/i.test(manifest)) {
      return { sources: [{ quality: 'auto', url: manifest, isDASH: true }], subtitles, headers };
    }

    // The master lists its audio as a separate rendition, so hlsVariants returns nothing and the
    // player gets the master alone, to pick the quality and the audio from.
    return {
      sources: [{ quality: 'auto', url: manifest, isM3U8: true }, ...hlsVariants(manifestBody, manifest)],
      subtitles,
      headers,
    };
  };

  return { extract };
}
