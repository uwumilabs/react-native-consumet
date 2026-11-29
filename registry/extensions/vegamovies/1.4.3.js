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

// src/providers/movies/vegamovies/create-vegamovies.ts
var create_vegamovies_exports = {};
__export(create_vegamovies_exports, {
  createVegaMovies: () => createVegaMovies
});
module.exports = __toCommonJS(create_vegamovies_exports);

// src/extractors/file-hosts.ts
function qualityIn(text) {
  var label = text.match(/\b(2160p|4k|1080p|720p|480p|360p)\b/i)?.[1]?.toLowerCase();
  return label === "4k" ? "2160p" : label;
}
var isHubCloudPage = url => /vcloud|hubcloud/i.test(url);
var isFastDl = url => /fastdl|fsl\./i.test(url);
function unwrapFastDlUrl(url) {
  var wrapped = url.match(/\/dl\.php\?link=(.+)$/)?.[1];
  if (!wrapped) return url;
  return /^https?%3A/i.test(wrapped) ? decodeURIComponent(wrapped) : wrapped;
}
var isGofilePage = url => /^https?:\/\/(?:www\.)?gofile\.io\//i.test(url);

// src/providers/common/servers.ts
function serverName(extractor) {
  var label = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : "";
  var slug = label.trim().toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9_-]/g, "");
  return slug ? `${extractor}-${slug}` : extractor;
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

// src/providers/movies/vegamovies/create-vegamovies.ts
var cleanTitle = raw => {
  var t = raw;
  t = t.replace(/^(?:Download|Watch)\s+/i, "");
  t = t.replace(/\s*[-–—:]?\s*\(?\b(?:Season\s*\d+|S\d{1,2})\b.*$/i, "");
  t = t.replace(/\s*\(\s*(?:19\d{2}|20\d{2})\s*\).*$/, "");
  t = t.replace(/\s*\{.*?\}$/, "");
  t = t.replace(/\s*\[.*?\]$/, "");
  t = t.replace(/\s*[-–—:]?\s*\b(?:Dual[- ]Audio|Multi[- ]Audio|Hindi[- ](?:Dubbed|ORG)|ORG\s+Dubbed|Blu[- ]?Ray|WEB[- ]?DL|HDRip|HDTC|PreDVDRip|CAMRip|DVDRip|Anime\s+Series|K-DRAMA\s+Series|C-Drama\s+Series|Turkish-Drama\s+Series|Netflix[- ]Series|Disney\+|Hotstar|Amazon\s+Prime|IMAX|Extended|Edition|x264|x265|HEVC|10Bit|480p|720p|1080p|2160p|4k)\b.*$/i, "");
  return t.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().replace(/[-–—:|/]+$/, "").trim();
};
var SERIES_TITLE = /\b(?:season|s\d+|web series|series)\b/i;
var DOWNLOAD_HOSTS = ["vcloud", "hubcloud", "nexdrive", "fastdl"];
var hostRank = href => DOWNLOAD_HOSTS.findIndex(host => href.includes(host));
var NEXDRIVE_URL = "https://nexdrive.fit/";
var linkPages = ttlCache({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 16,
  keep: html => typeof html === "string" && /vcloud|hubcloud|fastdl|fsl\.|filebee|filepress|G-Direct/i.test(html)
});
var qualityRank = text => {
  if (/1080p|2160p|4k/i.test(text)) return 3;
  if (/720p/i.test(text)) return 2;
  if (/480p/i.test(text)) return 1;
  return 0;
};
var linkBlockAfter = heading => {
  var block = heading.next();
  while (block.length && !block.is("p") && !block.find("a[href]").length) block = block.next();
  return block;
};
var downloadLink = ($, block) => {
  var hosted = block.find("a[href]").toArray().map(a => $(a).attr("href")).filter(href => hostRank(href) >= 0).reduce((best, href) => !best || hostRank(href) < hostRank(best) ? href : best, void 0);
  if (hosted) return hosted;
  var button = block.find(".dwd-button, .btn-outline").first();
  return (button.is("a") ? button : button.parent("a")).attr("href");
};
function createVegaMovies(ctx, customBaseURL) {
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
    HubCloud,
    Gofile
  } = extractors;
  var {
    TvType: TvTypeEnum
  } = enums;
  var baseUrl = createCustomBaseUrl("https://vegamovies.lease", customBaseURL);
  var config = {
    name: "VegaMovies",
    languages: "all",
    classPath: "MOVIES.VegaMovies",
    logo: `${baseUrl}/images/favicon-32x32.png`,
    baseUrl,
    isNSFW: false,
    isWorking: true
  };
  var defaultHeaders = {
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Cookie": "xla=s4t",
    "User-Agent": USER_AGENT
  };
  var supportedTypes = /* @__PURE__ */new Set([TvTypeEnum.MOVIE, TvTypeEnum.TVSERIES]);
  var request = function (url) {
    var referer = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : baseUrl;
    return (
      // Without withCredentials: false, React Native's Android networking replaces the Cookie header
      // (the xla=s4t the site wants) with its own cookie jar's.
      axios.get(url, {
        headers: {
          ...defaultHeaders,
          Referer: referer
        },
        withCredentials: false
      })
    );
  };
  var extractYear = text => /\b(19\d{2}|20\d{2})\b/.exec(text)?.[1];
  var extractSeasonNumber = text => {
    var match = text.match(/season\s*(\d+)|s(\d+)/i);
    var num = match?.[1] || match?.[2];
    return num ? parseInt(num, 10) : 1;
  };
  var countSeasons = text => {
    var range = /seasons?\s*(\d+)\s*(?:-|–|—|to|&)\s*(\d+)/i.exec(text);
    if (range) return Math.abs(parseInt(range[2], 10) - parseInt(range[1], 10)) + 1;
    return /season\s*\d+/i.test(text) ? 1 : void 0;
  };
  var resultMeta = (rawTitle, slug, isSeries) => ({
    type: isSeries ? TvTypeEnum.TVSERIES : TvTypeEnum.MOVIE,
    releaseDate: isSeries ? void 0 : extractYear(rawTitle),
    seasons: isSeries ? countSeasons(rawTitle) ?? countSeasons(slug.replace(/-(\d+)-(\d+)/, " $1-$2")) : void 0
  });
  var parseHtmlGrid = $ => {
    var results = [];
    var seen = /* @__PURE__ */new Set();
    var items = $(".movies-grid, #moviesGridMain, .blog-items, .post-list, #archive-container").children("a, article, .entry-list-item, .poster-card");
    items.each((_, el) => {
      var element = $(el);
      var linkEl = element.is("a") ? element : element.find("a").first();
      var href = linkEl.attr("href") || element.attr("href") || "";
      if (!href || href === "#" || href === "/") return;
      var id = pageId(href, baseUrl);
      if (!id || seen.has(id)) return;
      seen.add(id);
      var rawTitle = element.find(".poster-title, .entry-title, .post-title").text().trim() || element.find("img").attr("alt") || linkEl.attr("aria-label") || linkEl.attr("title") || "";
      var isSeries = SERIES_TITLE.test(rawTitle) || href.includes("season") || href.includes("series");
      var title = cleanTitle(rawTitle);
      if (!title) return;
      var image = element.find("img").attr("data-lazy-src") || element.find("img").attr("data-src") || element.find("img").attr("src") || "";
      if (image.startsWith("//")) {
        image = `https:${image}`;
      }
      results.push({
        id,
        title,
        url: new PolyURL(href, `${baseUrl}/`).href,
        image,
        ...resultMeta(rawTitle, id, isSeries)
      });
    });
    return results;
  };
  var fetchListing = async function (path, page) {
    var query = arguments.length > 2 && arguments[2] !== undefined ? arguments[2] : "";
    var {
      data
    } = await request(`${baseUrl}/${path ? `${path}/` : ""}${page > 1 ? `page/${page}/` : ""}${query}`);
    var $ = load(data);
    return {
      currentPage: page,
      hasNextPage: $(".pagination, .nav-links").find('.next, a:contains("Next")').length > 0,
      results: parseHtmlGrid($)
    };
  };
  var search = async function (query) {
    var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
    try {
      var {
        data
      } = await request(`${baseUrl}/search.php?q=${encodeURIComponent(query)}&page=${page}`);
      if (Array.isArray(data?.hits) && data.hits.length > 0) {
        var perPage = data.request_params?.per_page || 15;
        var total = typeof data.found === "number" ? data.found : 0;
        var results = [];
        for (var hit of data.hits) {
          var doc = hit.document;
          if (!doc) continue;
          var permalink = doc.permalink || "";
          var id = pageId(permalink, baseUrl);
          var rawPostTitle = doc.post_title || "";
          var categories = Array.isArray(doc.category) ? doc.category : [];
          var isSeries = categories.some(c => /series/i.test(c)) || SERIES_TITLE.test(rawPostTitle);
          results.push({
            id,
            title: cleanTitle(rawPostTitle),
            url: new PolyURL(permalink, `${baseUrl}/`).href,
            image: doc.post_thumbnail || "",
            ...resultMeta(rawPostTitle, id, isSeries)
          });
        }
        return {
          currentPage: page,
          hasNextPage: page * perPage < total,
          results
        };
      }
    } catch {}
    return fetchListing("", page, `?s=${encodeURIComponent(query)}`);
  };
  var fetchPackEpisodes = async (pack, postUrl) => {
    var {
      data
    } = await request(pack.url, postUrl);
    var $ = load(data);
    var episodes = [];
    $("h3, h4, h5, p").each((_, element) => {
      var heading = $(element);
      var text = heading.text().trim();
      if (!/episodes?\s*[:\d-]/i.test(text) && !/e\d{1,3}\b/i.test(text) && !/^episode\s*\d+/i.test(text)) return;
      var title = text.replace(/\s+/g, " ").trim().replace(/^[-:\s]+|[-:\s]+$/g, "").replace(/^episodes?\s*:\s*/i, "Episode ");
      var number = /\b(?:episode|e)\s*(\d+)/i.exec(title)?.[1];
      var link = downloadLink($, linkBlockAfter(heading));
      if (link?.startsWith("http") && !episodes.some(e => e.url === link)) {
        episodes.push({
          id: link,
          title,
          number: number ? parseInt(number, 10) : void 0,
          season: pack.season,
          url: link
        });
      }
    });
    return episodes;
  };
  var fetchSeriesEpisodes = async ($, postUrl) => {
    var packs = [];
    $("h3, h4, h5, p").each((_, element) => {
      var heading = $(element);
      var text = heading.text().trim();
      if (!/season\s*\d+|s\d+/i.test(text)) return;
      var links = linkBlockAfter(heading).find("a[href]").toArray().map(a => ({
        href: $(a).attr("href") || "",
        text: $(a).text().trim()
      })).filter(l => l.href.startsWith("http") && hostRank(l.href) >= 0 && !/zip|batch|login/i.test(l.text));
      if (!links.length) return;
      var preferred = links.find(l => /v-?cloud/i.test(l.text)) ?? links[0];
      var best = links.reduce((acc, l) => qualityRank(l.text) > qualityRank(acc.text) ? l : acc, preferred);
      packs.push({
        title: `${text} ${best.text}`,
        season: extractSeasonNumber(text),
        url: best.href
      });
    });
    var bestPerSeason = /* @__PURE__ */new Map();
    for (var pack of packs) {
      var current = bestPerSeason.get(pack.season);
      if (!current || qualityRank(pack.title) > qualityRank(current.title)) bestPerSeason.set(pack.season, pack);
    }
    var perSeason = await Promise.allSettled(Array.from(bestPerSeason.values()).map(pack => fetchPackEpisodes(pack, postUrl)));
    var episodes = perSeason.flatMap(r => r.status === "fulfilled" ? r.value : []);
    if (episodes.length) return episodes;
    return packs.map((pack, i) => ({
      id: pack.url,
      title: pack.title || `Season ${pack.season}`,
      season: pack.season,
      number: i + 1,
      url: pack.url
    }));
  };
  var movieEpisodes = ($, title) => {
    var episodes = [];
    $("h3, h4, h5, p").each((_, element) => {
      var heading = $(element);
      var text = heading.text().trim();
      var href = downloadLink($, linkBlockAfter(heading));
      if (!href?.startsWith("http") || episodes.some(e => e.url === href)) return;
      episodes.push({
        id: href,
        title: text || `${title} HD`,
        number: episodes.length + 1,
        season: 1,
        url: href
      });
    });
    if (episodes.length) return episodes;
    $("a[href]").toArray().map(a => $(a).attr("href")).filter(href => hostRank(href) >= 0).forEach((href, i) => {
      if (!href.startsWith("http") || episodes.some(e => e.url === href)) return;
      episodes.push({
        id: href,
        title: `${title} Option ${i + 1}`,
        number: i + 1,
        season: 1,
        url: href
      });
    });
    return episodes;
  };
  var fetchMediaInfo = async mediaId => {
    var url = pageUrl(mediaId ?? "", baseUrl);
    var {
      data
    } = await request(url);
    var $ = load(data);
    var content = $(".entry-content, .post-content").first();
    var infoText = $("h3, h4").filter((_, el) => /(series|movie)\s*info/i.test($(el).text())).first().nextAll().slice(0, 2).text().replace(/\s+/g, " ");
    var rawTitle = $("h1.entry-title").text().trim() || $('meta[property="og:title"]').attr("content") || $("h1").first().text().trim() || "";
    var title = cleanTitle((rawTitle.split("|")[0] || "").trim());
    var image = $('meta[property="og:image"]').attr("content") || content.find("img[data-lazy-src]").attr("data-lazy-src") || content.find("img[data-src]").attr("data-src") || content.find("img").first().attr("src") || "";
    if (image.startsWith("//")) {
      image = `https:${image}`;
    }
    var synopsisHeader = $("h3, h4, h5").filter((_, el) => /synopsis|plot/i.test($(el).text()));
    var synopsis = (synopsisHeader.length > 0 ? synopsisHeader.next("p").text().trim() : "") || $('meta[property="og:description"]').attr("content")?.trim() || "";
    var imdbId = ($('a[href*="imdb.com"]').attr("href")?.match(/tt\d+/) || data.match(/tt\d{7,}/))?.[0];
    var ratingText = $(".imdb-score, .starstruck-rating").text() || /IMDb Rating\W*([\d.]+)/i.exec(infoText)?.[1] || "";
    var rating = /(\d+(?:\.\d+)?)/.exec(ratingText)?.[1];
    var pageText = `${title} ${content.text()}`;
    var isSeries = /\b(?:web\s*series|season\s*\d+|s\d+\s*e\d+)\b/i.test(pageText) || $('a:contains("V-Cloud"), a:contains("vcloud")').length > 1;
    var episodes = isSeries ? await fetchSeriesEpisodes($, url) : movieEpisodes($, title);
    if (!episodes.length) episodes.push({
      id: url,
      title: title || "Movie",
      url,
      number: 1,
      season: 1
    });
    return {
      id: pageId(url, baseUrl),
      title,
      url,
      image,
      description: synopsis,
      ...(imdbId ? {
        imdbId
      } : {}),
      ...(rating ? {
        rating: parseFloat(rating)
      } : {}),
      // "Released Year: 2008-2013" gives the first-air year; titles often carry a season's year
      releaseDate: extractYear(/Released?\s*Year\s*:?\s*([^\s]+)/i.exec(infoText)?.[1] ?? "") ?? extractYear(title),
      genres: $('a[rel="category tag"], .category a').map((_, el) => $(el).text().trim()).get().filter(g => g && !g.includes("1080p") && !g.includes("720p") && !g.includes("480p")),
      type: isSeries ? TvTypeEnum.TVSERIES : TvTypeEnum.MOVIE,
      episodes,
      totalEpisodes: episodes.length
    };
  };
  var resolveEpisodeUrl = async episodeId => {
    if (episodeId?.startsWith("http")) return episodeId;
    var url = (await fetchMediaInfo(episodeId)).episodes?.[0]?.url;
    if (!url) throw new Error(`Unable to resolve episode source for ${episodeId}`);
    return url;
  };
  var readHubCloud = async url => {
    var res = await HubCloud(ctx).extract(new PolyURL(url));
    return {
      ...res,
      sources: res.sources.map(source => ({
        ...source,
        server: serverName("hubcloud", source.server)
      }))
    };
  };
  var readGofile = async source => {
    try {
      var {
        sources
      } = await Gofile(ctx).extract(new PolyURL(source.url));
      var files = sources.map(file => ({
        ...file,
        server: source.server,
        quality: source.quality,
        size: source.size
      }));
      return {
        files,
        tokenChecked: true
      };
    } catch (err) {
      var message = String(err?.message);
      return {
        files: [],
        tokenChecked: /^\[Gofile\] (API returned (error-auth|HTTP 401)$|No downloadable file)/.test(message)
      };
    }
  };
  var resolveGofiles = async sources => {
    var resolved = [];
    var tokenChecked = false;
    for (var source of sources) {
      if (!isGofilePage(source.url)) {
        resolved.push([source]);
      } else if (tokenChecked) {
        resolved.push(readGofile(source).then(read => read.files));
      } else {
        var read = await readGofile(source);
        tokenChecked = read.tokenChecked;
        resolved.push(read.files);
      }
    }
    return Promise.all(resolved);
  };
  var hubCloudFiles = async (url, quality) => {
    var res = await readHubCloud(url);
    var sources = [];
    for (var files of await resolveGofiles(res.sources)) {
      for (var file of files) {
        sources.push({
          ...file,
          quality: file.quality && file.quality !== "auto" ? file.quality : quality
        });
      }
    }
    return {
      sources,
      headers: res.headers
    };
  };
  var hubCloudServers = async url => {
    var servers = [];
    try {
      var _loop2 = async function () {
        var name = serverName("hubcloud", source.server);
        if (!servers.some(s => s.name === name)) servers.push({
          name,
          url: source.url,
          label: source.server
        });
      };
      for (var source of (await HubCloud(ctx).extract(new PolyURL(url))).sources) {
        await _loop2();
      }
    } catch {}
    servers.push({
      name: serverName("hubcloud"),
      url
    });
    return servers;
  };
  var linkPage = url => linkPages.get(url, async () => (await request(url)).data);
  var linkPageHosts = html => {
    var $ = load(html);
    var hrefs = $("a[href]").toArray().map(a => $(a).attr("href"));
    return {
      hubCloud: hrefs.find(isHubCloudPage),
      fastDl: hrefs.find(isFastDl) || $('a:contains("G-Direct")').attr("href"),
      filePress: $('.btn.btn-sm.btn-outline[style*="rgb(252,185,0)"]').parent().attr("href") || hrefs.find(href => /filebee|filepress/.test(href))
    };
  };
  var fetchEpisodeServers = async (episodeId, _mediaId) => {
    var episodeUrl = await resolveEpisodeUrl(episodeId);
    if (isHubCloudPage(episodeUrl)) return hubCloudServers(episodeUrl);
    if (isFastDl(episodeUrl)) return [{
      name: serverName("fastdl"),
      url: episodeUrl
    }];
    var hosts = linkPageHosts(await linkPage(episodeUrl));
    var servers = hosts.hubCloud ? await hubCloudServers(hosts.hubCloud) : [];
    if (hosts.fastDl) servers.push({
      name: serverName("fastdl"),
      url: hosts.fastDl
    });
    if (hosts.filePress) servers.push({
      name: serverName("filepress"),
      url: hosts.filePress
    });
    return servers.length ? servers : [{
      name: serverName("hubcloud"),
      url: episodeUrl
    }];
  };
  var fastDlFile = async (url, referer) => {
    var {
      data
    } = await request(url, referer);
    var reurl = /var\s+reurl\s*=\s*['"]([^'"]+)['"]/.exec(data)?.[1];
    return reurl ? unwrapFastDlUrl(reurl) : void 0;
  };
  var filePressFile = async link => {
    var id = link.split("/").filter(Boolean).pop();
    var origin = link.split("/").slice(0, 3).join("/");
    var post = (path, fileId) => axios.post(`${origin}/api/file/${path}/`, {
      id: fileId,
      method: "indexDownlaod",
      captchaValue: null
    }, {
      headers: {
        "Content-Type": "application/json",
        "Referer": origin
      }
    });
    var token = await post("downlaod", id);
    if (!token.data?.status || !token.data?.data) return void 0;
    var file = (await post("downlaod2", token.data.data)).data?.data?.[0];
    return file?.startsWith("http") ? file : void 0;
  };
  var fetchEpisodeSources = async (episodeId, _mediaId, server) => {
    var episodeUrl = await resolveEpisodeUrl(episodeId);
    var episodeQuality = qualityIn(episodeUrl) ?? "auto";
    var fileSource = (url, host) => ({
      url,
      server: serverName(host),
      quality: episodeQuality,
      isM3U8: false
    });
    if (isFastDl(episodeUrl)) {
      var file = (await fastDlFile(episodeUrl, NEXDRIVE_URL)) ?? unwrapFastDlUrl(episodeUrl);
      return {
        headers: {
          Referer: `${new PolyURL(episodeUrl).origin}/`
        },
        sources: [fileSource(file, "fastdl")],
        download: file
      };
    }
    var hosts;
    var hubCloudUrl = episodeUrl;
    if (!isHubCloudPage(episodeUrl)) {
      hosts = linkPageHosts(await linkPage(episodeUrl));
      hubCloudUrl = hosts.hubCloud;
    }
    var [fastDl, filePress, hubCloud] = await Promise.allSettled([hosts?.fastDl ? fastDlFile(hosts.fastDl, episodeUrl) : void 0, hosts?.filePress ? filePressFile(hosts.filePress) : void 0, hubCloudUrl ? hubCloudFiles(hubCloudUrl, episodeQuality) : void 0]);
    var mirrors = [];
    if (fastDl.status === "fulfilled" && fastDl.value) mirrors.push(fileSource(fastDl.value, "fastdl"));
    if (filePress.status === "fulfilled" && filePress.value) mirrors.push(fileSource(filePress.value, "filepress"));
    var headers = {
      Referer: baseUrl
    };
    var hubCloudSources = [];
    if (hubCloud.status === "rejected") {
      if (!mirrors.length) throw hubCloud.reason;
    } else if (hubCloud.value) {
      hubCloudSources = hubCloud.value.sources;
      headers = hubCloud.value.headers ?? headers;
    }
    var sources = [...mirrors, ...hubCloudSources];
    if (sources.length === 0) {
      throw new Error(`[VegaMovies] No streamable video sources found for ${episodeId}`);
    }
    if (server) {
      var wanted = server.toLowerCase();
      var named = s => (s.server ?? "").toLowerCase().startsWith(wanted);
      sources = [...sources.filter(named), ...sources.filter(s => !named(s))];
    }
    return {
      headers,
      sources,
      download: sources[0]?.url
    };
  };
  var fetchLatest = function () {
    var page = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : 1;
    return fetchListing("", page);
  };
  var fetchByFilter = function (filter) {
    var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
    return fetchListing(filter.replace(/^\/|\/$/g, ""), page);
  };
  var fetchRecentMovies = function () {
    var page = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : 1;
    return fetchByFilter("category/movies-by-genres", page);
  };
  var fetchRecentTVShows = function () {
    var page = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : 1;
    return fetchByFilter("web-series", page);
  };
  return {
    ...config,
    supportedTypes,
    search,
    fetchMediaInfo,
    fetchEpisodeServers,
    fetchEpisodeSources,
    fetchLatest,
    fetchRecentMovies,
    fetchRecentTVShows,
    fetchByFilter
  };
}