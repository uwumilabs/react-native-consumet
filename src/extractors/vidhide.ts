import { type ExtractorContext, type ISource, type ISubtitle } from '../models';
import type { PolyURL } from '../utils/url-polyfill';
import { M3U8_URL, hlsVariants } from './hls';
import { unpackScripts } from './packer';
import { toUrl } from './url';

/** A caption track in the player's `tracks`, which also list the seek-bar thumbnails. The label can be empty. */
const CAPTION_TRACK = /\{file:"([^"]+)",(?:label:"([^"]*)",)?kind:"captions"/;

/** VidHide's player, also run by EarnVids (once FileLions). */
export function VidHide(ctx: ExtractorContext) {
  const { axios, USER_AGENT, PolyURL } = ctx;

  const extract = async (videoUrl: string | PolyURL): Promise<ISource> => {
    const url = toUrl(PolyURL, videoUrl);
    const { data } = await axios.get(url.href, {
      headers: { 'User-Agent': USER_AGENT, 'Referer': url.origin },
    });

    // The player setup is packed with Dean Edwards' packer.
    const scripts = unpackScripts(data);
    if (!scripts.length) {
      if (/no longer available|has been deleted/i.test(String(data))) throw new Error('VidHide: the file was deleted');
      throw new Error('No packed script found');
    }
    const player = scripts.find((code) => M3U8_URL.test(code));
    const m3u8Link = player?.match(M3U8_URL)?.[0];
    if (!player || !m3u8Link) throw new Error('No m3u8 link found');

    // Tracks without a label are named by the language code in their file name (`..._deu.vtt`).
    const subtitles: ISubtitle[] = (player.match(new RegExp(CAPTION_TRACK.source, 'g')) ?? []).map((track) => {
      const [, file, label] = track.match(CAPTION_TRACK)!;
      return {
        url: /^https?:\/\//i.test(file!) ? file! : new PolyURL(file!, url.href).href,
        lang: label || file!.match(/_([a-z]{2,3})\.vtt\b/i)?.[1] || 'Unknown',
      };
    });

    const { data: master } = await axios.get(m3u8Link, {
      headers: { 'Referer': m3u8Link, 'User-Agent': USER_AGENT },
    });

    return {
      sources: [{ quality: 'auto', url: m3u8Link, isM3U8: true }, ...hlsVariants(master, m3u8Link)],
      subtitles,
    };
  };

  return { extract };
}
