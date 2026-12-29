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

// src/providers/movies/multimovies/create-multimovies.ts
var create_multimovies_exports = {};
__export(create_multimovies_exports, {
  createMultiMovies: () => createMultiMovies
});
module.exports = __toCommonJS(create_multimovies_exports);

// src/providers/common/concurrency.ts
function mapLimit(items, limit, fn) {
  var results = new Array(items.length);
  var errors = [];
  var next = 0;
  var worker = async () => {
    while (next < items.length && errors.length === 0) {
      var index = next++;
      try {
        results[index] = await fn(items[index], index);
      } catch (error) {
        errors.push({
          index,
          error
        });
      }
    }
  };
  var workers = Math.min(Math.max(1, Math.floor(limit) || 1), items.length);
  return Promise.all(Array.from({
    length: workers
  }, worker)).then(() => {
    if (errors.length) throw errors.reduce((first, e) => e.index < first.index ? e : first).error;
    return results;
  });
}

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

// src/providers/common/search.ts
function emptySearch() {
  var page = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : 1;
  return {
    currentPage: page,
    hasNextPage: false,
    results: []
  };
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

// src/providers/movies/site-paths.ts
var pathOf = url => url.replace(/^https?:\/\/[^/]+/i, "").replace(/[?#].*$/, "");
function pageId(url, baseUrl) {
  var path = pathOf(url);
  var basePath = pathOf(baseUrl).replace(/\/+$/, "");
  var relative = basePath && path.startsWith(`${basePath}/`) ? path.slice(basePath.length) : path;
  return relative.replace(/^\/+|\/+$/g, "");
}
function pageUrl(id, baseUrl) {
  return /^https?:\/\//i.test(id) ? id : `${baseUrl}/${id.replace(/^\/+/, "")}`;
}

// src/providers/movies/multimovies/create-multimovies.ts
var EXTRACTOR_FOR = {
  "gd mirror": "GdMirror",
  "cineverse": "Cineverse"
};
var SERVER_ORDER = Object.keys(EXTRACTOR_FOR);
var playerLists = ttlCache({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 16,
  keep: list => list.length > 0
});
function scriptObject(html, name) {
  var start = new RegExp(`(?:const|let|var)\\s+${name}\\s*=\\s*\\{`).exec(html);
  if (!start) return void 0;
  var open = start.index + start[0].length - 1;
  var depth = 0;
  var inString = false;
  for (var i = open; i < html.length; i++) {
    var ch = html[i];
    if (inString) {
      if (ch === "\\") i++;else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;else if (ch === "{") depth++;else if (ch === "}" && --depth === 0) {
      try {
        return JSON.parse(html.slice(open, i + 1));
      } catch {
        return void 0;
      }
    }
  }
  return void 0;
}
function createMultiMovies(ctx, customBaseURL) {
  var {
    load,
    extractors,
    enums,
    axios,
    createCustomBaseUrl,
    PolyURL,
    USER_AGENT
  } = ctx;
  var {
    GdMirror,
    Cineverse
  } = extractors;
  var READERS = {
    GdMirror,
    Cineverse
  };
  var {
    TvType: TvTypeEnum
  } = enums;
  var baseUrl = createCustomBaseUrl("https://m1.multimovies.living", customBaseURL);
  var config = {
    name: "MultiMovies",
    languages: "all",
    classPath: "MOVIES.MultiMovies",
    logo: `${baseUrl}/assets/img/logo.png`,
    baseUrl,
    isNSFW: false,
    isWorking: true
  };
  var supportedTypes = /* @__PURE__ */new Set([TvTypeEnum.MOVIE, TvTypeEnum.TVSERIES]);
  var getHtml = async url => (await axios.get(url, {
    headers: {
      "User-Agent": USER_AGENT,
      "Referer": `${baseUrl}/`
    }
  })).data;
  var typeOf = id => id.startsWith("series/") ? TvTypeEnum.TVSERIES : TvTypeEnum.MOVIE;
  var cards = $ => $("article.poster-card").toArray().flatMap(el => {
    var card = $(el);
    var href = card.find("a.poster-art").attr("href") ?? "";
    var id = pageId(href, baseUrl);
    if (!/^(series|movie)\//.test(id)) return [];
    var saved = {};
    try {
      saved = JSON.parse(card.find("[data-save-title]").attr("data-save-title") ?? "{}");
    } catch {}
    var rating = parseFloat(card.find(".poster-rating").text().replace(/[^\d.]/g, ""));
    return [{
      id,
      title: saved.title || card.find("a.poster-art").attr("aria-label") || card.find("img").attr("alt") || "",
      url: pageUrl(id, baseUrl),
      image: saved.poster || card.find("img").attr("src") || "",
      releaseDate: saved.year ? String(saved.year) : card.find(".poster-meta").text().split("\xB7")[0].trim(),
      rating: Number.isFinite(rating) ? rating : void 0,
      type: typeOf(id)
    }];
  });
  var listPage = async (url, page) => {
    var $ = load(await getHtml(url));
    return {
      currentPage: page,
      hasNextPage: $('nav.pagination a[rel="next"]').length > 0,
      results: cards($)
    };
  };
  var search = async function (query) {
    var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
    if (page > 1) return emptySearch(page);
    var $ = load(await getHtml(`${baseUrl}/search?q=${encodeURIComponent(query)}`));
    var results = cards($);
    return {
      currentPage: 1,
      hasNextPage: false,
      totalResults: results.length,
      results
    };
  };
  var linkedData = $ => {
    for (var el of $('script[type="application/ld+json"]').toArray()) {
      try {
        var data = JSON.parse($(el).text());
        if (data && (data["@type"] === "TVSeries" || data["@type"] === "Movie")) return data;
      } catch {}
    }
    return {};
  };
  var trailerOf = $ => {
    for (var el of $('script[type="application/ld+json"]').toArray()) {
      try {
        var data = JSON.parse($(el).text());
        var url = data?.["@type"] === "VideoObject" ? data.embedUrl || data.contentUrl : void 0;
        if (typeof url === "string" && url) {
          return {
            id: /(?:embed\/|v=)([\w-]{6,})/.exec(url)?.[1] ?? "",
            url
          };
        }
      } catch {}
    }
    return void 0;
  };
  var episodesOf = $ => $(".cinejoy-ep-card").toArray().flatMap(el => {
    var card = $(el);
    var [, season, number] = /^ep-item-(\d+)-(\d+)$/.exec(card.attr("id") ?? "") ?? [];
    var href = card.find("a.cinejoy-ep-name").attr("href") ?? card.find("a.cinejoy-ep-thumb-link").attr("href");
    if (!season || !number || !href) return [];
    var image = card.find("img.cinejoy-ep-img").attr("src");
    return [{
      id: pageId(href, baseUrl),
      season: Number(season),
      number: Number(number),
      title: card.find(".cinejoy-ep-name").text().trim() || card.find("img.cinejoy-ep-img").attr("alt") || "",
      description: card.find(".cinejoy-ep-desc").text().trim() || void 0,
      url: pageUrl(href, baseUrl),
      image: image && !image.startsWith("/assets/") ? image : void 0,
      duration: card.find(".cinejoy-ep-badge-time").text().trim() || void 0
    }];
  });
  var fetchMediaInfo = async mediaId => {
    var url = pageUrl(mediaId, baseUrl).replace(/[?#].*$/, "");
    var id = pageId(url, baseUrl);
    var html = await getHtml(url);
    var $ = load(html);
    var data = linkedData($);
    var item = scriptObject(html, "watchItem") ?? {};
    var genres = Array.isArray(data.genre) ? data.genre : typeof data.genre === "string" ? [data.genre] : [];
    var rating = parseFloat(data.aggregateRating?.ratingValue);
    var info = {
      id,
      title: data.name || item.title || $("h1").first().text().trim(),
      url,
      image: item.poster || (Array.isArray(data.image) ? data.image[0] : data.image) || void 0,
      cover: item.backdrop || void 0,
      description: typeof data.description === "string" ? data.description.trim() : void 0,
      type: typeOf(id),
      releaseDate: typeof data.datePublished === "string" ? data.datePublished.slice(0, 4) : void 0,
      genres,
      rating: Number.isFinite(rating) ? rating : void 0,
      duration: typeof data.duration === "string" ? data.duration : void 0,
      trailer: trailerOf($)
    };
    if (info.type !== TvTypeEnum.TVSERIES) {
      info.episodes = [{
        id,
        title: String(info.title),
        url,
        image: info.cover || info.image
      }];
      return info;
    }
    var shown = Number($("select.cinejoy-season-select option[selected]").attr("value")) || 1;
    var others = $("select.cinejoy-season-select option").toArray().map(el => Number($(el).attr("value"))).filter(season => Number.isInteger(season) && season > 0 && season !== shown);
    var rest = await mapLimit(others, 3, async season => episodesOf(load(await getHtml(`${url}?season=${season}`))));
    info.episodes = [...episodesOf($), ...rest.flat()].sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.number ?? 0) - (b.number ?? 0));
    return info;
  };
  var loadPlayers = episodeId => {
    var url = pageUrl(episodeId, baseUrl);
    return playerLists.get(url, async () => {
      var watchConfig = scriptObject(await getHtml(url), "watchConfig");
      return Array.isArray(watchConfig?.initialServers) ? watchConfig.initialServers : [];
    });
  };
  var playable = players => players.flatMap(player => {
    var label = String(player.name ?? "").trim();
    var extractor = EXTRACTOR_FOR[label.toLowerCase()];
    if (!extractor || !player.url) return [];
    return [{
      name: serverName(extractor.toLowerCase(), label),
      url: player.url,
      label,
      extractor
    }];
  }).sort((a, b) => SERVER_ORDER.indexOf(a.label.toLowerCase()) - SERVER_ORDER.indexOf(b.label.toLowerCase()));
  var fetchEpisodeServers = async (episodeId, _mediaId) => playable(await loadPlayers(episodeId)).map(_ref => {
    var {
      name,
      url,
      label
    } = _ref;
    return {
      name,
      url,
      label
    };
  });
  var fetchEpisodeSources = async (episodeId, _mediaId, server) => {
    var servers = playable(await loadPlayers(episodeId));
    if (!servers.length) {
      throw providerError("[MultiMovies] None of this page's players has an extractor yet", {
        kind: "not-found",
        provider: config.name
      });
    }
    var picked = pickServer(servers, server);
    return READERS[picked.extractor](ctx).extract(new PolyURL(picked.url), `${baseUrl}/`);
  };
  var fetchPopular = function () {
    var page = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : 1;
    return listPage(`${baseUrl}/trending?page=${page}`, page);
  };
  var fetchByGenre = function (genre) {
    var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
    return listPage(`${baseUrl}/genre/${encodeURIComponent(genre)}?page=${page}`, page);
  };
  return {
    ...config,
    supportedTypes,
    search,
    fetchMediaInfo,
    fetchEpisodeSources,
    fetchEpisodeServers,
    fetchPopular,
    fetchByGenre
  };
}