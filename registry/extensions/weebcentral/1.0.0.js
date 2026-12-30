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

// src/providers/manga/weebcentral.ts
var weebcentral_exports = {};
__export(weebcentral_exports, {
  WeebCentral: () => WeebCentral,
  createWeebCentral: () => createWeebCentral
});
module.exports = __toCommonJS(weebcentral_exports);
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

// src/providers/manga/weebcentral.ts
var PAGE_SIZE = 32;
var COVER_URL = id => `https://temp.compsci88.com/cover/fallback/${id}.jpg`;
var WeebCentral = class extends import_models2.MangaParser {
  /** @param ctx provider context; requests go through its axios (default: `createProviderContext()`) */
  constructor() {
    var ctx = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : (0, import_create_provider_context.createProviderContext)();
    super();
    this.ctx = ctx;
  }
  ctx;
  name = "WeebCentral";
  baseUrl = "https://weebcentral.com";
  logo = "https://weebcentral.com/favicon.ico";
  classPath = "MANGA.WeebCentral";
  /** @param page page number (default: `1`) */
  search = (() => {
    var _this = this;
    return async function (query) {
      var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
      var offset = (Math.max(page, 1) - 1) * PAGE_SIZE;
      var params = [`limit=${PAGE_SIZE}`, `offset=${offset}`, `text=${encodeURIComponent(query)}`, "sort=Best%20Match", "order=Descending", "official=Any", "anime=Any", "adult=Any", "display_mode=Minimal%20Display"];
      var {
        data
      } = await _this.ctx.axios.get(`${_this.baseUrl}/search/data?${params.join("&")}`, {
        headers: {
          "HX-Request": "true"
        }
      });
      var $ = (0, import_cheerio2.load)(data);
      var results = $("article").map((_, el) => {
        var card = $(el);
        var id = _this.mangaId(card.find('a[href*="/series/"]').first().attr("href"));
        var title = card.find("h2").first().text().trim();
        if (!id || !title) return void 0;
        var facts = card.find("section").first().children("div").map((__, div) => $(div).text().trim()).get();
        var year = facts.map(Number).find(value => value > 1900 && value < 2100);
        var status = facts.map(toMediaStatus).find(value => value !== void 0);
        var genres = card.find("section").eq(1).find("span").map((__, span) => $(span).text().replace(/,\s*$/, "").trim()).get().filter(Boolean);
        return {
          id,
          title,
          image: COVER_URL(id),
          url: `${_this.baseUrl}/series/${id}`,
          ...(status ? {
            status
          } : {}),
          ...(year ? {
            releaseDate: year
          } : {}),
          ...(genres.length ? {
            genres
          } : {})
        };
      }).get().filter(result => result !== void 0);
      return {
        currentPage: Math.max(page, 1),
        hasNextPage: results.length === PAGE_SIZE,
        results
      };
    };
  })();
  /**
   * @param mangaId Manga id from the search results (e.g. `01J76XY7E9FNDZ1DBBM6PBJPFK`)
   */
  fetchMangaInfo = async mangaId => {
    var {
      data
    } = await this.ctx.axios.get(`${this.baseUrl}/series/${mangaId}`);
    var $ = (0, import_cheerio2.load)(data);
    var item = label => $("li").filter((_, el) => $(el).children("strong").first().text().trim().replace(/:$/, "") === label).first();
    var value = label => {
      var li = item(label);
      return li.text().replace(li.children("strong").first().text(), "").replace(/\s+/g, " ").trim();
    };
    var title = $("h1").first().text().trim();
    var image = absoluteUrl($('meta[property="og:image"]').attr("content"), this.baseUrl) ?? COVER_URL(mangaId);
    var authors = item("Author(s)").find("a").map((_, link) => $(link).text().trim()).get().filter(Boolean);
    var genres = item("Tags(s)").find("span").map((_, span) => $(span).text().replace(/,\s*$/, "").trim()).get().filter(Boolean);
    var status = toMediaStatus(value("Status"));
    var year = Number(value("Released"));
    return {
      id: mangaId,
      title,
      image,
      url: `${this.baseUrl}/series/${mangaId}`,
      description: plainText(item("Description").find("p").first().html()),
      ...(status ? {
        status
      } : {}),
      ...(year > 1900 && year < 2100 ? {
        releaseDate: year
      } : {}),
      ...(authors.length ? {
        authors
      } : {}),
      ...(genres.length ? {
        genres
      } : {}),
      chapters: await this.fetchChapters(mangaId)
    };
  };
  /**
   * @param chapterId Chapter id from the manga info (e.g. `01MAS7GABF1F71E6XZN7RB6ZFB`)
   */
  fetchChapterPages = async chapterId => {
    var query = "is_prev=False&current_page=1&reading_style=long_strip";
    var {
      data
    } = await this.ctx.axios.get(`${this.baseUrl}/chapters/${chapterId}/images?${query}`);
    var $ = (0, import_cheerio2.load)(data);
    return $("img").map((_, el) => absoluteUrl($(el).attr("src"), this.baseUrl)).get().filter(img => Boolean(img)).map((img, i) => ({
      img,
      page: i + 1
    }));
  };
  /** The title's chapters, first chapter first; the site lists them newest first, all on one page. */
  fetchChapters = async mangaId => {
    var {
      data
    } = await this.ctx.axios.get(`${this.baseUrl}/series/${mangaId}/full-chapter-list`);
    var $ = (0, import_cheerio2.load)(data);
    var chapters = this.parseChapters($);
    return finishChapters(chapters);
  };
  parseChapters($) {
    return $('a[href^="/chapters/"]').map((_, el) => {
      var link = $(el);
      var id = link.attr("href").split("/chapters/")[1];
      if (!id) return void 0;
      var label = link.find("span.grow").first().children("span").first().text().replace(/\s+/g, " ").trim();
      var chapterNumber = parseChapterNumber(label);
      var releaseDate = toIsoDate(link.find("time").first().attr("datetime"));
      return {
        id,
        title: chapterTitle(label, chapterNumber, id),
        url: `${this.baseUrl}/chapters/${id}`,
        ...(chapterNumber !== void 0 ? {
          chapterNumber
        } : {}),
        ...(releaseDate ? {
          releaseDate
        } : {})
      };
    }).get().filter(chapter => chapter !== void 0);
  }
  /** `/series/01J76XY7E9FNDZ1DBBM6PBJPFK/One-Piece` → `01J76XY7E9FNDZ1DBBM6PBJPFK`. */
  mangaId(href) {
    return href?.split("/series/")[1]?.split("/")[0] || void 0;
  }
};
function createWeebCentral(ctx) {
  return new WeebCentral(ctx);
}