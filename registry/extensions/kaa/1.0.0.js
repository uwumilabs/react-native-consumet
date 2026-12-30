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

// src/providers/anime/kaa/create-kaa.ts
var create_kaa_exports = {};
__export(create_kaa_exports, {
  createKaa: () => createKaa
});
module.exports = __toCommonJS(create_kaa_exports);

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

// src/providers/anime/kaa/create-kaa.ts
var FORMATS = /* @__PURE__ */new Set(["TV", "TV_SHORT", "TV_SPECIAL", "MOVIE", "SPECIAL", "OVA", "ONA", "MUSIC"]);
var TITLE_ID = /^[a-z0-9][a-z0-9-]{0,120}$/;
var EPISODE_ID = /^([a-z0-9][a-z0-9-]{0,120})\/ep-(\d{1,5})-([a-z0-9]{1,16})$/;
var CATALOG_TTL_MS = 10 * 60 * 1e3;
var catalogs = ttlCache({
  ttlMs: CATALOG_TTL_MS,
  maxEntries: 1,
  keep: titles => titles.length > 0
});
var episodeServers = ttlCache({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 32,
  keep: servers => servers.length > 0
});
function createKaa(ctx, customBaseURL) {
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
  var baseUrl = createCustomBaseUrl("https://kaa.al", customBaseURL);
  var config = {
    name: "Kaa",
    languages: "en",
    classPath: "ANIME.Kaa",
    logo: `${baseUrl}/img/logo.png`,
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
  var siteImage = (image, kind) => {
    var name = image?.hq || image?.sm;
    return name ? `${baseUrl}/image/${kind}/${name}.jpg` : void 0;
  };
  var cleanTitle = title => {
    if (typeof title !== "string") return "";
    var plain = title.replace(/"/g, "").trim().replace(/^[[【]+/, "").replace(/[\]】]+$/, "").trim();
    return plain || title.trim();
  };
  var toFormat = type => {
    var format = typeof type === "string" ? type.trim().toUpperCase().replace(/[\s-]+/g, "_") : "";
    return FORMATS.has(format) ? format : void 0;
  };
  var toFuzzyDate = date => {
    if (typeof date !== "string") return void 0;
    var match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
    if (!match) return void 0;
    return {
      year: Number(match[1]),
      month: Number(match[2]),
      day: Number(match[3])
    };
  };
  var toResult = title => ({
    id: String(title.slug),
    title: cleanTitle(title.title) || cleanTitle(title.title_en) || cleanTitle(title.title_original),
    japaneseTitle: title.title_original || void 0,
    url: title.slug ? `${baseUrl}/${title.slug}` : void 0,
    image: siteImage(title.poster, "poster"),
    cover: siteImage(title.banner, "banner"),
    type: toFormat(title.type),
    status: toMediaStatus(title.status),
    releaseDate: title.year ? String(title.year) : void 0,
    totalEpisodes: void 0
  });
  var catalog = async () => {
    var titles = await catalogs.get(baseUrl, async () => {
      var {
        data
      } = await axios.get(`${baseUrl}/api/anime`, {
        headers: hdrs(`${baseUrl}/`)
      });
      var items = data?.result;
      if (!Array.isArray(items)) {
        throw providerError("[Kaa] The site answered its catalog without titles", {
          provider: config.name
        });
      }
      return items.filter(item => typeof item?.slug === "string" && item.slug);
    });
    return titles;
  };
  var search = async function (query) {
    var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
    var wanted = query.trim().toLowerCase();
    var titles = await catalog();
    var matches = wanted ? titles.filter(title => [title.title, title.title_en, title.title_original].some(name => typeof name === "string" && name.toLowerCase().includes(wanted))) : titles;
    return {
      currentPage: page,
      hasNextPage: false,
      totalResults: matches.length,
      results: page === 1 ? matches.map(toResult) : []
    };
  };
  var parseTitleId = id => {
    var slug = String(id).trim();
    if (!TITLE_ID.test(slug)) {
      throw providerError(`[Kaa] Not a title id: ${id} (expected the show slug)`, {
        kind: "not-found",
        provider: config.name
      });
    }
    return slug;
  };
  var locales = async slug => {
    var {
      data
    } = await axios.get(`${baseUrl}/api/show/${slug}/language`, {
      headers: hdrs(`${baseUrl}/${slug}`)
    });
    var list = data?.result;
    return Array.isArray(list) ? list.filter(locale => typeof locale === "string" && !!locale) : [];
  };
  var fetchAnimeInfo = async id => {
    var slug = parseTitleId(id);
    var [show, available] = await Promise.all([axios.get(`${baseUrl}/api/show/${slug}`, {
      headers: hdrs(`${baseUrl}/${slug}`)
    }).then(_ref2 => {
      var {
        data
      } = _ref2;
      return data;
    }), locales(slug).catch(() => [])]);
    if (!show || typeof show !== "object" || !show.slug) {
      throw providerError(`[Kaa] The site answered ${id} without a title`, {
        provider: config.name
      });
    }
    var language = available[0] ?? "ja-JP";
    var {
      data: page
    } = await axios.get(`${baseUrl}/api/show/${slug}/episodes`, {
      params: {
        ep: 1,
        lang: language
      },
      headers: hdrs(`${baseUrl}/${slug}`)
    });
    var listed = page?.result;
    var episodes = Array.isArray(listed) ? listed : [];
    var result = toResult(show);
    return {
      ...result,
      description: typeof show.synopsis === "string" ? show.synopsis.trim() || void 0 : void 0,
      season: typeof show.season === "string" ? show.season.toUpperCase() : void 0,
      startDate: toFuzzyDate(show.start_date),
      endDate: toFuzzyDate(show.end_date),
      duration: typeof show.episode_duration === "number" ? Math.round(show.episode_duration / 60) : void 0,
      genres: Array.isArray(show.genres) ? show.genres : [],
      totalEpisodes: episodes.length || void 0,
      sub: episodes.length,
      dub: available.length > 1 ? episodes.length : 0,
      hasSub: episodes.length > 0,
      hasDub: available.length > 1,
      episodes: episodes.filter(ep => typeof ep?.episode_number === "number" && typeof ep.slug === "string" && !!ep.slug).map(ep => ({
        id: `${slug}/ep-${ep.episode_number}-${ep.slug}`,
        number: ep.episode_number,
        title: ep.title || void 0,
        image: siteImage(ep.thumbnail, "thumbnail"),
        url: `${baseUrl}/${slug}/ep-${ep.episode_number}-${ep.slug}`
      }))
    };
  };
  var parseEpisodeId = episodeId => {
    var match = EPISODE_ID.exec(String(episodeId).trim());
    if (!match) {
      throw providerError(`[Kaa] Not an episode id: ${episodeId} (expected <show slug>/ep-<number>-<hash>)`, {
        kind: "not-found",
        provider: config.name
      });
    }
    return {
      slug: match[1],
      path: `${match[1]}/ep-${match[2]}-${match[3]}`
    };
  };
  var loadServers = async episodeId => {
    var {
      path
    } = parseEpisodeId(episodeId);
    return episodeServers.get(`${baseUrl} ${path}`, async () => {
      var {
        data
      } = await axios.get(`${baseUrl}/${path}`, {
        headers: {
          "User-Agent": USER_AGENT,
          "Referer": `${baseUrl}/`
        }
      });
      var html = String(data);
      var block = html.match(/servers:\s*(\[[\s\S]*?\])\s*,\s*(?:broadcast|\w+:)/);
      if (!block) return [];
      var servers = [];
      for (var entry of block[1].matchAll(/\{name:"([^"]*)",shortName:"([^"]*)",src:"([^"]*)"\}/g)) {
        var [, label, shortName, rawSrc] = entry;
        var src = rawSrc.replace(/\\u002F/gi, "/").replace(/\\\//g, "/");
        if (!/^https?:\/\//.test(src)) continue;
        servers.push({
          name: serverName("krussdomi", label || shortName || ""),
          url: src,
          label: label || shortName
        });
      }
      return servers;
    });
  };
  var fetchEpisodeServers = async function (episodeId) {
    var _subOrDub = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : SubOrDubEnum.SUB;
    var servers = await loadServers(episodeId);
    if (!servers.length) {
      throw providerError(`[Kaa] The episode ${episodeId} listed no servers`, {
        kind: "not-found",
        provider: config.name
      });
    }
    return servers.map(server => ({
      ...server
    }));
  };
  var fetchEpisodeSources = async function (episodeId, server) {
    var _subOrDub = arguments.length > 2 && arguments[2] !== undefined ? arguments[2] : SubOrDubEnum.SUB;
    var servers = await loadServers(episodeId);
    var picked = pickServer(servers, server);
    return extractors.Krussdomi(ctx).extract(new PolyURL(picked.url), `${baseUrl}/`);
  };
  return {
    ...config,
    capabilities: {},
    search,
    fetchAnimeInfo,
    fetchEpisodeServers,
    fetchEpisodeSources
  };
}