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

// src/providers/manga/mangahere.ts
var mangahere_exports = {};
__export(mangahere_exports, {
  MangaHere: () => MangaHere,
  createMangaHere: () => createMangaHere
});
module.exports = __toCommonJS(mangahere_exports);
var import_cheerio2 = require("cheerio");
var import_models2 = require("react-native-consumet/models");

// src/extractors/packer.ts
var PACKED = /\beval\s*\(\s*function\s*\(\s*p\s*,\s*a\s*,\s*c\s*,\s*k\s*,\s*e\s*,\s*[dr]\s*\)\s*\{[\s\S]+?\}\s*\(\s*'((?:[^'\\]|\\[\s\S])*)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'((?:[^'\\]|\\[\s\S])*)'\s*\.split\s*\(\s*'(.+?)'\s*\)/;
var unescapeJs = text => text.replace(/\\(.)/g, (_, char) => char === "n" ? "\n" : char === "r" ? "\r" : char === "t" ? "	" : char);
function unpack(block) {
  var radix = parseInt(block[2], 10);
  var count = parseInt(block[3], 10);
  var words = unescapeJs(block[4]).split(block[5]);
  var encode = n => {
    var rest = n % radix;
    return (n < radix ? "" : encode(Math.floor(n / radix))) + (rest > 35 ? String.fromCharCode(rest + 29) : rest.toString(36));
  };
  var dictionary = /* @__PURE__ */new Map();
  for (var i = 0; i < count; i++) dictionary.set(encode(i), words[i] || encode(i));
  return unescapeJs(block[1]).replace(/\b\w+\b/g, word => dictionary.get(word) ?? word);
}
function unpackScripts(text) {
  var blocks = new RegExp(PACKED.source, "g");
  var scripts = [];
  var block;
  while (block = blocks.exec(text)) scripts.push(unpack(block));
  return scripts;
}

// src/providers/manga/mangahere.ts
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

// src/utils/utils.ts
var MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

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

// src/providers/manga/mangahere.ts
var MINUTE = 60 * 1e3;
var UNITS = {
  second: 1e3,
  sec: 1e3,
  minute: MINUTE,
  min: MINUTE,
  hour: 60 * MINUTE,
  day: 24 * 60 * MINUTE,
  week: 7 * 24 * 60 * MINUTE
};
var PAGE_REQUESTS_AT_ONCE = 4;
var quotedStrings = (list, quote) => (list.match(quote === "'" ? /'[^']*'/g : /"[^"]*"/g) ?? []).map(item => item.slice(1, -1));
function parseMangaHereDate(text) {
  var now = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : Date.now();
  var value = (text ?? "").trim();
  if (!value) return void 0;
  var calendar = /^([a-z]{3})[a-z]*\.?\s*(\d{1,2})\s*,\s*(\d{4})$/i.exec(value);
  if (calendar) {
    var month = MONTHS.indexOf(calendar[1].toLowerCase());
    var date = new Date(Date.UTC(Number(calendar[3]), month, Number(calendar[2])));
    if (month >= 0 && date.getUTCDate() === Number(calendar[2])) return date.toISOString().slice(0, 10);
    return value;
  }
  var relative = /^(\d+)\s*(second|sec|minute|min|hour|day|week)s?\s+ago$/i.exec(value);
  if (relative) {
    var unit = UNITS[relative[2].toLowerCase()];
    return new Date(Math.floor((now - Number(relative[1]) * unit) / unit) * unit).toISOString();
  }
  if (/^today$/i.test(value)) return new Date(now).toISOString().slice(0, 10);
  if (/^yesterday$/i.test(value)) return new Date(now - UNITS.day).toISOString().slice(0, 10);
  return value;
}
var MangaHere = class extends import_models2.MangaParser {
  /** @param ctx provider context; requests go through its axios (default: `createProviderContext()`) */
  constructor() {
    var ctx = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : (0, import_create_provider_context.createProviderContext)();
    super();
    this.ctx = ctx;
  }
  ctx;
  name = "MangaHere";
  // Covers and page images are refused (403) without a MangaHere Referer (refererHeaders).
  baseUrl = "https://www.mangahere.cc";
  logo = "https://i.pinimg.com/564x/51/08/62/51086247ed16ff8abae2df0bb06448e4.jpg";
  classPath = "MANGA.MangaHere";
  /**
   * GET with the cookie that opens titles marked adult. withCredentials: false keeps React Native's
   * native cookie jar from replacing that Cookie header on Android.
   */
  request = (() => {
    var _this = this;
    return async function (url) {
      var headers = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : {};
      var {
        data
      } = await _this.ctx.axios.get(url, {
        headers: {
          ...headers,
          Cookie: "isAdult=1"
        },
        withCredentials: false
      });
      return typeof data === "string" ? data : String(data ?? "");
    };
  })();
  fetchMangaInfo = async mangaId => {
    var url = `${this.baseUrl}/manga/${mangaId}/`;
    var $ = (0, import_cheerio2.load)(await this.request(url));
    var title = $("span.detail-info-right-title-font").first().text().trim();
    if (!title) throw new Error(`MangaHere: no manga '${mangaId}'`);
    var mangaInfo = {
      id: mangaId,
      title,
      url
    };
    var description = $("div.detail-info-right > p.fullcontent").text().trim();
    if (description) mangaInfo.description = description;
    var image = absoluteUrl($("div.detail-info-cover > img").attr("src"), this.baseUrl);
    if (image) {
      mangaInfo.image = image;
      mangaInfo.headerForImage = refererHeaders(this.baseUrl);
    }
    var genres = $("p.detail-info-right-tag-list > a").map((_, el) => ($(el).attr("title") || $(el).text()).trim()).get().filter(Boolean);
    if (genres.length) mangaInfo.genres = genres;
    var status = toMediaStatus($("span.detail-info-right-title-tip").text());
    if (status) mangaInfo.status = status;
    var rating = parseFloat($("span.detail-info-right-title-star span.item-score").text());
    if (Number.isFinite(rating)) mangaInfo.rating = rating;
    var authors = $("p.detail-info-right-say > a").map((_, el) => ($(el).attr("title") || $(el).text()).trim()).get().filter(Boolean);
    if (authors.length) mangaInfo.authors = authors;
    var chapters = [];
    $("ul.detail-main-list > li > a").each((_, el) => {
      var href = $(el).attr("href") ?? "";
      var id = /\/manga\/(.+?)\/(?:\d+\.html)?$/.exec(href)?.[1];
      if (!id) return;
      var label = $(el).find("p.title3").text().trim();
      var chapterNumber = parseChapterNumber(label) ?? numberIn(/\/c(\d+(?:\.\d+)?)$/, id);
      var volumeNumber = parseVolumeNumber(label) ?? numberIn(/\/v(\d+(?:\.\d+)?)\//, id);
      var chapter = {
        id,
        title: chapterTitle(label, chapterNumber, id.split("/").pop())
      };
      if (chapterNumber !== void 0) chapter.chapterNumber = chapterNumber;
      if (volumeNumber !== void 0) chapter.volumeNumber = volumeNumber;
      var releaseDate = parseMangaHereDate($(el).find("p.title2").text());
      if (releaseDate) chapter.releaseDate = releaseDate;
      var chapterUrl = absoluteUrl(href, this.baseUrl);
      if (chapterUrl) chapter.url = chapterUrl;
      chapters.push(chapter);
    });
    mangaInfo.chapters = finishChapters(chapters);
    return mangaInfo;
  };
  fetchChapterPages = async chapterId => {
    var url = `${this.baseUrl}/manga/${chapterId}/1.html`;
    var html = await this.request(url);
    var $ = (0, import_cheerio2.load)(html);
    var notice = $("p.detail-block-content").text().trim();
    if (/Dear user|blocked/.test(notice)) throw new Error(notice);
    var scripts = unpackScripts(html);
    var strip = scripts.map(script => /newImgs\s*=\s*\[([^\]]*)\]/.exec(script)?.[1]).find(Boolean);
    var images = strip !== void 0 ? quotedStrings(strip, "'") : await this.fetchReaderImages(url, $, html, scripts);
    var pages = images.map(img => absoluteUrl(img, this.baseUrl));
    if (pages.length === 0 || pages.some(img => !img)) throw new Error(`MangaHere: no pages for '${chapterId}'`);
    return pages.map((img, index) => ({
      page: index + 1,
      img,
      headerForImage: refererHeaders(this.baseUrl)
    }));
  };
  /**
   * The page-by-page reader loads each image from chapterfun.ashx, whose packed answer names the
   * image of the page asked for and of the page after it; so every other page is asked for, then any
   * page still missing on its own.
   */
  fetchReaderImages = async (chapterUrl, $, html, scripts) => {
    var chapterId = /var\s+chapterid\s*=\s*(\d+)/.exec(html)?.[1];
    var pageCount = Number(/var\s+imagecount\s*=\s*(\d+)/.exec(html)?.[1]) || Math.max(0, ...$(".pager-list-left a[data-page]").map((_, el) => Number($(el).attr("data-page")) || 0).get());
    if (!chapterId || !pageCount) return [];
    var keyScript = scripts.map(script => /guidkey\s*=\s*([^;]*);/.exec(script)?.[1]).find(Boolean);
    var key = keyScript ? quotedStrings(keyScript, "'").join("") : "";
    var pageBase = chapterUrl.slice(0, chapterUrl.lastIndexOf("/"));
    var images = new Array(pageCount).fill(void 0);
    var failure;
    var fetchFrom = async page => {
      try {
        var found = await this.fetchChapterFun(`${pageBase}/chapterfun.ashx?cid=${chapterId}&page=${page}`, chapterUrl, key);
        found.slice(0, 2).forEach((img, offset) => {
          var index = page - 1 + offset;
          if (index < pageCount && !images[index]) images[index] = img;
        });
      } catch (err) {
        failure = err;
      }
    };
    var missingPages = () => images.map((img, index) => img ? 0 : index + 1).filter(page => page > 0);
    var everyOther = [];
    for (var page = 1; page <= pageCount; page += 2) everyOther.push(page);
    await inBatches(everyOther, PAGE_REQUESTS_AT_ONCE, fetchFrom);
    await inBatches(missingPages(), PAGE_REQUESTS_AT_ONCE, fetchFrom);
    var lost = missingPages();
    if (lost.length) {
      if (failure) throw failure;
      throw new Error(`MangaHere: no image for page ${lost.join(", ")} of ${chapterUrl}`);
    }
    return images;
  };
  /**
   * The image URLs one chapterfun.ashx answer names. An empty answer is asked for again with an empty
   * key, which the site also accepts. A failed request throws: fetchReaderImages asks for the page again.
   */
  fetchChapterFun = async (url, chapterUrl, key) => {
    var _this2 = this;
    var _loop2 = async function () {
        var text = await _this2.request(`${url}&key=${sKey}`, {
          "Referer": chapterUrl,
          "X-Requested-With": "XMLHttpRequest"
        });
        var script = unpackScripts(text)[0] ?? text;
        var pix = /var\s+pix\s*=\s*"([^"]*)"/.exec(script)?.[1] ?? "";
        var list = /var\s+pvalue\s*=\s*\[([^\]]*)\]/.exec(script)?.[1];
        var firstBase = /pvalue\[i\]\s*=\s*"([^"]*)"\s*\+\s*pvalue\[i\]/.exec(script)?.[1] ?? pix;
        var files = list ? quotedStrings(list, '"') : [];
        if (files.length) return {
          v: files.map((file, index) => `${index === 0 ? firstBase : pix}${file}`)
        };
      },
      _ret;
    for (var sKey of key ? [key, ""] : [""]) {
      _ret = await _loop2();
      if (_ret) return _ret.v;
    }
    return [];
  };
  search = (() => {
    var _this3 = this;
    return async function (query) {
      var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
      var searchRes = {
        currentPage: page,
        results: []
      };
      var $ = (0, import_cheerio2.load)(await _this3.request(`${_this3.baseUrl}/search?title=${encodeURIComponent(query)}&page=${page}`));
      var next = $("div.pager-list-left > a").last();
      searchRes.hasNextPage = next.text().trim() === ">" && /^\//.test(next.attr("href") ?? "");
      $("ul.manga-list-4-list > li").each((_, el) => {
        var link = $(el).find("p.manga-list-4-item-title > a").first();
        var id = /\/manga\/([^/]+)/.exec(link.attr("href") ?? $(el).find("a").first().attr("href") ?? "")?.[1];
        var title = (link.text() || link.attr("title") || "").trim();
        if (!id || !title) return;
        var result = {
          id,
          title,
          url: `${_this3.baseUrl}/manga/${id}/`
        };
        var image = absoluteUrl($(el).find("img.manga-list-4-cover").attr("src"), _this3.baseUrl);
        if (image) {
          result.image = image;
          result.headerForImage = refererHeaders(_this3.baseUrl);
        }
        var description = $(el).find("p.manga-list-4-item-tip").filter((_index, tip) => !/^(Author|Latest Chapter)\s*:/i.test($(tip).text().trim())).last().text().trim();
        if (description) result.description = description;
        var status = toMediaStatus($(el).find("p.manga-list-4-show-tag-list-2 > a").text());
        if (status) result.status = status;
        searchRes.results.push(result);
      });
      return searchRes;
    };
  })();
};
var numberIn = (pattern, text) => {
  var digits = pattern.exec(text)?.[1];
  return digits === void 0 ? void 0 : Number(digits);
};
async function inBatches(items, size, task) {
  for (var start = 0; start < items.length; start += size) {
    await Promise.all(items.slice(start, start + size).map(item => task(item)));
  }
}
function createMangaHere(ctx) {
  return new MangaHere(ctx);
}