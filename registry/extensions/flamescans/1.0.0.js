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

// src/providers/manga/flamescans.ts
var flamescans_exports = {};
__export(flamescans_exports, {
  FlameScans: () => FlameScans,
  createFlameScans: () => createFlameScans
});
module.exports = __toCommonJS(flamescans_exports);
var import_models2 = require("react-native-consumet/models");
var import_create_provider_context = require("react-native-consumet/utils");

// src/utils/manga.ts
var CHAPTER_NUMBER = /(?:\b(?:chapter|chap|ch|episode|ep)\.?|#)\s*(\d+(?:[.,]\d+)?)/i;
var BARE_NUMBER = /^\s*(\d+(?:[.,]\d+)?)\s*$/;
var toNumber = digits => {
  if (digits === void 0) return void 0;
  var value = Number(digits.replace(",", "."));
  return Number.isFinite(value) ? value : void 0;
};
function parseChapterNumber(text) {
  if (!text) return void 0;
  var normalized = String(text).replace(/[-_]+/g, " ");
  return toNumber(CHAPTER_NUMBER.exec(normalized)?.[1] ?? BARE_NUMBER.exec(normalized)?.[1]);
}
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
  })).sort((a, b) => (byVolume ? a.chapter.volumeNumber - b.chapter.volumeNumber : 0) || a.chapter.chapterNumber - b.chapter.chapterNumber || time(a.chapter) - time(b.chapter) || a.index - b.index).map(_ref => {
    var {
      chapter
    } = _ref;
    return chapter;
  });
}

// src/utils/utils.ts
var NOT_LETTERS_OR_DIGITS = /[^0-9A-Za-zÀ-῿⁰-￿]+/g;
var searchTerm = title => title.replace(NOT_LETTERS_OR_DIGITS, " ");
var normalizeTitle = title => searchTerm(title.toLowerCase().replace(/['`‘’]/g, "")).trim();

// src/providers/common/media-status.ts
var import_models = require("react-native-consumet/models");
var STATUS_WORDS = [[import_models.MediaStatus.NOT_YET_AIRED, /not[\s_-]*yet|coming[\s_-]*soon|upcoming/], [import_models.MediaStatus.COMPLETED, /finish|complete/], [import_models.MediaStatus.HIATUS, /hiatus/], [import_models.MediaStatus.CANCELLED, /cancel|discontinu|dropped|axed/], [import_models.MediaStatus.ONGOING, /airing|releasing|ongoing|on[\s_-]*going|publishing/]];
function toMediaStatus(text) {
  var normalized = text?.trim().toLowerCase();
  if (!normalized) return void 0;
  return STATUS_WORDS.find(_ref2 => {
    var [, words] = _ref2;
    return words.test(normalized);
  })?.[0] ?? import_models.MediaStatus.UNKNOWN;
}

// src/providers/manga/shared.ts
var import_cheerio = require("cheerio");
var plainText = html => {
  if (!html) return void 0;
  var text = (0, import_cheerio.load)(html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p\s*>/gi, "\n\n"), null, false).root().text().split("\n").map(line => line.replace(/\s+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return text || void 0;
};
var finishChapters = newestFirst => {
  var seen = /* @__PURE__ */new Set();
  var unique = newestFirst.filter(chapter => {
    if (seen.has(chapter.id)) return false;
    seen.add(chapter.id);
    return true;
  });
  return sortChaptersForReading(unique.reverse());
};

// src/providers/manga/flamescans.ts
var IMAGE_CDN = "https://cdn.flamecomics.xyz/uploads/images/series";
var strings = values => Array.isArray(values) ? [...new Set(values.filter(v => typeof v === "string").map(v => v.trim()))].filter(Boolean) : [];
var parseJson = data => {
  if (typeof data !== "string") return data;
  try {
    return JSON.parse(data);
  } catch {
    return void 0;
  }
};
var isoDate = unixSeconds => typeof unixSeconds === "number" && unixSeconds > 0 ? new Date(unixSeconds * 1e3).toISOString() : void 0;
var FlameScans = class extends import_models2.MangaParser {
  /** @param ctx provider context; requests go through its axios (default: `createProviderContext()`) */
  constructor() {
    var ctx = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : (0, import_create_provider_context.createProviderContext)();
    super();
    this.ctx = ctx;
  }
  ctx;
  name = "Flame Comics";
  baseUrl = "https://flamecomics.xyz";
  logo = "https://flamecomics.xyz/og-default.png";
  classPath = "MANGA.FlameScans";
  buildIdRequest;
  /**
   * The site has no search endpoint: its browse page lists every series, and this keeps the ones
   * whose title has every word of the query (compared as normalizeTitle, so `returners magic` finds
   * "A Returner's Magic"). All matches come on page 1.
   */
  search = (() => {
    var _this = this;
    return async function (query) {
      var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
      var {
        series = []
      } = await _this.nextData("browse");
      var words = normalizeTitle(query).split(" ").filter(Boolean);
      var results = page > 1 ? [] : series.filter(entry => typeof entry.series_id === "number" && entry.title?.trim()).filter(entry => words.every(word => normalizeTitle(entry.title).includes(word))).map(entry => _this.toResult(entry));
      return {
        currentPage: page,
        hasNextPage: false,
        results
      };
    };
  })();
  /** @param mangaId series id from `search` (`"101"`) */
  fetchMangaInfo = async mangaId => {
    var id = String(mangaId).trim();
    if (!/^\d+$/.test(id)) throw new Error(`FlameComics: invalid series id '${mangaId}' (expected a number like '101')`);
    var {
      series,
      chapters = []
    } = await this.nextData(`series/${id}`);
    if (!series?.title) throw new Error(`FlameComics: series ${id} not found`);
    var info = this.toResult({
      ...series,
      series_id: series.series_id ?? Number(id)
    });
    var title = info.title;
    var altTitles = strings(series.altTitles).filter(alt => alt.toLowerCase() !== title.toLowerCase());
    if (altTitles.length) info.altTitles = altTitles;
    for (var [field, values] of [["genres", series.tags], ["authors", series.author], ["artists", series.artist]]) {
      var list = strings(values);
      if (list.length) info[field] = list;
    }
    info.chapters = finishChapters(chapters.map(chapter => this.toChapter(chapter, id)));
    return info;
  };
  /** @param chapterId chapter id from `fetchMangaInfo` (`"101/327c2f17ef9cacd3"`: series id / chapter token) */
  fetchChapterPages = async chapterId => {
    var match = /^(\d+)\/([A-Za-z0-9]+)$/.exec(String(chapterId).trim());
    if (!match) throw new Error(`FlameComics: invalid chapter id '${chapterId}' (expected '<seriesId>/<token>')`);
    var seriesId = match[1];
    var token = match[2];
    var {
      chapter
    } = await this.nextData(`series/${seriesId}/${token}`);
    if (!chapter) throw new Error(`FlameComics: chapter ${chapterId} not found`);
    var version = chapter.edit_time ? `?${chapter.edit_time}` : "";
    return Object.entries(chapter.images ?? {}).sort((_ref3, _ref4) => {
      var [a] = _ref3;
      var [b] = _ref4;
      return Number(a) - Number(b);
    }).map(_ref5 => {
      var [, image] = _ref5;
      return image?.name;
    }).filter(name => typeof name === "string" && name.length > 0).map((name, i) => ({
      img: `${IMAGE_CDN}/${seriesId}/${token}/${encodeURIComponent(name)}${version}`,
      page: i + 1
    }));
  };
  toResult(series) {
    var id = String(series.series_id);
    var result = {
      id,
      title: series.title.trim(),
      url: `${this.baseUrl}/series/${id}`
    };
    if (series.cover) {
      var version = series.last_edit ? `?${series.last_edit}` : "";
      result.image = `${IMAGE_CDN}/${id}/${encodeURIComponent(series.cover)}${version}`;
    }
    var description = plainText(series.description);
    if (description) result.description = description;
    var status = toMediaStatus(series.status);
    if (status) result.status = status;
    if (typeof series.year === "number" && series.year > 0) result.releaseDate = series.year;
    return result;
  }
  toChapter(chapter, seriesId) {
    var id = `${chapter.series_id ?? seriesId}/${chapter.token}`;
    var chapterNumber = parseChapterNumber(chapter.chapter);
    var label = `Chapter ${chapterNumber ?? chapter.chapter ?? ""}`.trim();
    var name = chapter.title?.trim();
    var result = {
      id,
      title: name ? `${label} - ${name}` : label
    };
    if (chapterNumber !== void 0) result.chapterNumber = chapterNumber;
    var releaseDate = isoDate(chapter.release_date);
    if (releaseDate) result.releaseDate = releaseDate;
    result.url = `${this.baseUrl}/series/${id}`;
    return result;
  }
  /** `pageProps` of a site page (`browse`, `series/101`), from its Next.js data route. */
  async nextData(path) {
    var retried = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : false;
    var buildIdRequest = this.buildId();
    var buildId = await buildIdRequest;
    var {
      status,
      data
    } = await this.ctx.axios.get(`${this.baseUrl}/_next/data/${buildId}/${path}.json`, {
      validateStatus: code => code >= 200 && code < 300 || code === 404
    });
    var json = parseJson(data);
    if (status === 404) {
      if (json?.notFound || retried) throw new Error(`FlameComics: /${path} not found`);
      if (this.buildIdRequest === buildIdRequest) this.buildIdRequest = void 0;
      return this.nextData(path, true);
    }
    if (!json?.pageProps) throw new Error(`FlameComics: no page data for /${path}`);
    return json.pageProps;
  }
  /** The site's current Next.js build id, from the home page (looked up once, then reused). */
  buildId() {
    if (!this.buildIdRequest) {
      this.buildIdRequest = this.ctx.axios.get(`${this.baseUrl}/`).then(_ref6 => {
        var {
          data
        } = _ref6;
        var buildId = /"buildId"\s*:\s*"([^"]+)"/.exec(String(data))?.[1];
        if (!buildId) throw new Error("FlameComics: no Next.js build id on the home page");
        return buildId;
      }).catch(err => {
        this.buildIdRequest = void 0;
        throw err;
      });
    }
    return this.buildIdRequest;
  }
};
function createFlameScans(ctx) {
  return new FlameScans(ctx);
}