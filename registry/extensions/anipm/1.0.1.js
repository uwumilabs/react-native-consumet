"use strict";

var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all) __defProp(target, name, {
    get: all[name],
    enumerable: true
  });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    var _loop = function (key) {
      if (!__hasOwnProp.call(to, key) && key !== except) __defProp(to, key, {
        get: () => from[key],
        enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
      });
    };
    for (var key of __getOwnPropNames(from)) {
      _loop(key);
    }
  }
  return to;
};
var __toCommonJS = mod => __copyProps(__defProp({}, "__esModule", {
  value: true
}), mod);

// src/providers/anime/anipm/create-anipm.ts
var create_anipm_exports = {};
__export(create_anipm_exports, {
  createAniPm: () => createAniPm
});
module.exports = __toCommonJS(create_anipm_exports);

// src/providers/common/errors.ts
var NETWORK_CODES = /* @__PURE__ */new Set(["ERR_NETWORK", "ECONNABORTED", "ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "TIMEOUT"]);
var BLOCKED_STATUSES = /* @__PURE__ */new Set([401, 403, 429, 451, 503]);
var GATEWAY_STATUSES = /* @__PURE__ */new Set([502, 504, 520, 521, 522, 523, 524]);
function errorStatus(error) {
  var failure = error;
  var status = failure?.response?.status ?? failure?.status;
  return typeof status === "number" ? status : void 0;
}
function isProviderError(error) {
  var failure = error;
  return failure?.name === "ProviderError" && typeof failure.kind === "string";
}
function errorKind(error) {
  var depth = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 0;
  if (isProviderError(error)) return error.kind;
  var status = errorStatus(error);
  if (status !== void 0) {
    if (status === 404 || status === 410) return "not-found";
    if (BLOCKED_STATUSES.has(status)) return "blocked";
    if (GATEWAY_STATUSES.has(status)) return "network";
    return "parse";
  }
  var failure = error;
  if (typeof failure?.code === "string" && NETWORK_CODES.has(failure.code)) return "network";
  if (failure?.message === "Network request failed") return "network";
  if (failure?.cause !== void 0 && depth < 4) return errorKind(failure.cause, depth + 1);
  return "parse";
}
function providerError(message) {
  var options = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : {};
  var {
    cause,
    provider
  } = options;
  return Object.assign(new Error(message), {
    name: "ProviderError",
    kind: options.kind ?? (cause === void 0 ? "parse" : errorKind(cause)),
    provider,
    status: errorStatus(cause),
    cause
  });
}

// src/providers/common/media-status.ts
var import_models = require("react-native-consumet/models");
var STATUS_WORDS = [[import_models.MediaStatus.NOT_YET_AIRED, /not[\s_-]*yet|coming[\s_-]*soon|upcoming/], [import_models.MediaStatus.COMPLETED, /finish|complete/], [import_models.MediaStatus.HIATUS, /hiatus/], [import_models.MediaStatus.CANCELLED, /cancel|discontinu|dropped|axed/], [import_models.MediaStatus.ONGOING, /airing|releasing|ongoing|on[\s_-]*going|publishing/]];
function toMediaStatus(text) {
  var normalized = text?.trim().toLowerCase();
  if (!normalized) return void 0;
  return STATUS_WORDS.find(_ref => {
    var [, words] = _ref;
    return words.test(normalized);
  })?.[0] ?? import_models.MediaStatus.UNKNOWN;
}

// src/providers/common/servers.ts
function serverName(extractor) {
  var label = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : "";
  var slug = label.trim().toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9_-]/g, "");
  return slug ? `${extractor}-${slug}` : extractor;
}
function serversNamed(servers, server) {
  if (!servers.length) throw providerError("No servers found for this episode", {
    kind: "not-found"
  });
  if (!server) return [...servers];
  var wanted = server.toLowerCase();
  var matches = servers.filter(candidate => candidate.name.toLowerCase().startsWith(wanted));
  if (!matches.length) {
    throw providerError(`Server '${server}' not found; available: ${servers.map(s => s.name).join(", ")}`, {
      kind: "not-found"
    });
  }
  return matches;
}
function pickServer(servers, server) {
  return serversNamed(servers, server)[0];
}

// src/providers/common/ttl-cache.ts
var PAGE_TTL_MS = 5 * 60 * 1e3;
function ttlCache(options) {
  var now = options.now || Date.now;
  var entries = /* @__PURE__ */new Map();
  var evict = () => {
    var time = now();
    entries.forEach((entry, key) => {
      if (entry.expires <= time) entries.delete(key);
    });
    while (entries.size > options.maxEntries) entries.delete(entries.keys().next().value);
  };
  return {
    get(key, load) {
      var cached = entries.get(key);
      if (cached && cached.expires > now()) {
        entries.delete(key);
        entries.set(key, cached);
        return cached.value;
      }
      var value;
      try {
        value = load();
      } catch (error) {
        value = Promise.reject(error);
      }
      var entry = {
        value,
        expires: Infinity
      };
      entries.set(key, entry);
      evict();
      entry.value.then(loaded => {
        if (entries.get(key) !== entry) return;
        if (options.keep && !options.keep(loaded)) entries.delete(key);else entry.expires = now() + options.ttlMs;
      }, () => {
        if (entries.get(key) === entry) entries.delete(key);
      });
      return entry.value;
    },
    delete(key) {
      entries.delete(key);
    }
  };
}

// src/providers/anime/anipm/create-anipm.ts
var FORMATS = /* @__PURE__ */new Set(["TV", "TV_SHORT", "TV_SPECIAL", "MOVIE", "SPECIAL", "OVA", "ONA", "MUSIC"]);
var TITLE_ID = /^(ani:)?([1-9]\d{0,9})$/;
var EPISODE_ID = /^(ani:)?([1-9]\d{0,9})\/([1-9]\d{0,4})$/;
var isEmbed = url => typeof url === "string" && /^https:\/\/embed\.settlar\.io\/embed\/v1\?t=[^&#\s]+$/.test(url);
var anilistIds = ttlCache({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 32,
  keep: id => id > 0
});
var playbacks = ttlCache({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 16,
  keep: p => p.servers.length > 0
});
function createAniPm(ctx, customBaseURL) {
  var {
    axios,
    enums,
    createCustomBaseUrl,
    extractors,
    PolyURL,
    USER_AGENT
  } = ctx;
  var {
    SubOrDub: SubOrDubEnum
  } = enums;
  var baseUrl = createCustomBaseUrl("https://anipm.pk", customBaseURL);
  var config = {
    name: "AniPm",
    languages: "en",
    classPath: "ANIME.AniPm",
    logo: "https://anipm.pk/favicon-32x32.png",
    baseUrl,
    isNSFW: false,
    isWorking: true,
    isDubAvailableSeparately: true
  };
  var hdrs = referer => ({
    "User-Agent": USER_AGENT,
    "Accept": "application/json",
    "Referer": referer
  });
  var isAniList = title => title.source === "anilist";
  var titleId = title => `${isAniList(title) ? "ani:" : ""}${title.id}`;
  var titleUrl = title => `${baseUrl}/${isAniList(title) ? "ani" : "anime"}/${title.routeId || title.id}`;
  var siteImage = path => {
    if (typeof path !== "string" || !path) return void 0;
    if (/^https?:\/\//.test(path)) return path;
    if (!path.startsWith("/")) return void 0;
    if (path.startsWith("/api/") && !path.startsWith("/api/anime/cover?")) return void 0;
    return `${baseUrl}${path}`;
  };
  var toFormat = type => {
    var format = typeof type === "string" ? type.trim().toUpperCase().replace(/[\s-]+/g, "_") : "";
    return FORMATS.has(format) ? format : void 0;
  };
  var count = value => typeof value === "number" && value > 0 ? value : 0;
  var toResult = title => ({
    id: titleId(title),
    title: title.title || title.native || "",
    japaneseTitle: title.native || void 0,
    url: titleUrl(title),
    image: siteImage(title.poster),
    cover: siteImage(title.banner),
    type: toFormat(title.type),
    status: toMediaStatus(title.status),
    releaseDate: title.year ? String(title.year) : void 0,
    rating: typeof title.score === "number" ? title.score : void 0,
    sub: count(title.subCount),
    dub: count(title.dubCount),
    totalEpisodes: count(title.episodeCount) || void 0
  });
  var search = async function (query) {
    var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
    var {
      data
    } = await axios.get(`${baseUrl}/api/anime/catalog`, {
      params: {
        q: query,
        beta: "1",
        page
      },
      headers: hdrs(`${baseUrl}/anime?q=${encodeURIComponent(query)}`)
    });
    var items = Array.isArray(data?.items) ? data.items : [];
    return {
      currentPage: page,
      hasNextPage: data?.hasNextPage === true,
      totalPages: count(data?.lastPage) || void 0,
      totalResults: typeof data?.total === "number" ? data.total : void 0,
      results: items.filter(item => item?.id != null).map(toResult)
    };
  };
  var parseTitleId = id => {
    var match = TITLE_ID.exec(String(id).trim());
    if (!match) {
      throw providerError(`[AniPm] Not a title id: ${id} (expected <series id> or ani:<AniList id>)`, {
        kind: "not-found",
        provider: config.name
      });
    }
    return {
      anilist: !!match[1],
      siteId: match[2]
    };
  };
  var toEpisode = (id, pageUrl, ep) => ({
    id: `${id}/${ep.number}`,
    number: ep.number,
    title: ep.title || void 0,
    description: ep.description || void 0,
    image: siteImage(ep.thumbnail),
    releaseDate: ep.aired || void 0,
    isSubbed: ep.sub === true,
    isDubbed: ep.dub === true,
    url: `${pageUrl}/episode-${ep.number}`
  });
  var fetchAnimeInfo = async id => {
    var {
      anilist,
      siteId
    } = parseTitleId(id);
    var {
      data: anime
    } = await axios.get(`${baseUrl}/api/anime/${anilist ? "ani" : "series"}/${siteId}`, {
      params: {
        routes: "e4"
      },
      headers: hdrs(`${baseUrl}/${anilist ? "ani" : "anime"}/${siteId}`)
    });
    if (!anime || typeof anime !== "object" || anime.id == null || !Array.isArray(anime.episodes)) {
      throw providerError(`[AniPm] The site answered ${id} without a title and its episodes`, {
        provider: config.name
      });
    }
    var result = toResult(anime);
    var pageUrl = result.url;
    var anilistId = Number(anime.anilistId) || 0;
    if (anilistId) anilistIds.get(result.id, async () => anilistId);
    var sub = count(anime.subCount);
    var dub = count(anime.dubCount);
    var synonyms = Array.isArray(anime.providerTitles) ? anime.providerTitles.filter(name => typeof name === "string" && name && name !== anime.title) : [];
    var next = anime.nextAiring;
    return {
      ...result,
      // The full-width banner the title page shows, else the site's cover-sized one.
      cover: siteImage(anime.heroBackdrop) ?? result.cover,
      description: typeof anime.synopsis === "string" ? anime.synopsis.trim() || void 0 : void 0,
      season: typeof anime.season === "string" ? anime.season.toUpperCase() : void 0,
      startDate: anime.startDate ?? void 0,
      duration: count(anime.duration) || void 0,
      genres: Array.isArray(anime.genres) ? anime.genres : [],
      studios: Array.isArray(anime.studios) ? anime.studios : [],
      synonyms: Array.from(new Set(synonyms)),
      malId: anime.malId != null ? Number(anime.malId) || void 0 : void 0,
      anilistId: anilistId || void 0,
      totalEpisodes: count(anime.episodeCount) || anime.episodes.length,
      sub,
      dub,
      hasSub: sub > 0,
      hasDub: anime.hasDub === true || dub > 0,
      nextAiringEpisode: next && typeof next.airingAt === "number" ? {
        airingTime: next.airingAt,
        timeUntilAiring: next.timeUntil,
        episode: next.episode
      } : void 0,
      relations: (Array.isArray(anime.relations) ? anime.relations : []).filter(relation => relation?.id != null).map(relation => ({
        ...toResult(relation),
        relationType: relation.relation || void 0
      })),
      episodes: anime.episodes.filter(ep => typeof ep?.number === "number" && Number.isFinite(ep.number)).map(ep => toEpisode(titleId(anime), pageUrl, ep))
    };
  };
  var parseEpisodeId = episodeId => {
    var match = EPISODE_ID.exec(String(episodeId).trim());
    if (!match) {
      throw providerError(`[AniPm] Not an episode id: ${episodeId} (expected <title id>/<episode number>)`, {
        kind: "not-found",
        provider: config.name
      });
    }
    return {
      titleKey: `${match[1] ? "ani:" : ""}${match[2]}`,
      anilist: !!match[1],
      siteId: match[2],
      ep: match[3]
    };
  };
  var loadPlayback = async (episodeId, lang) => {
    var {
      titleKey,
      anilist,
      siteId,
      ep
    } = parseEpisodeId(episodeId);
    var isDub = lang === "dub";
    var headers = hdrs(`${baseUrl}/`);
    var beta = anilistId2 => axios.get(`${baseUrl}/api/anime/beta-server/${anilistId2}/copy`, {
      params: {
        ep,
        lang
      },
      headers
    }).then(_ref2 => {
      var {
        data
      } = _ref2;
      return typeof data?.player === "string" ? data.player : null;
    });
    var knownAnilistId = anilist ? Number(siteId) : await anilistIds.get(titleKey, async () => 0);
    var [bootLoad, betaFirst] = await Promise.allSettled([axios.get(`${baseUrl}/api/anime/playback-bootstrap/${anilist ? "anilist" : "settlar"}/${siteId}`, {
      params: {
        ep,
        lang
      },
      headers
    }).then(_ref3 => {
      var {
        data
      } = _ref3;
      return data;
    }), knownAnilistId ? beta(knownAnilistId) : Promise.resolve(null)]);
    var boot = bootLoad.status === "fulfilled" ? bootLoad.value : null;
    var anilistId = knownAnilistId || Number(boot?.anipmPackages?.anilistId ?? boot?.core?.anilistId) || 0;
    var flags = boot?.anipmPackages?.episodes?.[ep] ?? {};
    var hard = isDub ? flags.dubhard === true : flags.subhard === true;
    var channels = !hard ? [lang] : flags.hardOnly === true ? [`${lang}hard`] : !isDub && flags.subhardFirst === true ? [`${lang}hard`, lang] : [lang, `${lang}hard`];
    var selection = boot?.effectiveLanguage === lang && typeof boot?.settlarSelection === "string" ? boot.settlarSelection : "";
    var [sessions, betaLoad] = await Promise.all([Promise.allSettled((selection ? channels : []).map(channel => axios.get(`${baseUrl}/api/anime/settlar/session`, {
      params: {
        selection,
        provider: "anipm",
        ep,
        channel,
        telemetry: "0"
      },
      headers
    }).then(_ref4 => {
      var {
        data
      } = _ref4;
      return {
        channel,
        embedUrl: data?.embedUrl
      };
    }))), betaFirst.status === "fulfilled" && betaFirst.value ? Promise.resolve(betaFirst.value) : anilistId && !knownAnilistId ? beta(anilistId).catch(() => null) : Promise.resolve(null)]);
    var servers = [];
    for (var session of sessions) {
      if (session.status !== "fulfilled" || !isEmbed(session.value.embedUrl)) continue;
      var label = session.value.channel.endsWith("hard") ? "Default hard subs" : "Default soft subs";
      servers.push({
        name: serverName("settlar", label),
        url: session.value.embedUrl,
        label,
        isDub
      });
    }
    if (isEmbed(betaLoad)) servers.push({
      name: serverName("settlar", "Beta"),
      url: betaLoad,
      label: "Beta",
      isDub
    });
    if (!servers.length) {
      if (bootLoad.status === "rejected" && errorStatus(bootLoad.reason) !== 404) throw bootLoad.reason;
      var failed = sessions.find(session => session.status === "rejected");
      if (failed?.status === "rejected") throw failed.reason;
    }
    var skip = boot?.skip;
    var part = range => range && Number.isFinite(range.start) && Number.isFinite(range.end) ? {
      start: range.start,
      end: range.end
    } : void 0;
    return {
      servers,
      intro: part(skip?.op),
      outro: part(skip?.ed)
    };
  };
  var playback = (episodeId, subOrDub) => {
    var lang = subOrDub === SubOrDubEnum.DUB ? "dub" : "sub";
    return playbacks.get(`${baseUrl} ${episodeId} ${lang}`, () => loadPlayback(episodeId, lang));
  };
  var fetchEpisodeServers = async function (episodeId) {
    var subOrDub = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : SubOrDubEnum.SUB;
    return (await playback(episodeId, subOrDub)).servers.map(server => ({
      ...server
    }));
  };
  var fetchEpisodeSources = async function (episodeId, server) {
    var subOrDub = arguments.length > 2 && arguments[2] !== undefined ? arguments[2] : SubOrDubEnum.SUB;
    var {
      servers,
      intro,
      outro
    } = await playback(episodeId, subOrDub);
    var picked = pickServer(servers, server);
    var sources = await extractors.Settlar(ctx).extract(new PolyURL(picked.url), `${baseUrl}/`);
    return picked.label?.startsWith("Default") ? {
      ...sources,
      intro,
      outro
    } : sources;
  };
  return {
    ...config,
    capabilities: {
      aniZipEpisodes: true
    },
    search,
    fetchAnimeInfo,
    fetchEpisodeServers,
    fetchEpisodeSources
  };
}