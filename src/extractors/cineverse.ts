import { type ExtractorContext, type ISource, type ISubtitle, type IVideo } from '../models';
import type { PolyURL } from '../utils/url-polyfill';
import { hlsVariants } from './hls';
import { toUrl } from './url';

/** A server the embed page lists: the host (`data-platform`) and its file code (`data-code`). */
interface CineverseServer {
  platform: string;
  code: string;
}

/** What a `/proxy.php` page resolved for one server. */
interface Resolved {
  url: string;
  /** The page on the host whose CDN serves the stream: the referer that CDN expects. */
  upstream: string;
  subtitles: ISubtitle[];
}

/** `var <name>="..."` as the proxy page writes it (a JSON string), decoded; '' when absent. */
const pageVar = (html: string, name: string): string => {
  const quoted = new RegExp(`\\bvar ${name}\\s*=\\s*("(?:[^"\\\\]|\\\\.)*")`).exec(html)?.[1];
  if (!quoted) return '';
  try {
    const value = JSON.parse(quoted);
    return typeof value === 'string' ? value : '';
  } catch {
    return '';
  }
};

const isHttp = (url: string) => /^https?:\/\//i.test(url);

/**
 * Servers whose streams apps can't play, skipped: StreamHG puts a PNG in front of each TS segment
 * on tiktokcdn, which ExoPlayer's TS sniffing rejects (CLAUDE.md, "Segments disguised as images").
 */
const UNPLAYABLE = new Set(['streamhg']);

export function Cineverse(ctx: ExtractorContext) {
  const { axios, load, PolyURL } = ctx;

  /** The active server's proxy page, then a proxy page for each other server, in the page's order. */
  const proxyPages = (html: string, embed: PolyURL): string[] => {
    const $ = load(html);
    const frame = $('#playerFrame').attr('src');
    if (!frame || !frame.includes('proxy.php')) return [];
    const active = new PolyURL(frame, embed.href);
    const servers: CineverseServer[] = $('.srv-item[data-platform]')
      .toArray()
      .map((el) => ({ platform: $(el).attr('data-platform') ?? '', code: $(el).attr('data-code') ?? '' }))
      .filter((server) => server.platform && server.code && !UNPLAYABLE.has(server.platform));
    const others = servers
      .filter(
        (server) => server.platform !== active.searchParams.get('p') || server.code !== active.searchParams.get('c')
      )
      .map((server) => {
        // As the page's switchServer builds it: the active frame's URL with the other server's p and c.
        const page = new PolyURL(active.href);
        page.searchParams.set('p', server.platform);
        page.searchParams.set('c', server.code);
        return page.href;
      });
    return UNPLAYABLE.has(active.searchParams.get('p') ?? '') ? others : [active.href, ...others];
  };

  /** The stream a proxy page resolved, or undefined when it resolved none the app can play. */
  const resolve = (html: string, pageUrl: string): Resolved | undefined => {
    if (/\bCV_EMBED_MODE\s*=\s*true\b/.test(html)) return undefined;
    let url = pageVar(html, 'directSrc');
    if (!isHttp(url)) url = pageVar(html, 'src');
    let upstream = pageVar(html, 'SEG_REF') || pageVar(html, 'PLATFORM_REF');
    if (url.startsWith('/stream_proxy.php?')) {
      // The site's relay: the stream and the referer it sends upstream are in its query.
      const relay = new PolyURL(url, pageUrl);
      url = relay.searchParams.get('url') ?? '';
      upstream = relay.searchParams.get('ref') || upstream;
    }
    if (!isHttp(url)) return undefined;

    const tracks = /\bCV_SUBTITLES\s*=\s*(\[[\s\S]*?\]);?\s*<\/script>/.exec(html)?.[1];
    let listed: unknown = [];
    try {
      listed = tracks ? JSON.parse(tracks) : [];
    } catch {
      listed = [];
    }
    const subtitles: ISubtitle[] = (Array.isArray(listed) ? listed : [])
      .filter((track: any) => typeof track?.url === 'string' && track.url)
      .map((track: any) => ({ url: subtitleUrl(track.url, pageUrl), lang: track.label || track.lang || 'Unknown' }));
    return { url, upstream, subtitles };
  };

  /**
   * A track's file: the host's own VTT when the page serves it through `/api/sub_proxy.php?url=`
   * (Cloudflare blocked curl there; the host's file loads without headers).
   */
  const subtitleUrl = (listed: string, pageUrl: string): string => {
    const proxied = new PolyURL(listed, pageUrl);
    const file = proxied.pathname.endsWith('/sub_proxy.php') ? proxied.searchParams.get('url') : null;
    return file && isHttp(file) ? file : proxied.href;
  };

  /**
   * @param videoUrl the embed URL, `https://<sub>.modiplay.xyz/embed/tmdb/tv?id=<tmdbId>&s=1&e=1`
   * @param referer the page that frames it (MultiMovies' episode or movie page), when known
   */
  const extract = async (videoUrl: string | PolyURL, referer?: string): Promise<ISource> => {
    const embed = toUrl(PolyURL, videoUrl);
    const { data: embedPage } = await axios.get(embed.href, {
      headers: referer ? { Referer: referer } : {},
      responseType: 'text',
    });
    const pages = proxyPages(String(embedPage), embed);
    if (!pages.length) throw new Error(`Cineverse: no player in ${embed.href}`);

    // One server at a time, as the site's player tries them: each proxy page is large, and the
    // first one resolves the title almost always.
    const failures: string[] = [];
    let resolved: Resolved | undefined;
    for (const page of pages) {
      const server = new PolyURL(page).searchParams.get('p');
      try {
        const { data } = await axios.get(page, { headers: { Referer: embed.href }, responseType: 'text' });
        resolved = resolve(String(data), page);
        if (resolved) break;
        failures.push(`${server}: no stream`);
      } catch (error: any) {
        failures.push(`${server}: ${error?.message ?? error}`);
      }
    }
    if (!resolved) throw new Error(`Cineverse: no server gave a stream for ${embed.href} (${failures.join('; ')})`);

    const origin = new PolyURL(isHttp(resolved.upstream) ? resolved.upstream : embed.href).origin;
    const headers = { Referer: `${origin}/`, Origin: origin };
    const isM3U8 = !/\.mp4(\?|#|$)/i.test(resolved.url);
    const master: IVideo = { url: resolved.url, isM3U8, quality: 'auto' };
    // The qualities, when the master can be read and carries its audio; the master alone plays as well.
    const variants = isM3U8
      ? await axios
          .get(resolved.url, { headers, responseType: 'text' })
          .then(({ data }) => hlsVariants(data, resolved!.url))
          .catch(() => [] as IVideo[])
      : [];

    return { sources: [...variants, master], subtitles: resolved.subtitles, headers, embedURL: embed.href };
  };

  return { extract };
}
