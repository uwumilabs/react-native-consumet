import { type ExtractorContext, type ISource, type ISubtitle, type IVideo } from '../models';
import type { PolyURL } from '../utils/url-polyfill';
import { hlsVariants } from './hls';
import { toUrl } from './url';

/** A subtitle track the embed's session lists. */
interface SettlarSubtitle {
  url?: string;
  label?: string;
  srclang?: string;
  default?: boolean;
}

const decodeEntities = (text: string) =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

/**
 * Settlar (`embed.settlar.io/embed/v1?t=<token>`), ani.pm's player. The embed page asks
 * `/api/embed/session?t=<token>` for the stream: an HLS master on media.settlar.io whose variants
 * carry the audio, and VTT subtitle tracks. Neither needs a cookie or a referer.
 *
 * Cloudflare in front of settlar.io refuses some clients outright (a 403 "you have been blocked"
 * page): Node's and curl's TLS clients, and ffmpeg when it claims to be the library's desktop
 * Chrome. Android's OkHttp gets through, so the session is read with `axios` and, if Cloudflare
 * refuses that, once more in the hidden WebView. The headers returned for the player name no
 * User-Agent: the player's own is one Cloudflare lets through.
 */
export function Settlar(ctx: ExtractorContext) {
  const { axios, NativeConsumet, PolyURL } = ctx;

  /** The session JSON as the WebView shows it: a JSON document, or a `<pre>` holding it. */
  const sessionViaWebView = async (apiUrl: string): Promise<any> => {
    const page = await NativeConsumet.makeGetRequestWithWebView(apiUrl, {});
    const text = /<pre[^>]*>([\s\S]*?)<\/pre>/i.exec(page.html)?.[1] ?? page.html.replace(/<[^>]*>/g, '');
    return JSON.parse(decodeEntities(text).trim());
  };

  const loadSession = async (apiUrl: string, embedUrl: string): Promise<any> => {
    try {
      const { data } = await axios.get(apiUrl, { headers: { Accept: 'application/json', Referer: embedUrl } });
      return data;
    } catch (error: any) {
      if (error?.response?.status !== 403 || typeof NativeConsumet?.makeGetRequestWithWebView !== 'function') {
        throw error;
      }
      try {
        return await sessionViaWebView(apiUrl);
      } catch {
        throw error;
      }
    }
  };

  /**
   * @param videoUrl the embed URL, `https://embed.settlar.io/embed/v1?t=<token>`
   * @param _referer unused: the embed's session needs none
   */
  const extract = async (videoUrl: string | PolyURL, _referer?: string): Promise<ISource> => {
    const embed = toUrl(PolyURL, videoUrl);
    const token = embed.searchParams.get('t');
    if (!token) throw new Error(`Settlar: no token (t=) in ${embed.href}`);

    const session = await loadSession(`${embed.origin}/api/embed/session?t=${encodeURIComponent(token)}`, embed.href);
    const source = typeof session?.source === 'string' ? session.source : '';
    if (!/^https?:\/\//.test(source)) throw new Error('Settlar: the embed session gave no stream');

    const headers = { Referer: `${embed.origin}/`, Origin: embed.origin };
    const isM3U8 = session.kind === 'hls' || /\.m3u8(\?|$)/.test(source);
    const master: IVideo = { url: source, isM3U8, quality: 'auto' };
    // The qualities, when the master can be read; the master alone plays as well.
    const variants = isM3U8
      ? await axios
          .get(source, { headers, responseType: 'text' })
          .then(({ data }) => hlsVariants(data, source))
          .catch(() => [] as IVideo[])
      : [];

    const subtitles: ISubtitle[] = (Array.isArray(session.subtitles) ? session.subtitles : [])
      .filter((track: SettlarSubtitle) => typeof track?.url === 'string' && /^https?:\/\//.test(track.url))
      .map((track: SettlarSubtitle) => ({ url: track.url!, lang: track.label || track.srclang || 'Unknown' }));

    return { sources: [...variants, master], subtitles, headers, embedURL: embed.href };
  };

  return { extract };
}
