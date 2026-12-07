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

// src/providers/manga/mangadex.ts
var mangadex_exports = {};
__export(mangadex_exports, {
  MangaDex: () => MangaDex,
  createMangaDex: () => createMangaDex
});
module.exports = __toCommonJS(mangadex_exports);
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
var chapterTitle = (name, chapterNumber, fallback) => name?.replace(/\s+/g, " ").trim() || (chapterNumber !== void 0 ? `Chapter ${chapterNumber}` : fallback);

// src/providers/manga/mangadex.ts
var FEED_PAGE_SIZE = 500;
var MAX_RESULT_WINDOW = 1e4;
var ALL_CONTENT_RATINGS = ["safe", "suggestive", "erotica", "pornographic"];
var queryString = params => params.map(_ref3 => {
  var [key, value] = _ref3;
  return `${key}=${encodeURIComponent(String(value))}`;
}).join("&");
var toNumber2 = text => {
  if (typeof text !== "string" || text.trim() === "") return void 0;
  var value = Number(text.trim());
  return Number.isFinite(value) ? value : void 0;
};
var entries = map => Object.entries(map ?? {}).flatMap(_ref4 => {
  var [lang, text] = _ref4;
  return typeof text === "string" && text.trim() ? [[lang, text.trim()]] : [];
});
var pickTitles = (main, alts) => {
  var mainTitles = entries(main);
  var altTitleList = (alts ?? []).flatMap(alt => entries(alt));
  var chosen = mainTitles.find(_ref5 => {
    var [lang] = _ref5;
    return lang === "en";
  }) ?? altTitleList.find(_ref6 => {
    var [lang] = _ref6;
    return lang === "en";
  }) ?? mainTitles[0] ?? altTitleList[0];
  var title = chosen ? chosen[1] : "";
  var altTitles = [];
  for (var [, text] of [...mainTitles, ...altTitleList]) {
    if (text !== title && !altTitles.includes(text)) altTitles.push(text);
  }
  return {
    title,
    altTitles
  };
};
var markdownToText = markdown => markdown.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\[([^\]]+)\]\(([^()]|\([^)]*\))*\)/g, "$1").replace(/\[\/?(?:b|i|u|s|spoiler|url)(?:=[^\]]*)?\]/gi, "").replace(/<\/?[a-z][^>]*>/gi, "").replace(/^ {0,3}([-*_])(?: *\1){2,} *$/gm, "").replace(/^ {0,3}#{1,6} +/gm, "").replace(/^ {0,3}> ?/gm, "").replace(/^( *)[*+] +/gm, "$1- ").replace(/(\*\*|__)(?=\S)([^\n]*?\S)\1/g, "$2").replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?!\w)/g, "$1$2").replace(/(^|[^\w])_(?=\S)([^_\n]*?\S)_(?!\w)/g, "$1$2").replace(/~~([^\n]+?)~~/g, "$1").replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, "$1").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
var MangaDex = class extends import_models2.MangaParser {
  /** @param ctx provider context; requests go through its axios (default: `createProviderContext()`) */
  constructor() {
    var ctx = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : (0, import_create_provider_context.createProviderContext)();
    super();
    this.ctx = ctx;
  }
  ctx;
  name = "MangaDex";
  baseUrl = "https://mangadex.org";
  logo = "https://pbs.twimg.com/profile_images/1391016345714757632/xbt_jW78_400x400.jpg";
  classPath = "MANGA.MangaDex";
  capabilities = {
    malSyncSite: "Mangadex"
  };
  apiUrl = "https://api.mangadex.org";
  uploadsUrl = "https://uploads.mangadex.org";
  /**
   * @param mangaId manga id (a UUID, from a search result)
   * @param lang language of the chapters to list, as MangaDex codes it (default: `en`; e.g. `pt-br`, `es-la`)
   */
  fetchMangaInfo = (() => {
    var _this = this;
    return async function (mangaId) {
      var lang = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : "en";
      try {
        var [{
          data
        }, chapters] = await Promise.all([_this.ctx.axios.get(`${_this.apiUrl}/manga/${encodeURIComponent(mangaId)}?${queryString([["includes[]", "cover_art"], ["includes[]", "author"], ["includes[]", "artist"]])}`), _this.fetchChapters(mangaId, lang)]);
        var manga = data.data;
        var {
          attributes
        } = manga;
        var info = _this.toResult(manga, false);
        var authors = _this.relatedNames(manga, "author");
        if (authors.length > 0) info.authors = authors;
        var artists = _this.relatedNames(manga, "artist");
        if (artists.length > 0) info.artists = artists;
        var genres = _this.tagNames(manga, "genre");
        if (genres.length > 0) info.genres = genres;
        var themes = _this.tagNames(manga, "theme");
        if (themes.length > 0) info.themes = themes;
        var malId = attributes.links?.mal;
        if (malId) info.malId = toNumber2(malId) ?? malId;
        info.chapters = attributes.chapterNumbersResetOnNewVolume ? chapters : sortChaptersForReading(chapters);
        return info;
      } catch (err) {
        throw _this.error(err);
      }
    };
  })();
  /**
   * The chapter's pages, from the MangaDex@Home server MangaDex assigns to it.
   * @param chapterId chapter id (from `fetchMangaInfo`)
   * @param dataSaver smaller, compressed images (default: `false`)
   */
  fetchChapterPages = (() => {
    var _this2 = this;
    return async function (chapterId) {
      var dataSaver = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : false;
      var server;
      try {
        ({
          data: server
        } = await _this2.ctx.axios.get(`${_this2.apiUrl}/at-home/server/${encodeURIComponent(chapterId)}`));
      } catch (err) {
        throw _this2.error(err);
      }
      var files = (dataSaver ? server.chapter.dataSaver : server.chapter.data) ?? [];
      if (files.length === 0) {
        throw new Error(`${_this2.name}: chapter ${chapterId} has no pages on MangaDex (it may be hosted on another site)`);
      }
      var folder = dataSaver ? "data-saver" : "data";
      return files.map((file, index) => ({
        img: `${server.baseUrl}/${folder}/${server.chapter.hash}/${file}`,
        page: index + 1
      }));
    };
  })();
  /**
   * @param limit limit of results to return (default: 20) (max: 100) (min: 1)
   */
  search = (() => {
    var _this3 = this;
    return async function (query) {
      var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
      var limit = arguments.length > 2 && arguments[2] !== undefined ? arguments[2] : 20;
      return _this3.fetchList([["title", query], ["order[relevance]", "desc"]], page, limit);
    };
  })();
  fetchRandom = async () => {
    try {
      var {
        data
      } = await this.ctx.axios.get(`${this.apiUrl}/manga/random?${queryString([["includes[]", "cover_art"]])}`);
      return {
        currentPage: 1,
        hasNextPage: false,
        results: [this.toResult(data.data)]
      };
    } catch (err) {
      throw this.error(err);
    }
  };
  fetchRecentlyAdded = (() => {
    var _this4 = this;
    return async function () {
      var page = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : 1;
      var limit = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 20;
      return _this4.fetchList([["contentRating[]", "safe"], ["contentRating[]", "suggestive"], ["contentRating[]", "erotica"], ["order[createdAt]", "desc"], ["hasAvailableChapters", "true"]], page, limit);
    };
  })();
  fetchLatestUpdates = (() => {
    var _this5 = this;
    return async function () {
      var page = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : 1;
      var limit = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 20;
      return _this5.fetchList([["order[latestUploadedChapter]", "desc"]], page, limit);
    };
  })();
  fetchPopular = (() => {
    var _this6 = this;
    return async function () {
      var page = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : 1;
      var limit = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 20;
      return _this6.fetchList([["order[followedCount]", "desc"], ["contentRating[]", "safe"], ["contentRating[]", "suggestive"], ["hasAvailableChapters", "true"]], page, limit);
    };
  })();
  /** One page of `/manga` with the given filters, covers included. */
  fetchList = async (params, page, limit) => {
    if (page <= 0) throw new Error("Page number must be greater than 0");
    if (limit > 100) throw new Error("Limit must be less than or equal to 100");
    if (limit * (page - 1) >= MAX_RESULT_WINDOW) throw new Error("not enough results");
    var offset = limit * (page - 1);
    try {
      var {
        data
      } = await this.ctx.axios.get(`${this.apiUrl}/manga?${queryString([...params, ["includes[]", "cover_art"], ["limit", limit], ["offset", offset]])}`);
      if (data.result !== "ok") throw new Error(data.errors?.[0]?.detail ?? data.message);
      var total = data.total ?? 0;
      return {
        currentPage: page,
        hasNextPage: offset + limit < Math.min(total, MAX_RESULT_WINDOW),
        totalResults: total,
        results: data.data.map(manga => this.toResult(manga))
      };
    } catch (err) {
      throw this.error(err);
    }
  };
  /** Every readable chapter in `lang`, in the feed's order (volume, then chapter). */
  fetchChapters = async (mangaId, lang) => {
    var chapters = [];
    var offset = 0;
    var total = Infinity;
    while (offset < total && offset < MAX_RESULT_WINDOW) {
      var {
        data
      } = await this.ctx.axios.get(`${this.apiUrl}/manga/${encodeURIComponent(mangaId)}/feed?${queryString([["translatedLanguage[]", lang],
      // Chapters that only link to a publisher's site, or aren't readable yet, have no pages here.
      ["includeExternalUrl", 0], ["includeEmptyPages", 0], ["includeFuturePublishAt", 0], ["includeUnavailable", 0], ...ALL_CONTENT_RATINGS.map(rating => ["contentRating[]", rating]), ["includes[]", "scanlation_group"], ["order[volume]", "asc"], ["order[chapter]", "asc"], ["limit", Math.min(FEED_PAGE_SIZE, MAX_RESULT_WINDOW - offset)], ["offset", offset]])}`);
      var page = data.data ?? [];
      for (var chapter of page) chapters.push(this.toChapter(chapter));
      total = data.total ?? 0;
      if (page.length === 0) break;
      offset += page.length;
    }
    return chapters;
  };
  /** A title from `/manga`; `thumbnail` picks the 512 px cover instead of the full-size one. */
  toResult = (() => {
    var _this7 = this;
    return function (manga) {
      var thumbnail = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : true;
      var {
        attributes
      } = manga;
      var {
        title,
        altTitles
      } = pickTitles(attributes.title, attributes.altTitles);
      var result = {
        id: manga.id,
        title
      };
      if (altTitles.length > 0) result.altTitles = altTitles;
      var cover = manga.relationships?.find(rel => rel.type === "cover_art")?.attributes?.fileName;
      if (cover) result.image = `${_this7.uploadsUrl}/covers/${manga.id}/${cover}${thumbnail ? ".512.jpg" : ""}`;
      var descriptions = entries(attributes.description);
      var description = (descriptions.find(_ref7 => {
        var [lang] = _ref7;
        return lang === "en";
      }) ?? descriptions[0])?.[1];
      var text = description ? markdownToText(description) : "";
      if (text) result.description = text;
      var status = toMediaStatus(attributes.status);
      if (status) result.status = status;
      if (typeof attributes.year === "number") result.releaseDate = attributes.year;
      result.url = `${_this7.baseUrl}/title/${manga.id}`;
      if (attributes.contentRating) result.contentRating = attributes.contentRating;
      var lastVolume = toNumber2(attributes.lastVolume);
      if (lastVolume !== void 0) result.lastVolume = lastVolume;
      var lastChapter = toNumber2(attributes.lastChapter);
      if (lastChapter !== void 0) result.lastChapter = lastChapter;
      return result;
    };
  })();
  toChapter = chapter => {
    var {
      attributes
    } = chapter;
    var chapterNumber = parseChapterNumber(attributes.chapter);
    var volumeNumber = toNumber2(attributes.volume);
    var label = attributes.chapter?.trim();
    var result = {
      id: chapter.id,
      title: chapterTitle(attributes.title, chapterNumber, label || "Oneshot")
    };
    if (chapterNumber !== void 0) result.chapterNumber = chapterNumber;
    if (volumeNumber !== void 0) result.volumeNumber = volumeNumber;
    if (typeof attributes.pages === "number" && attributes.pages > 0) result.pages = attributes.pages;
    var releaseDate = attributes.publishAt ?? attributes.readableAt;
    if (releaseDate) result.releaseDate = releaseDate;
    var groups = (chapter.relationships ?? []).filter(rel => rel.type === "scanlation_group").map(rel => rel.attributes?.name?.trim()).filter(name => Boolean(name));
    if (groups.length > 0) result.scanlator = groups.join(" & ");
    if (attributes.translatedLanguage) result.language = attributes.translatedLanguage;
    result.url = `${this.baseUrl}/chapter/${chapter.id}`;
    return result;
  };
  /** Names of the title's authors or artists (included with the request), without repeats. */
  relatedNames = (manga, type) => {
    var names = [];
    for (var rel of manga.relationships ?? []) {
      var name = rel.type === type ? rel.attributes?.name?.trim() : void 0;
      if (name && !names.includes(name)) names.push(name);
    }
    return names;
  };
  tagNames = (manga, group) => (manga.attributes.tags ?? []).filter(tag => tag.attributes.group === group).flatMap(tag => {
    var names = entries(tag.attributes.name);
    var name = (names.find(_ref8 => {
      var [lang] = _ref8;
      return lang === "en";
    }) ?? names[0])?.[1];
    return name ? [name] : [];
  });
  /**
   * A failed request as an error naming MangaDex, with the API's own message when it sent one
   * (`Manga ... not found.`), the HTTP `status` when there was one, and the original error as `cause`.
   */
  error = err => {
    var response = err?.response;
    var message = response?.data?.errors?.[0]?.detail ?? (err instanceof Error ? err.message : String(err));
    return Object.assign(new Error(`${this.name}: ${message}`), {
      status: response?.status,
      cause: err
    });
  };
};
function createMangaDex(ctx) {
  return new MangaDex(ctx);
}