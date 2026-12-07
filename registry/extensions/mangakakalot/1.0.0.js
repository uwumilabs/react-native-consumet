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

// src/providers/manga/mangakakalot.ts
var mangakakalot_exports = {};
__export(mangakakalot_exports, {
  MangaKakalot: () => MangaKakalot,
  createMangaKakalot: () => createMangaKakalot
});
module.exports = __toCommonJS(mangakakalot_exports);
var import_cheerio2 = require("cheerio");
var import_models2 = require("react-native-consumet/models");
var import_create_provider_context = require("react-native-consumet/utils");

// src/utils/manga.ts
var CHAPTER_NUMBER = /(?:\b(?:chapter|chap|ch|episode|ep)\.?|#)\s*(\d+(?:[.,]\d+)?)/i;
var VOLUME_NUMBER = /\b(?:volume|vol|v)\.?\s*(\d+(?:[.,]\d+)?)/i;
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
function parseVolumeNumber(text) {
  if (!text) return void 0;
  return toNumber(VOLUME_NUMBER.exec(String(text).replace(/[-_]+/g, " "))?.[1]);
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
var absoluteUrl = (url, baseUrl) => {
  var value = url?.trim();
  if (!value) return void 0;
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("//")) return `https:${value}`;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return void 0;
  return `${baseUrl}/${value.replace(/^\/+/, "")}`;
};
var refererHeaders = baseUrl => ({
  Referer: `${baseUrl}/`
});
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

// src/providers/manga/mangakakalot.ts
var CHAPTERS_PER_REQUEST = 500;
var MAX_CHAPTER_REQUESTS = 40;
var SEARCH_PAGE_SIZE = 20;
var searchWord = query => query.toLowerCase().replace(/[\s!-/:-@[-`{-~]+/g, "_").replace(/^_+|_+$/g, "");
var MangaKakalot = class extends import_models2.MangaParser {
  /** @param ctx provider context; requests go through its axios (default: `createProviderContext()`) */
  constructor() {
    var ctx = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : (0, import_create_provider_context.createProviderContext)();
    super();
    this.ctx = ctx;
  }
  ctx;
  name = "MangaKakalot";
  // mangakakalot.com is gone; mangakakalot.gg redirects here, and manganato.gg is the same site
  // (same titles, ids and image hosts) under another name.
  // Covers and pages are on 2xstorage.com, which answers 403 unless the Referer is the site's origin
  // (exactly `https://www.kakamanga.com/`, as refererHeaders sends it; a page URL is refused too).
  baseUrl = "https://www.kakamanga.com";
  logo = "https://www.kakamanga.com/images/svg/logo-kkl.svg";
  classPath = "MANGA.MangaKakalot";
  // MALSync calls the site MangaNato.
  capabilities = {
    malSyncSite: "MangaNato"
  };
  /** The title's slug (its id) in `https://www.kakamanga.com/manga/<slug>`. */
  slugFromUrl = url => /\/manga\/([^/?#]+)/.exec(url ?? "")?.[1];
  search = (() => {
    var _this = this;
    return async function (query) {
      var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
      var {
        data
      } = await _this.ctx.axios.get(`${_this.baseUrl}/home/search/json?searchword=${encodeURIComponent(searchWord(query))}&page=${page}`);
      var json = typeof data === "string" && /^\s*\[/.test(data) ? JSON.parse(data) : data;
      if (Array.isArray(json)) return _this.searchFromJson(json, page);
      var $ = (0, import_cheerio2.load)(data);
      var results = [];
      $(".panel_story_list .story_item").each((_, el) => {
        var link = $(el).find(".story_name a").first();
        var result = _this.searchResult(link.attr("href"), link.text(), $(el).find("img").first().attr("src"));
        if (result) results.push(result);
      });
      var next = $(".panel_page_number .group_page a").filter((_, el) => $(el).text().trim().toLowerCase() === "next").first();
      return {
        currentPage: page,
        hasNextPage: next.attr("href") !== void 0 && !next.hasClass("page_disabled"),
        results
      };
    };
  })();
  /** The JSON form of a search page: `[{ name, url, thumb, slug, ... }]`, with no pagination. */
  searchFromJson = (items, page) => {
    var results = items.map(item => this.searchResult(typeof item?.url === "string" ? item.url : `/manga/${item?.slug}`, (0, import_cheerio2.load)(String(item?.name ?? ""), null, false).root().text(), item?.thumb)).filter(result => result !== void 0);
    return {
      currentPage: page,
      hasNextPage: items.length >= SEARCH_PAGE_SIZE,
      results
    };
  };
  searchResult = (href, name, cover) => {
    var url = absoluteUrl(typeof href === "string" ? href : void 0, this.baseUrl);
    var id = this.slugFromUrl(url);
    var title = name.replace(/\s+/g, " ").trim();
    if (!url || !id || !title) return void 0;
    var result = {
      id,
      title,
      url
    };
    var image = absoluteUrl(typeof cover === "string" ? cover : void 0, this.baseUrl);
    if (image) Object.assign(result, {
      image,
      headerForImage: refererHeaders(this.baseUrl)
    });
    return result;
  };
  /** @param mangaId the title's slug, e.g. `tomodachi-game` (from search results) */
  fetchMangaInfo = async mangaId => {
    var [{
      data
    }, chapters] = await Promise.all([this.ctx.axios.get(`${this.baseUrl}/manga/${mangaId}`), this.fetchChapters(mangaId)]);
    var $ = (0, import_cheerio2.load)(data);
    var title = $(".manga-info-text h1").first().text().trim();
    var info = {
      id: mangaId,
      title,
      url: `${this.baseUrl}/manga/${mangaId}`
    };
    var altTitles = $(".manga-info-text h2.story-alternative").first().text().replace(/^\s*Alternative\s*:/i, "").split(";").map(alt => alt.replace(/\s+/g, " ").trim()).filter((alt, i, all) => alt && alt !== title && all.indexOf(alt) === i);
    if (altTitles.length) info.altTitles = altTitles;
    var image = absoluteUrl($(".manga-info-pic img").first().attr("src"), this.baseUrl);
    if (image) Object.assign(info, {
      image,
      headerForImage: refererHeaders(this.baseUrl)
    });
    var description = this.description($);
    if (description) info.description = description;
    var fields = {};
    $(".manga-info-text > li:not(:has(h1))").each((_, el) => {
      var match = /^([^:]+?)\s*:\s*(.*)$/.exec($(el).text().replace(/\s+/g, " ").trim());
      if (match) fields[match[1].toLowerCase()] = match[2].trim();
    });
    var authors = (fields["author(s)"] ?? "").split(",").map(author => author.trim()).filter(author => author && author.toLowerCase() !== "unknown");
    if (authors.length) info.authors = authors;
    var status = toMediaStatus(fields.status);
    if (status) info.status = status;
    var genres = $(".manga-info-text li.genres a").map((_, el) => $(el).text().trim()).get().filter(Boolean);
    if (genres.length) info.genres = genres;
    var views = parseInt((fields.view ?? "").replace(/,/g, ""), 10);
    if (Number.isFinite(views)) info.views = views;
    info.chapters = chapters;
    return info;
  };
  /** @param chapterId `<title slug>/<chapter slug>`, e.g. `tomodachi-game/chapter-127-5` */
  fetchChapterPages = async chapterId => {
    var {
      data
    } = await this.ctx.axios.get(`${this.baseUrl}/manga/${chapterId}`);
    var $ = (0, import_cheerio2.load)(data);
    return $(".container-chapter-reader img").map((_, el) => absoluteUrl($(el).attr("src") ?? $(el).attr("data-src"), this.baseUrl)).get().filter(img => Boolean(img)).map((img, i) => ({
      img,
      page: i + 1,
      headerForImage: refererHeaders(this.baseUrl)
    }));
  };
  /**
   * The synopsis under the `<title> summary:` heading, as plain text. Some titles store it as
   * escaped HTML (`&amp;quot;`, `&lt;br&gt;`), so its text is read as HTML once more, its
   * whitespace collapsed first as a browser would.
   */
  description = $ => {
    var box = $("#contentBox").first().clone();
    box.find("h2").remove();
    box.find("br").replaceWith("&lt;br&gt;");
    return plainText(box.text().replace(/\s+/g, " "));
  };
  /** Every chapter of a title from the chapter-list API, in reading order. */
  fetchChapters = async mangaId => {
    var rows = [];
    for (var request = 0; request < MAX_CHAPTER_REQUESTS; request++) {
      var {
        data
      } = await this.ctx.axios.get(`${this.baseUrl}/api/manga/${mangaId}/chapters?limit=${CHAPTERS_PER_REQUEST}&offset=${rows.length}`);
      var body = typeof data === "string" ? JSON.parse(data) : data;
      var page = body?.data?.chapters;
      if (!body?.success || !Array.isArray(page)) {
        throw new Error(`MangaKakalot: no chapter list for '${mangaId}' (${body?.message ?? "unexpected response"})`);
      }
      rows.push(...page);
      if (!body.data.pagination?.has_more || page.length === 0) break;
    }
    return finishChapters(rows.flatMap(row => this.toChapter(mangaId, row) ?? []));
  };
  toChapter = (mangaId, row) => {
    var slug = row.chapter_slug?.trim();
    if (!slug) return void 0;
    var label = row.chapter_name?.replace(/\s+/g, " ").trim() ?? "";
    var apiNumber = row.chapter_num === null || row.chapter_num === "" ? NaN : Number(row.chapter_num);
    var chapterNumber = parseChapterNumber(label) ?? (Number.isFinite(apiNumber) ? apiNumber : void 0);
    var chapter = {
      id: `${mangaId}/${slug}`,
      title: chapterTitle(label, chapterNumber, slug)
    };
    if (chapterNumber !== void 0) chapter.chapterNumber = chapterNumber;
    var volumeNumber = parseVolumeNumber(label);
    if (volumeNumber !== void 0) chapter.volumeNumber = volumeNumber;
    var releaseDate = toIsoDate(row.updated_at);
    if (releaseDate) chapter.releaseDate = releaseDate;
    if (typeof row.view === "number") chapter.views = row.view;
    chapter.url = `${this.baseUrl}/manga/${mangaId}/${slug}`;
    return chapter;
  };
};
function createMangaKakalot(ctx) {
  return new MangaKakalot(ctx);
}