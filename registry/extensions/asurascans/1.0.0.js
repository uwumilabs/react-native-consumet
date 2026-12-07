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

// src/providers/manga/asurascans.ts
var asurascans_exports = {};
__export(asurascans_exports, {
  AsuraScans: () => AsuraScans,
  createAsuraScans: () => createAsuraScans
});
module.exports = __toCommonJS(asurascans_exports);
var import_models2 = require("react-native-consumet/models");
var import_create_provider_context = require("react-native-consumet/utils");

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

// src/providers/manga/shared.ts
var import_cheerio = require("cheerio");

// src/utils/manga.ts
function sortChaptersForReading(chapters) {
  if (!chapters.every(chapter => typeof chapter.chapterNumber === "number")) return [...chapters];
  var byVolume = chapters.every(chapter => typeof chapter.volumeNumber === "number");
  var time = chapter => {
    var value = chapter.releaseDate ? Date.parse(chapter.releaseDate) : NaN;
    return Number.isNaN(value) ? Number.MAX_SAFE_INTEGER : value;
  };
  return chapters.map((chapter, index) => ({
    chapter,
    index
  })).sort((a, b) => (byVolume ? a.chapter.volumeNumber - b.chapter.volumeNumber : 0) || a.chapter.chapterNumber - b.chapter.chapterNumber || time(a.chapter) - time(b.chapter) || a.index - b.index).map(_ref2 => {
    var {
      chapter
    } = _ref2;
    return chapter;
  });
}

// src/providers/manga/shared.ts
var absoluteUrl = (url, baseUrl) => {
  var value = url?.trim();
  if (!value) return void 0;
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("//")) return `https:${value}`;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return void 0;
  return `${baseUrl}/${value.replace(/^\/+/, "")}`;
};
var plainText = html => {
  if (!html) return void 0;
  var text = (0, import_cheerio.load)(html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p\s*>/gi, "\n\n"), null, false).root().text().split("\n").map(line => line.replace(/\s+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return text || void 0;
};
var toIsoDate = value => {
  var text = value?.trim();
  if (!text) return void 0;
  var time = Date.parse(text.replace(/(\.\d{3})\d+/, "$1"));
  return Number.isNaN(time) ? text : new Date(time).toISOString();
};
var chapterTitle = (name, chapterNumber, fallback) => name?.replace(/\s+/g, " ").trim() || (chapterNumber !== void 0 ? `Chapter ${chapterNumber}` : fallback);
var finishChapters = newestFirst => {
  var seen = /* @__PURE__ */new Set();
  var unique = newestFirst.filter(chapter => {
    if (seen.has(chapter.id)) return false;
    seen.add(chapter.id);
    return true;
  });
  return sortChaptersForReading(unique.reverse());
};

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

// src/providers/manga/asurascans.ts
var API_URL = "https://api.asurascans.com/api";
var PAGE_SIZE = 20;
var AsuraScans = class extends import_models2.MangaParser {
  /** @param ctx provider context; requests go through its axios (default: `createProviderContext()`) */
  constructor() {
    var ctx = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : (0, import_create_provider_context.createProviderContext)();
    super();
    this.ctx = ctx;
  }
  ctx;
  name = "AsuraScans";
  baseUrl = "https://asurascans.com";
  logo = "https://asurascans.com/images/logo.webp";
  classPath = "MANGA.AsuraScans";
  /** @param page page number (default: 1), 20 results per page */
  search = (() => {
    var _this = this;
    return async function (query) {
      var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
      var currentPage = Math.max(1, Math.floor(page) || 1);
      var offset = (currentPage - 1) * PAGE_SIZE;
      var {
        data,
        meta
      } = await _this.api(`/series?search=${encodeURIComponent(query)}&limit=${PAGE_SIZE}&offset=${offset}`);
      var results = (data ?? []).map(series => _this.toResult(series));
      return {
        currentPage,
        hasNextPage: meta?.has_more ?? (typeof meta?.total === "number" && offset + results.length < meta.total),
        results
      };
    };
  })();
  /** @param mangaId series slug from `search` (`series/<slug>-<hash>` ids from asuracomic.net work too) */
  fetchMangaInfo = async mangaId => {
    var slug = encodeURIComponent(mangaId.replace(/^\/?(?:series|comics)\//, "").replace(/\/+$/, ""));
    var [detail, list] = await Promise.all([this.api(`/series/${slug}`), this.api(`/series/${slug}/chapters`)]);
    var series = detail?.series;
    if (!series?.slug) throw providerError(`AsuraScans: the API sent no series for "${mangaId}"`, {
      kind: "not-found",
      provider: "AsuraScans"
    });
    var seriesUrl = absoluteUrl(series.public_url, this.baseUrl);
    var genres = (series.genres ?? []).map(genre => genre.name?.trim()).filter(Boolean);
    var authors = names(series.author);
    var artists = names(series.artist);
    var chapters = (list?.data ?? []).filter(chapter => Number.isFinite(chapter.number) && !isLocked(chapter)).map(chapter => {
      var result = {
        id: `${series.slug}/chapter/${chapter.number}`,
        title: chapterTitle(chapter.title, chapter.number, ""),
        chapterNumber: chapter.number
      };
      var releaseDate = isoDate(chapter.published_at);
      if (releaseDate) result.releaseDate = releaseDate;
      if (seriesUrl) result.url = `${seriesUrl}/chapter/${chapter.number}`;
      return result;
    });
    var info = this.toResult(series);
    if (genres.length > 0) info.genres = genres;
    if (authors) info.authors = authors;
    if (artists) info.artists = artists;
    var recommendations = (detail.recommended_series ?? []).map(item => this.toResult(item));
    if (recommendations.length > 0) info.recommendations = recommendations;
    info.chapters = finishChapters(chapters);
    return info;
  };
  /** @param chapterId chapter id from `fetchMangaInfo` (`<slug>/chapter/<number>`) */
  fetchChapterPages = async chapterId => {
    var match = /^\/?(?:(?:series|comics)\/)?([^/]+)\/chapters?\/([^/?#]+)\/?$/.exec(chapterId);
    if (!match) throw providerError(`AsuraScans: invalid chapter id "${chapterId}"`, {
      kind: "not-found",
      provider: "AsuraScans"
    });
    var [, slug, number] = match;
    var read = await this.api(`/series/${encodeURIComponent(slug)}/chapters/${encodeURIComponent(number)}`);
    var data = read?.data;
    if (!data) throw providerError(`AsuraScans: the API sent no chapter for "${chapterId}"`, {
      kind: "not-found",
      provider: "AsuraScans"
    });
    if (data.access_gate) throw providerError(`AsuraScans: chapter needs ${data.access_gate} on the site`, {
      kind: "blocked",
      provider: "AsuraScans"
    });
    if (data.is_locked) {
      var until = data.unlock_time ? ` until ${data.unlock_time}` : "";
      throw providerError(`AsuraScans: chapter is in early access${until}`, {
        kind: "blocked",
        provider: "AsuraScans"
      });
    }
    var pages = (data.chapter?.pages ?? []).filter(page => page?.url);
    if (pages.length === 0) throw providerError("AsuraScans: chapter has no pages", {
      kind: "not-found",
      provider: "AsuraScans"
    });
    return pages.map((page, index) => ({
      page: index + 1,
      img: absoluteUrl(page.url, this.baseUrl)
    }));
  };
  /** GET a path of the JSON API; failures carry the API's own error message. */
  async api(path) {
    try {
      var {
        data
      } = await this.ctx.axios.get(`${API_URL}${path}`, {
        headers: {
          Accept: "application/json"
        }
      });
      return data;
    } catch (err) {
      var response = err.response;
      var reason = typeof response?.data?.error === "string" ? response.data.error : err.message;
      throw providerError(`AsuraScans: ${reason}${response?.status ? ` (${response.status})` : ""}`, {
        provider: "AsuraScans",
        cause: err
      });
    }
  }
  /** The fields search, info and recommendations share. */
  toResult(series) {
    var result = {
      id: series.slug,
      title: series.title.trim()
    };
    var altTitles = (series.alt_titles ?? []).map(title => title?.trim()).filter(Boolean);
    if (altTitles.length > 0) result.altTitles = altTitles;
    var image = absoluteUrl(series.cover ?? series.cover_url, this.baseUrl);
    if (image) result.image = image;
    var url = absoluteUrl(series.public_url, this.baseUrl);
    if (url) result.url = url;
    var description = plainText(series.description);
    if (description) result.description = description;
    var status = toMediaStatus(series.status);
    if (status) result.status = status;
    if (series.type) result.type = series.type;
    if (series.rating) result.rating = Math.round(series.rating * 100) / 100;
    var latestChapter = series.latest_chapters?.[0]?.number;
    if (typeof latestChapter === "number") result.latestChapter = latestChapter;
    return result;
  }
};
var isLocked = chapter => chapter.early_access_until ? Date.parse(chapter.early_access_until) > Date.now() : chapter.is_premium === true;
var names = value => {
  var list = (value ?? "").split(/[/,]/).map(name => name.trim()).filter(Boolean);
  return list.length > 0 ? list : void 0;
};
var isoDate = value => value?.startsWith("0001-") ? void 0 : toIsoDate(value);
function createAsuraScans(ctx) {
  return new AsuraScans(ctx);
}