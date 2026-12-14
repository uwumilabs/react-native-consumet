import {
  type ExtractorContext,
  type ExtractorFactory,
  type ISource,
  type ISubtitle,
  type IVideo,
  type IVideoExtractor,
  type ProviderContext,
} from '../models';
import { mapLimit } from '../providers/common/concurrency';
import { providerError } from '../providers/common/errors';
import type { PolyURL } from '../utils/url-polyfill';
import { qualityIn } from './file-hosts';
import { toUrl } from './url';
import { VidHide } from './vidhide';

/** The player's host (`player_base` on the embed page), for when the page can't be read. */
const PLAYER_BASE = 'https://pro.theneozen.com';

/** A file the embed's API lists for a title or an episode. */
interface GdFile {
  filename?: string;
  fileslug?: string;
  fsize?: string;
}

/** A mirror host the player's helper lists for a file; the file's path on it is in `mresult`. */
interface GdHost {
  siteUrl?: string;
  friendlyName?: string;
  embed_suffix?: string | null;
}

interface Mirror {
  /** The helper's key for the host (`flls`) */
  key: string;
  /** The host's name (`earnvids`) */
  name: string;
  /** The file's embed URL on the host */
  url: string;
}

const HOSTS = [{ key: 'flls', name: /earnvids|filelions|vidhide/i, extractor: 'VidHide' }] as const;

type HostExtractor = (typeof HOSTS)[number]['extractor'];

const BUNDLED: Record<HostExtractor, ExtractorFactory> = { VidHide };

/** What tells two releases of one resolution apart (`AMZN WEB-DL`, `BDRip x265`). */
const RELEASE_TAGS =
  /\b(?:AMZN|NF|DSNP|JHS|ATVP|ZEE5|blu-?ray|bdrip|brrip|web[ .-]?dl|webrip|hdrip|hdtv|dvdrip|x265|x264|hevc|av1)\b/gi;

const releaseOf = (filename: string): string =>
  (filename.match(RELEASE_TAGS) ?? []).map((tag) => tag.replace(/^web[ .-]?dl$/i, 'WEB-DL')).join(' ');

/**
 * Each file's quality: the resolution its name gives (`1080p`), with its release tags when another
 * file has the same resolution, and a number when even those match.
 */
function qualityLabels(files: GdFile[]): string[] {
  const names = files.map((file) => file.filename ?? '');
  const resolutions = names.map((name) => qualityIn(name) ?? 'auto');
  const tagged = resolutions.map((resolution, i) => {
    if (resolutions.indexOf(resolution) === resolutions.lastIndexOf(resolution)) return resolution;
    return [resolution, releaseOf(names[i]!)].filter(Boolean).join(' ');
  });
  return tagged.map((label, i) => {
    const seen = tagged.slice(0, i).filter((other) => other === label).length;
    return seen ? `${label} (${seen + 1})` : label;
  });
}

/** An answer's JSON: axios parses it, unless the server sent it as text. */
function jsonOf(data: unknown, what: string): any {
  if (typeof data !== 'string') return data;
  try {
    return JSON.parse(data);
  } catch {
    throw providerError(`GdMirror: ${what} did not answer with JSON`, { kind: 'parse' });
  }
}

/** `336.08 MB` in bytes. */
function bytesOf(size?: string): number | undefined {
  const match = size?.match(/([\d.]+)\s*([KMGT]?)B/i);
  if (!match) return undefined;
  const power = ' KMGT'.indexOf(match[2]!.toUpperCase() || ' ');
  return Math.round(parseFloat(match[1]!) * Math.pow(1024, power));
}

export function GdMirror(ctx: ExtractorContext) {
  const { axios, CryptoJS, PolyURL } = ctx;
  const extractors = (ctx as Partial<ProviderContext>).extractors;

  // A mirror's extractor gets the player as its referer, as the host's page would.
  const hostExtractor = (name: HostExtractor): IVideoExtractor =>
    ((extractors?.[name] as ExtractorFactory | undefined) ?? BUNDLED[name])(ctx);

  /** The files the embed's API lists, and the player's host from the embed page. */
  const listFiles = async (embed: PolyURL, referer?: string): Promise<{ files: GdFile[]; playerBase: string }> => {
    const path = embed.pathname.match(/\/embed\/(tv|movie)\/([^/]+)(?:\/([^/]+)\/([^/]+))?/);
    if (!path || (path[1] === 'tv' && !path[4])) {
      throw providerError(`GdMirror: not a GD mirror embed URL: ${embed.href}`, { kind: 'parse' });
    }
    const [, type, id, season, episode] = path as unknown as string[];
    const key = encodeURIComponent(embed.searchParams.get('key') ?? '');
    const title = `${/^tt\d+$/.test(id!) ? 'imdbid' : 'tmdbid'}=${encodeURIComponent(id!)}`;
    const apiUrl =
      type === 'tv'
        ? `${embed.origin}/myseriesapi?${title}&season=${encodeURIComponent(season!)}&epname=${encodeURIComponent(episode!)}&key=${key}`
        : `${embed.origin}/mymovieapi?${title}&key=${key}`;

    const [answer, playerBase] = await Promise.all([
      // The API answers only requests from its own pages.
      axios.get(apiUrl, { headers: { Referer: embed.href, Accept: 'application/json' } }).then(({ data }) => data),
      axios
        .get(embed.href, { headers: referer ? { Referer: referer } : {} })
        .then(({ data }) => String(data).match(/player_base\s*=\s*["'](https?:\/\/[^"'/]+)/)?.[1] ?? PLAYER_BASE)
        .catch(() => PLAYER_BASE),
    ]);

    const result = jsonOf(answer, 'the API');
    if (result?.error)
      throw providerError(`GdMirror: the API refused the request (${result.error})`, { kind: 'blocked' });
    const files = (Array.isArray(result?.data) ? result.data : []).filter((file: GdFile) => file?.fileslug);
    if (!files.length) {
      throw providerError(`GdMirror: no files for ${embed.href} (${result?.message ?? 'empty answer'})`, {
        kind: 'not-found',
      });
    }
    return { files, playerBase };
  };

  /** The mirror hosts the player's helper lists for a file, in its order. */
  const mirrorsOf = async (slug: string, playerBase: string, embedHost?: string): Promise<Mirror[]> => {
    // The player page sends the hosts it's embedded in: the embed's and its own.
    const domains = [embedHost, new PolyURL(playerBase).hostname].filter(Boolean);
    const { data } = await axios.post(
      `${playerBase}/embedhelper2.php`,
      `sid=${encodeURIComponent(slug)}&UserFavSite=&currentDomain=${encodeURIComponent(JSON.stringify(domains))}`,
      {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Origin': playerBase,
          'Referer': `${playerBase}/`,
        },
      }
    );
    const helper = jsonOf(data, 'the player helper');
    if (helper?.domain_blocked) {
      throw providerError(`GdMirror: ${helper.domain_block_reason || 'the player refused this site'}`, {
        kind: 'blocked',
      });
    }
    const hosts: Record<string, GdHost> = helper?.sources ?? {};
    const paths: Record<string, string> = helper?.mresult
      ? JSON.parse(CryptoJS.enc.Base64.parse(helper.mresult).toString(CryptoJS.enc.Utf8))
      : {};
    return Object.keys(hosts)
      .filter((key) => hosts[key]?.siteUrl && paths[key])
      .map((key) => ({
        key,
        name: hosts[key]!.friendlyName || key,
        url: `${hosts[key]!.siteUrl}${paths[key]}${hosts[key]!.embed_suffix ?? ''}`,
      }));
  };

  /** A file's source from its first supported mirror that plays. */
  const playFile = async (slug: string, playerBase: string, embedHost?: string) => {
    const mirrors = await mirrorsOf(slug, playerBase, embedHost);
    let failure: unknown;
    for (const host of HOSTS) {
      const mirror = mirrors.find((m) => m.key === host.key || host.name.test(m.name));
      if (!mirror) continue;
      try {
        const result = await hostExtractor(host.extractor).extract(mirror.url, `${playerBase}/`);
        const master = result.sources.find((video) => video.quality === 'auto') ?? result.sources[0];
        if (!master) throw new Error(`${mirror.name} gave no sources`);
        return { master, mirror, result };
      } catch (error) {
        failure = failure ?? error;
      }
    }
    if (failure) throw providerError(`GdMirror: ${slug} did not play`, { cause: failure });
    throw providerError(
      `GdMirror: no supported mirror for ${slug} (hosts: ${mirrors.map((m) => m.name).join(', ') || 'none'})`,
      { kind: 'not-found' }
    );
  };

  /**
   * @param videoUrl the GD mirror embed URL, or a file's player URL (`/evid/<slug>`)
   * @param referer the page the embed is on, sent when the embed page is read
   */
  const extract = async (videoUrl: string | PolyURL, referer?: string): Promise<ISource> => {
    const url = toUrl(PolyURL, videoUrl);
    const slug = url.pathname.match(/\/evid\/([^/?#]+)/)?.[1];
    const { files, playerBase } = slug
      ? { files: [{ fileslug: slug }], playerBase: url.origin }
      : await listFiles(url, referer);
    const embedHost = slug ? undefined : url.hostname;
    const labels = qualityLabels(files);

    const played = await mapLimit(files, 3, (file) =>
      playFile(file.fileslug!, playerBase, embedHost).then(
        (value) => ({ value }),
        (error: unknown) => ({ error })
      )
    );

    const sources: IVideo[] = [];
    const subtitles: ISubtitle[] = [];
    let headers: Record<string, string> | undefined;
    played.forEach((outcome, i) => {
      if (!('value' in outcome)) return;
      const { master, mirror, result } = outcome.value;
      const size = bytesOf(files[i]!.fsize);
      sources.push({ ...master, quality: labels[i], server: mirror.name, ...(size ? { size } : {}) });
      (result.subtitles ?? []).forEach((track) => {
        if (!subtitles.some((known) => known.url === track.url)) subtitles.push(track);
      });
      headers = headers ?? result.headers ?? { Referer: `${new PolyURL(mirror.url).origin}/` };
    });

    if (!sources.length) throw played.map((outcome) => ('error' in outcome ? outcome.error : undefined)).find(Boolean);
    return { sources, subtitles, headers, embedURL: url.href };
  };

  return { extract };
}
