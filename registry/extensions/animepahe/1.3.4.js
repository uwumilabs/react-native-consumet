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

// src/providers/anime/animepahe/create-animepahe.ts
var create_animepahe_exports = {};
__export(create_animepahe_exports, {
  createAnimePahe: () => createAnimePahe
});
module.exports = __toCommonJS(create_animepahe_exports);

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

// src/providers/anime/helpers.ts
function webViewJson(html, url) {
  var text = (html ?? "").replace(/<[^>]*>/g, "").trim();
  if (!text) throw new Error(`Empty response from ${url}`);
  return JSON.parse(text);
}

// src/providers/anime/animepahe/create-animepahe.ts
var challenges = /* @__PURE__ */new Map();
var CLEARANCE_MS = 15 * 60 * 1e3;
var clearedOrigins = /* @__PURE__ */new Map();
var originOf = url => (String(url).match(/^[a-z][a-z\d+.-]*:\/\/[^/?#]*/i) || [String(url)])[0].toLowerCase();
var originCleared = origin => {
  var since = clearedOrigins.get(origin);
  return since !== void 0 && Date.now() - since < CLEARANCE_MS;
};
var isCleared = url => originCleared(originOf(url));
var markCleared = url => {
  var origin = originOf(url);
  if (!originCleared(origin)) clearedOrigins.set(origin, Date.now());
};
function mapCleared(items, limit, urlOf, load) {
  var firstLoads = /* @__PURE__ */new Map();
  return mapLimit(items, limit, async item => {
    var origin = originOf(urlOf(item));
    if (!originCleared(origin)) {
      var first = firstLoads.get(origin);
      if (!first) {
        var loading = load(item);
        firstLoads.set(origin, loading);
        return loading;
      }
      await first;
    }
    return load(item);
  });
}
var playPages = ttlCache({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 16,
  keep: html => html.includes("resolutionMenu")
});
function createAnimePahe(ctx, customBaseURL) {
  var {
    load,
    extractors,
    enums,
    createCustomBaseUrl,
    PolyURL,
    NativeConsumet
  } = ctx;
  var {
    Kwik
  } = extractors;
  var {
    makeGetRequestWithWebView
  } = NativeConsumet;
  var {
    SubOrDub: SubOrDubEnum
  } = enums;
  var baseUrl = createCustomBaseUrl("https://animepahe.pw", customBaseURL);
  var config = {
    name: "AnimePahe",
    languages: "en",
    classPath: "ANIME.AnimePahe",
    logo: "https://animepahe.pw/web-app-manifest-512x512.png",
    baseUrl,
    isNSFW: false,
    isWorking: true,
    isDubAvailableSeparately: true
  };
  var ensureChallengePassed = () => {
    var challenge = challenges.get(baseUrl);
    if (!challenge) {
      challenge = makeGetRequestWithWebView(baseUrl, {}).then(() => markCleared(baseUrl), err => {
        challenges.delete(baseUrl);
        throw err;
      });
      challenges.set(baseUrl, challenge);
    }
    return challenge;
  };
  var webViewGet = async (url, headers, parse) => {
    for (var attempt = 1;; attempt++) {
      var html = void 0;
      try {
        html = (await makeGetRequestWithWebView(url, headers)).html ?? "";
      } catch (err) {
        if (attempt < 3 && String(err?.message ?? err).includes("QUIC")) continue;
        throw err;
      }
      var parsed = void 0;
      try {
        parsed = parse(html);
      } catch (err) {
        if (attempt >= 3) throw err;
        await new Promise(resolve => setTimeout(resolve, 800));
        continue;
      }
      markCleared(url);
      return parsed;
    }
  };
  var webViewPage = async url => webViewGet(url, {
    Referer: baseUrl
  }, html => load(html));
  var webViewApi = async function (url) {
    var referer = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : baseUrl;
    return webViewGet(url, {
      "Accept": "application/json, text/javascript, */*; q=0.01",
      "X-Requested-With": "XMLHttpRequest",
      "Referer": referer
    }, html => webViewJson(html, url));
  };
  var mapEpisode = (session, item) => ({
    id: `${session}/${item.session}`,
    number: item.episode,
    title: item.title,
    image: item.snapshot,
    duration: item.duration,
    isSubbed: item.audio === "jpn" || item.audio === "eng",
    isDubbed: item.audio === "eng",
    releaseDate: item.created_at,
    url: `${baseUrl}/play/${session}/${item.session}`
  });
  var fetchEpisodePage = async (session, page) => webViewApi(`${baseUrl}/api?m=release&id=${session}&sort=episode_asc&page=${page}`, `${baseUrl}/anime/${session}`);
  var search = async function (query) {
    var _page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
    await ensureChallengePassed();
    var data = await webViewApi(`${baseUrl}/api?m=search&q=${encodeURIComponent(query)}`);
    return {
      results: data.data.map(item => ({
        id: item.session,
        title: item.title,
        image: item.poster,
        rating: item.score,
        releaseDate: item.year,
        type: item.type
      }))
    };
  };
  var fetchAnimeInfo = async function (id) {
    var episodePage = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : -1;
    var firstEpisodes = () => fetchEpisodePage(id, episodePage < 0 ? 1 : episodePage);
    var together = isCleared(baseUrl);
    var animePage = webViewPage(`${baseUrl}/anime/${id}`);
    var firstLoad = together ? firstEpisodes() : void 0;
    firstLoad?.catch(() => void 0);
    var $ = await animePage;
    var animeInfo = {
      id,
      title: $("div.title-wrapper > h1 > span").first().text()
    };
    animeInfo.image = $("div.anime-poster a").attr("href");
    var cover = $("div.anime-cover").attr("data-src");
    animeInfo.cover = cover ? `https:${cover}` : void 0;
    animeInfo.description = $("div.anime-summary").text().trim();
    animeInfo.genres = $("div.anime-genre ul li").map((_, el) => $(el).find("a").attr("title")).get();
    animeInfo.hasSub = true;
    animeInfo.status = toMediaStatus($('div.anime-info p:icontains("Status:") a').text());
    animeInfo.type = $('div.anime-info > p:contains("Type:") > a').text().trim().toUpperCase();
    animeInfo.releaseDate = $('div.anime-info > p:contains("Aired:")').text().split("to")[0].replace("Aired:", "").trim();
    animeInfo.studios = $('div.anime-info > p:contains("Studio:")').text().replace("Studio:", "").trim().split("\n");
    animeInfo.totalEpisodes = parseInt($('div.anime-info > p:contains("Episodes:")').text().replace("Episodes:", ""));
    var relatedCard = el => {
      var anchor = $(el).find(".col-2 > a");
      var animeId = anchor.attr("href")?.split("/")[2];
      return {
        id: animeId,
        title: anchor.attr("title"),
        image: $(el).find(".col-2 > a > img").attr("src") || $(el).find(".col-2 > a > img").attr("data-src"),
        url: `${baseUrl}/anime/${animeId}`,
        releaseDate: $(el).find("div.col-9 > a").text().trim(),
        status: toMediaStatus($(el).find("div.col-9 > strong").text())
      };
    };
    animeInfo.recommendations = $("div.anime-recommendation .col-sm-6").toArray().map(relatedCard);
    animeInfo.relations = $("div.anime-relation .col-sm-6").toArray().map(el => ({
      ...relatedCard(el),
      relationType: $(el).find("h4 > span").text().trim()
    }));
    animeInfo.episodes = [];
    var firstPage = await (firstLoad || firstEpisodes());
    if (episodePage < 0) {
      animeInfo.episodePages = firstPage.last_page;
      animeInfo.episodes.push(...firstPage.data.map(item => mapEpisode(id, item)));
      var pages = [];
      for (var i = 2; i <= firstPage.last_page; i++) pages.push(i);
      var rest = await mapLimit(pages, 3, async page => (await fetchEpisodePage(id, page)).data.map(item => mapEpisode(id, item)));
      for (var episodes of rest) animeInfo.episodes.push(...episodes);
    } else {
      animeInfo.episodes.push(...firstPage.data.map(item => mapEpisode(id, item)));
    }
    return animeInfo;
  };
  var fetchPlayers = async (episodeId, subOrDub) => {
    var url = `${baseUrl}/play/${episodeId}`;
    var $ = load(await playPages.get(url, () => webViewGet(url, {
      Referer: baseUrl
    }, html => html)));
    var players = $("div#resolutionMenu > button").toArray().map(el => ({
      name: serverName("kwik", `${$(el).attr("data-fansub")}-${$(el).attr("data-resolution")}`),
      url: $(el).attr("data-src"),
      label: $(el).text().replace(/\s+/g, " ").trim(),
      isDub: $(el).attr("data-audio") === "eng"
    })).filter(player => subOrDub === SubOrDubEnum.DUB ? player.isDub : subOrDub === SubOrDubEnum.SUB ? !player.isDub : true);
    var downloads = $("div#pickDownload > a").toArray().map(el => ({
      url: $(el).attr("href"),
      quality: $(el).text()
    }));
    return {
      players,
      downloads
    };
  };
  var fetchEpisodeSources = async function (episodeId, server) {
    var subOrDub = arguments.length > 2 && arguments[2] !== undefined ? arguments[2] : SubOrDubEnum.SUB;
    var {
      players,
      downloads
    } = await fetchPlayers(episodeId, subOrDub);
    var iSource = {
      sources: [],
      download: downloads
    };
    var named = serversNamed(players, server);
    var loadPlayer = async player => {
      var res = await Kwik(ctx).extract(new PolyURL(player.url), `${baseUrl}/`);
      markCleared(player.url);
      var sources = [];
      for (var source of res.sources) {
        sources.push({
          ...source,
          quality: (player.label.match(/(\d{3,4})p/) || [])[0]
        });
      }
      return {
        headers: res.headers,
        sources
      };
    };
    var loaded = await mapCleared(named, 3, player => player.url, loadPlayer);
    for (var {
      headers,
      sources
    } of loaded) {
      iSource.headers = headers;
      iSource.sources.push(...sources);
    }
    return iSource;
  };
  var fetchEpisodeServers = async function (episodeId) {
    var subOrDub = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : SubOrDubEnum.SUB;
    var {
      players
    } = await fetchPlayers(episodeId, subOrDub);
    return players.map(_ref2 => {
      var {
        name,
        url,
        label,
        isDub
      } = _ref2;
      return {
        name,
        url,
        label,
        isDub
      };
    });
  };
  return {
    ...config,
    capabilities: {
      aniZipEpisodes: true
    },
    search,
    fetchAnimeInfo,
    fetchEpisodeSources,
    fetchEpisodeServers
  };
}