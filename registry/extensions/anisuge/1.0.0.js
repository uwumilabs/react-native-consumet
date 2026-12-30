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

// src/providers/anime/anisuge/create-anisuge.ts
var create_anisuge_exports = {};
__export(create_anisuge_exports, {
  createAniSuge: () => createAniSuge
});
module.exports = __toCommonJS(create_anisuge_exports);

// src/providers/anime/helpers.ts
var EPISODE = "$episode$";
function toEpisodeId(animeId, siteId) {
  return `${animeId}${EPISODE}${siteId}`;
}
function siteEpisodeId(id) {
  if (!id.includes(EPISODE)) return void 0;
  return id.split(EPISODE)[1].replace(/\$(sub|dub|auto|both)$/i, "");
}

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

// src/providers/anime/anisuge/create-anisuge.ts
var FORMATS = /* @__PURE__ */new Set(["TV", "TV_SHORT", "TV_SPECIAL", "MOVIE", "SPECIAL", "OVA", "ONA", "MUSIC"]);
var MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
var episodeLists = ttlCache({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 8,
  keep: html => html.includes("data-ids")
});
var serverLists = ttlCache({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 16,
  keep: html => html.includes("data-link-id")
});
var serverLinks = ttlCache({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 32,
  keep: link => !!link
});
function createAniSuge(ctx, customBaseURL) {
  var {
    axios,
    load,
    extractors,
    enums,
    createCustomBaseUrl,
    PolyURL,
    USER_AGENT
  } = ctx;
  var {
    MegaPlay
  } = extractors;
  var {
    SubOrDub: SubOrDubEnum
  } = enums;
  var baseUrl = createCustomBaseUrl("https://anisuge.tv", customBaseURL);
  var config = {
    name: "AniSuge",
    languages: "en",
    classPath: "ANIME.AniSuge",
    logo: `${baseUrl}/animesuge/images/favicon.png`,
    baseUrl,
    isNSFW: false,
    isWorking: true,
    isDubAvailableSeparately: true
  };
  var pageHeaders = {
    "User-Agent": USER_AGENT,
    "Accept": "text/html,application/xhtml+xml"
  };
  var ajaxHeaders = referer => ({
    "User-Agent": USER_AGENT,
    "Accept": "application/json, text/javascript, */*; q=0.01",
    "X-Requested-With": "XMLHttpRequest",
    "Referer": referer
  });
  var text = value => typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  var count = value => parseInt(text(value).replace(/[^\d]/g, ""), 10) || 0;
  var toFormat = value => {
    var format = text(value).toUpperCase().replace(/[\s-]+/g, "_");
    return FORMATS.has(format) ? format : void 0;
  };
  var toFuzzyDate = value => {
    var match = /([A-Za-z]{3})[a-z]*\s+(\d{1,2}),\s*(\d{4})/.exec(text(value));
    if (!match) return void 0;
    var month = MONTHS.indexOf(match[1].toLowerCase()) + 1;
    return month ? {
      year: Number(match[3]),
      month,
      day: Number(match[2])
    } : void 0;
  };
  var toMinutes = value => {
    var duration = text(value);
    var hours = /(\d+)\s*h/i.exec(duration)?.[1];
    var minutes = /(\d+)\s*m/i.exec(duration)?.[1];
    if (hours || minutes) return Number(hours ?? 0) * 60 + Number(minutes ?? 0) || void 0;
    var plain = parseInt(duration, 10);
    return Number.isFinite(plain) && plain > 0 ? plain : void 0;
  };
  var linkedNames = ($, row) => {
    var names = [];
    $(row).find("a").each((_, link) => {
      var name = text($(link).find('span[itemprop="name"]').first().text()) || text($(link).text());
      if (name && name.toLowerCase() !== "unknown" && !names.includes(name)) names.push(name);
    });
    return names;
  };
  var cardOf = ($, el) => {
    var card = $(el);
    var poster = card.find("a.poster").first();
    var href = poster.attr("href") ?? "";
    var id = href.match(/\/anime\/([^/?#]+)/)?.[1];
    var name = card.find(".name a").first();
    var title = text(name.text());
    if (!id || !title) return void 0;
    var counts = card.find(".dub-sub-total");
    var image = card.find(".poster img").first();
    return {
      id,
      title,
      japaneseTitle: text(name.attr("data-jp")) || void 0,
      url: `${baseUrl}/anime/${id}`,
      image: image.attr("src") || image.attr("data-src") || void 0,
      type: toFormat(card.find(".item-status .type").first().text()),
      sub: count(counts.find(".sub").first().text()),
      dub: count(counts.find(".dub").first().text()),
      totalEpisodes: count(counts.find(".total").first().text()) || void 0
    };
  };
  var search = async function (query) {
    var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
    var {
      data
    } = await axios.get(`${baseUrl}/filter?keyword=${encodeURIComponent(query)}&page=${page}`, {
      headers: pageHeaders
    });
    var $ = load(data);
    var results = [];
    var seen = /* @__PURE__ */new Set();
    $(".item").each((_, el) => {
      var result = cardOf($, el);
      if (!result || seen.has(result.id)) return;
      seen.add(result.id);
      results.push(result);
    });
    if (!results.length) return emptySearch(page);
    return {
      currentPage: page,
      hasNextPage: false,
      totalResults: results.length,
      results
    };
  };
  var parseEpisodes = html => {
    var $ = load(html);
    var episodes = [];
    $("a[data-ids]").each((index, el) => {
      var anchor = $(el);
      var ids = anchor.attr("data-ids");
      var id = anchor.attr("data-id");
      if (!ids || !id) return;
      episodes.push({
        id,
        number: parseInt(anchor.attr("data-slug") ?? "", 10) || index + 1,
        title: text(anchor.attr("data-num")) || void 0,
        ids,
        sub: anchor.attr("data-sub") === "1",
        dub: anchor.attr("data-dub") === "1",
        malId: anchor.attr("data-mal") || void 0
      });
    });
    return episodes;
  };
  var episodeList = animeId => episodeLists.get(animeId, async () => {
    var {
      data
    } = await axios.get(`${baseUrl}/ajax/episode/list/${encodeURIComponent(animeId)}`, {
      headers: ajaxHeaders(`${baseUrl}/`)
    });
    var html = typeof data?.result === "string" ? data.result : "";
    if (!html) {
      throw providerError(`[AniSuge] The site answered no episode list for ${animeId}`, {
        provider: config.name
      });
    }
    return html;
  });
  var fetchAnimeInfo = async id => {
    var slug = text(String(id)).replace(/^.*\/anime\//, "").split(/[/?#]/)[0];
    var url = `${baseUrl}/anime/${slug}`;
    var {
      data
    } = await axios.get(url, {
      headers: pageHeaders
    });
    var $ = load(data);
    var heading = $("#media-info h1.title").first();
    var title = text(heading.text()) || text($("h1").first().text());
    if (!title) {
      throw providerError(`[AniSuge] The site answered ${id} without a title`, {
        kind: "not-found",
        provider: config.name
      });
    }
    var info = $("#media-info");
    var status = info.find(".status").first();
    var counts = status.find(".dub-sub-total");
    var poster = info.find(".poster img").first();
    var type = toFormat(status.find(".type").first().text());
    var mediaStatus;
    var season;
    var startDate;
    var endDate;
    var duration;
    var totalEpisodes;
    var genres = [];
    var studios = [];
    var producers = [];
    var rows = info.find(".meta > div");
    (rows.length ? rows : $(".meta > div")).each((_, el) => {
      var row = $(el);
      var label = text(row.children("div").first().text()).replace(/:$/, "").toLowerCase();
      var value = text(row.find("span").first().text());
      if (label === "type") type = toFormat(value) ?? type;else if (label === "premiered") season = value.split(/\s+/)[0]?.toUpperCase() || void 0;else if (label === "aired") {
        var [from, to] = value.split(/\s+to\s+/i);
        startDate = toFuzzyDate(from);
        endDate = toFuzzyDate(to);
      } else if (label === "status") mediaStatus = toMediaStatus(value);else if (label === "duration") duration = toMinutes(value);else if (label === "episodes") totalEpisodes = parseInt(value, 10) || void 0;else if (label === "genre" || label === "genres") genres.push(...linkedNames($, row));else if (label === "studios") studios.push(...linkedNames($, row));else if (label === "producers") producers.push(...linkedNames($, row));
    });
    var siteId = text($(".rating-box[data-id]").first().attr("data-id")) || text($("#media-info [data-id]").first().attr("data-id")) || text($("[data-tip]").first().attr("data-tip"));
    var episodes = siteId ? parseEpisodes(await episodeList(siteId)) : [];
    var sub = count(counts.find(".sub").first().text()) || episodes.filter(ep => ep.sub).length;
    var dub = count(counts.find(".dub").first().text()) || episodes.filter(ep => ep.dub).length;
    var score = parseFloat(text($(".rating-box").first().attr("data-score")));
    return {
      id: slug,
      title,
      japaneseTitle: text(heading.attr("data-jp")) || text(info.find(".maindata > p").first().text()) || void 0,
      url,
      image: poster.attr("src") || $('meta[property="og:image"]').attr("content") || void 0,
      type,
      status: mediaStatus,
      rating: Number.isFinite(score) ? score : void 0,
      season,
      startDate,
      endDate,
      duration,
      description: text(info.find('.description .full[data-name="full"] > div').first().text()) || text(info.find('.description .short[data-name="short"] > div').first().text()) || void 0,
      genres,
      studios,
      producers,
      malId: episodes.find(ep => ep.malId)?.malId,
      totalEpisodes: episodes.length || totalEpisodes,
      sub,
      dub,
      hasSub: sub > 0,
      hasDub: dub > 0,
      episodes: episodes.map(episode => ({
        id: toEpisodeId(siteId, episode.id),
        number: episode.number,
        title: episode.title,
        url: `${url}/ep-${episode.number}`,
        isSubbed: episode.sub,
        isDubbed: episode.dub
      }))
    };
  };
  var siteEpisode = async episodeId => {
    var animeId = text(String(episodeId).split("$episode$")[0]);
    var siteId = siteEpisodeId(String(episodeId));
    if (!animeId || !siteId || animeId === String(episodeId)) {
      throw providerError(`[AniSuge] Not an episode id: ${episodeId} (expected <anime id>$episode$<episode id>)`, {
        kind: "not-found",
        provider: config.name
      });
    }
    var episode = parseEpisodes(await episodeList(animeId)).find(listed => listed.id === siteId);
    if (!episode) {
      throw providerError(`[AniSuge] The episode list of ${animeId} has no episode ${siteId}`, {
        kind: "not-found",
        provider: config.name
      });
    }
    return episode;
  };
  var listServers = async (episodeId, subOrDub) => {
    var episode = await siteEpisode(episodeId);
    var url = `${baseUrl}/ajax/server/list?servers=${encodeURIComponent(episode.ids)}`;
    var html = await serverLists.get(url, async () => {
      var {
        data
      } = await axios.get(url, {
        headers: ajaxHeaders(`${baseUrl}/`)
      });
      var list = typeof data?.result === "string" ? data.result : "";
      if (!list) {
        throw providerError(`[AniSuge] The site answered no server list for ${episodeId}`, {
          provider: config.name
        });
      }
      return list;
    });
    var $ = load(html);
    var groups = $(".server-type[data-type]");
    var wanted = subOrDub === SubOrDubEnum.DUB ? "dub" : "sub";
    var chosen = groups.filter(`[data-type="${wanted}"]`);
    var used = chosen.length ? chosen : groups.length ? groups : $(".server-type");
    var servers = [];
    used.each((_, group) => {
      var isDub = $(group).attr("data-type") === "dub";
      $(group).find(".server[data-link-id]").each((__, el) => {
        var linkId = $(el).attr("data-link-id");
        var label = text($(el).text());
        if (linkId && label) servers.push({
          linkId,
          label,
          isDub
        });
      });
    });
    if (!servers.length) {
      $(".server[data-link-id]").each((_, el) => {
        var linkId = $(el).attr("data-link-id");
        var label = text($(el).text());
        if (linkId && label) servers.push({
          linkId,
          label
        });
      });
    }
    return servers;
  };
  var toIntro = pair => {
    if (!Array.isArray(pair) || pair.length < 2) return void 0;
    var [start, end] = pair.map(Number);
    return Number.isFinite(start) && Number.isFinite(end) && end > start ? {
      start,
      end
    } : void 0;
  };
  var serverLink = linkId => {
    var url = `${baseUrl}/ajax/server?get=${encodeURIComponent(linkId)}`;
    return serverLinks.get(url, async () => {
      var {
        data
      } = await axios.get(url, {
        headers: ajaxHeaders(`${baseUrl}/`)
      });
      var result = data?.result;
      if (typeof result?.url !== "string" || !result.url) return void 0;
      return {
        url: result.url,
        intro: toIntro(result?.skip_data?.intro),
        outro: toIntro(result?.skip_data?.outro)
      };
    });
  };
  var fetchEpisodeServers = async function (episodeId) {
    var subOrDub = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : SubOrDubEnum.SUB;
    var listed = await listServers(episodeId, subOrDub);
    var resolved = await mapLimit(listed, 4, async _ref2 => {
      var {
        linkId,
        label,
        isDub
      } = _ref2;
      try {
        var link = await serverLink(linkId);
        return link ? {
          name: serverName("megaplay", label),
          url: link.url,
          label,
          isDub
        } : void 0;
      } catch {
        return void 0;
      }
    });
    var servers = resolved.filter(server => !!server);
    if (!servers.length) {
      throw providerError(`[AniSuge] The episode ${episodeId} listed no servers`, {
        kind: "not-found",
        provider: config.name
      });
    }
    return servers;
  };
  var usable = range => range && Number.isFinite(range.start) && Number.isFinite(range.end) && range.end > range.start ? range : void 0;
  var extractFrom = async (embedUrl, link) => {
    var source = await MegaPlay(ctx).extract(new PolyURL(embedUrl), `${baseUrl}/`);
    var intro = usable(source.intro) ?? link?.intro;
    var outro = usable(source.outro) ?? link?.outro;
    return {
      ...source,
      ...(intro ? {
        intro
      } : {}),
      ...(outro ? {
        outro
      } : {})
    };
  };
  var fetchEpisodeSources = async function (episodeId, server) {
    var subOrDub = arguments.length > 2 && arguments[2] !== undefined ? arguments[2] : SubOrDubEnum.SUB;
    if (/^https?:\/\//i.test(episodeId)) return extractFrom(episodeId);
    var wanted = server?.toLowerCase();
    for (var {
      linkId,
      label
    } of await listServers(episodeId, subOrDub)) {
      if (wanted && !serverName("megaplay", label).startsWith(wanted)) continue;
      var link = void 0;
      try {
        link = await serverLink(linkId);
      } catch {
        continue;
      }
      if (link) return extractFrom(link.url, link);
    }
    return extractFrom(pickServer(await fetchEpisodeServers(episodeId, subOrDub), server).url);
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