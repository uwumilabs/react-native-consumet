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

// src/providers/manga/mangapill.ts
var mangapill_exports = {};
__export(mangapill_exports, {
  MangaPill: () => MangaPill,
  createMangaPill: () => createMangaPill
});
module.exports = __toCommonJS(mangapill_exports);
var import_cheerio2 = require("cheerio");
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

// src/providers/manga/mangapill.ts
var toYear = text => /^\d{4}$/.test(text) ? Number(text) : void 0;
var defined = fields => Object.fromEntries(Object.entries(fields).filter(_ref3 => {
  var [, value] = _ref3;
  return value !== void 0;
}));
var MangaPill = class extends import_models2.MangaParser {
  /** @param ctx provider context; requests go through its axios (default: `createProviderContext()`) */
  constructor() {
    var ctx = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : (0, import_create_provider_context.createProviderContext)();
    super();
    this.ctx = ctx;
  }
  ctx;
  name = "MangaPill";
  // The image CDN answers 403 to requests without a MangaPill Referer (refererHeaders), covers and
  // pages alike. Image URLs are absolute today; site-relative ones are resolved anyway.
  baseUrl = "https://mangapill.com";
  logo = "https://mangapill.com/static/favicon/apple-touch-icon.png";
  classPath = "MANGA.MangaPill";
  /** @param page page number (default: `1`); the site lists 50 titles a page */
  search = (() => {
    var _this = this;
    return async function (query) {
      var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
      var pageQuery = page > 1 ? `&page=${page}` : "";
      var {
        data
      } = await _this.ctx.axios.get(`${_this.baseUrl}/search?q=${encodeURIComponent(query)}${pageQuery}`);
      var $ = (0, import_cheerio2.load)(data);
      var results = $("div.container div.my-3.justify-end > div").map((_, el) => {
        var card = $(el);
        var link = card.find('div.flex-col > a[href^="/manga/"]').first();
        var id = _this.mangaId(link.attr("href") ?? card.find('a[href^="/manga/"]').attr("href"));
        var title = link.children("div").first().text().trim();
        if (!id || !title) return void 0;
        var altTitle = link.children("div").eq(1).text().trim();
        var badges = card.find("div.flex-col > div.flex-wrap").first().children("div").map((__, badge) => $(badge).text().trim()).get();
        var status = badges.map(badge => toMediaStatus(badge)).find(badge => badge && badge !== import_models2.MediaStatus.UNKNOWN);
        var image = absoluteUrl(card.find("a img").attr("data-src") ?? card.find("a img").attr("src"), _this.baseUrl);
        return defined({
          id,
          title,
          altTitles: altTitle && altTitle !== title ? [altTitle] : void 0,
          image,
          headerForImage: image ? refererHeaders(_this.baseUrl) : void 0,
          url: `${_this.baseUrl}/manga/${id}`,
          status,
          releaseDate: badges.map(toYear).find(year => year !== void 0)
        });
      }).get().filter(result => result !== void 0);
      var hasNextPage = $('a[href^="/search"]').filter((_, a) => $(a).text().trim().toLowerCase() === "next").length > 0;
      return {
        currentPage: page,
        hasNextPage,
        results
      };
    };
  })();
  /**
   * @param mangaId Manga id from the search results (e.g. `2/one-piece`)
   */
  fetchMangaInfo = async mangaId => {
    var {
      data
    } = await this.ctx.axios.get(`${this.baseUrl}/manga/${mangaId}`);
    var $ = (0, import_cheerio2.load)(data);
    var header = $("div.container div.my-3").filter((_, el) => $(el).find("h1").length > 0).first();
    var detail = label => header.find("label").filter((_, el) => $(el).text().trim() === label).first().next("div").text().trim();
    var heading = header.find("h1").first();
    var title = heading.text().trim();
    var altTitle = heading.nextAll("div").first().text().trim();
    var cover = header.find("img").first();
    var image = absoluteUrl(cover.attr("data-src") ?? cover.attr("src"), this.baseUrl);
    var description = plainText(header.find("p.text--secondary").first().html());
    var genres = header.find('a[href*="genre="]').map((_, a) => $(a).text().trim()).get().filter(Boolean);
    return defined({
      id: mangaId,
      title,
      altTitles: altTitle && altTitle !== title ? [altTitle] : void 0,
      image,
      headerForImage: image ? refererHeaders(this.baseUrl) : void 0,
      description,
      status: toMediaStatus(detail("Status")),
      releaseDate: toYear(detail("Year")),
      url: `${this.baseUrl}/manga/${mangaId}`,
      genres: genres.length ? genres : void 0,
      chapters: this.parseChapters($)
    });
  };
  /**
   * @param chapterId Chapter id from the manga info (e.g. `2-11069000/one-piece-chapter-1069`)
   */
  fetchChapterPages = async chapterId => {
    var {
      data
    } = await this.ctx.axios.get(`${this.baseUrl}/chapters/${chapterId}`);
    var $ = (0, import_cheerio2.load)(data);
    return $("chapter-page").map((_, el) => {
      var img = $(el).find("img").first();
      return absoluteUrl(img.attr("data-src") ?? img.attr("src"), this.baseUrl);
    }).get().filter(img => Boolean(img)).map((img, i) => ({
      img,
      page: i + 1,
      headerForImage: refererHeaders(this.baseUrl)
    }));
  };
  /** The site lists chapters newest first; they are returned first chapter first. */
  parseChapters($) {
    var chapters = $('div#chapters a[href^="/chapters/"]').map((_, el) => {
      var id = $(el).attr("href").split("/chapters/")[1];
      if (!id) return void 0;
      var label = $(el).text().replace(/\s+/g, " ").trim();
      var chapterNumber = parseChapterNumber(label) ?? parseChapterNumber(id.split("/")[1]);
      return defined({
        id,
        title: chapterTitle(label, chapterNumber, id),
        chapterNumber,
        url: `${this.baseUrl}/chapters/${id}`
      });
    }).get().filter(chapter => chapter !== void 0);
    return finishChapters(chapters);
  }
  /** `/manga/2/one-piece` → `2/one-piece`. */
  mangaId(href) {
    return href?.split("/manga/")[1] || void 0;
  }
};
function createMangaPill(ctx) {
  return new MangaPill(ctx);
}