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

// src/extractors/gdmirror.ts
var gdmirror_exports = {};
__export(gdmirror_exports, {
  GdMirror: () => GdMirror
});
module.exports = __toCommonJS(gdmirror_exports);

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

// src/extractors/file-hosts.ts
function qualityIn(text) {
  var label = text.match(/\b(2160p|4k|1080p|720p|480p|360p)\b/i)?.[1]?.toLowerCase();
  return label === "4k" ? "2160p" : label;
}

// src/extractors/url.ts
function toUrl(URLClass, url) {
  return typeof url === "string" ? new URLClass(url) : url;
}

// src/extractors/hls.ts
var M3U8_URL = /https?:\/\/[^"]+?\.m3u8[^"]*/;
function resolveUri(uri, playlistUrl) {
  if (/^https?:\/\//i.test(uri)) return uri;
  if (uri.startsWith("//")) return `${playlistUrl.split("//")[0]}${uri}`;
  if (uri.startsWith("/")) return `${playlistUrl.match(/^https?:\/\/[^/?#]+/i)?.[0] ?? ""}${uri}`;
  return `${playlistUrl.split(/[?#]/)[0].replace(/[^/]*$/, "")}${uri}`;
}
function hlsVariants(playlist, masterUrl) {
  if (typeof playlist !== "string") return [];
  var lines = playlist.split("\n").map(line => line.trim());
  var separateAudio = lines.some(line => line.startsWith("#EXT-X-MEDIA:") && line.includes("TYPE=AUDIO") && line.includes("URI="));
  if (separateAudio) return [];
  var variants = [];
  lines.forEach((line, i) => {
    var uri = lines[i + 1];
    if (!line.startsWith("#EXT-X-STREAM-INF") || !uri || uri.startsWith("#")) return;
    var height = line.match(/RESOLUTION=\d+x(\d+)/)?.[1];
    variants.push({
      url: resolveUri(uri, masterUrl),
      isM3U8: true,
      quality: height ? `${height}p` : `quality_${variants.length + 1}`
    });
  });
  return variants;
}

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

// src/extractors/vidhide.ts
var CAPTION_TRACK = /\{file:"([^"]+)",(?:label:"([^"]*)",)?kind:"captions"/;
function VidHide(ctx) {
  var {
    axios,
    USER_AGENT,
    PolyURL
  } = ctx;
  var extract = async videoUrl => {
    var url = toUrl(PolyURL, videoUrl);
    var {
      data
    } = await axios.get(url.href, {
      headers: {
        "User-Agent": USER_AGENT,
        "Referer": url.origin
      }
    });
    var scripts = unpackScripts(data);
    if (!scripts.length) {
      if (/no longer available|has been deleted/i.test(String(data))) throw new Error("VidHide: the file was deleted");
      throw new Error("No packed script found");
    }
    var player = scripts.find(code => M3U8_URL.test(code));
    var m3u8Link = player?.match(M3U8_URL)?.[0];
    if (!player || !m3u8Link) throw new Error("No m3u8 link found");
    var subtitles = (player.match(new RegExp(CAPTION_TRACK.source, "g")) ?? []).map(track => {
      var [, file, label] = track.match(CAPTION_TRACK);
      return {
        url: /^https?:\/\//i.test(file) ? file : new PolyURL(file, url.href).href,
        lang: label || file.match(/_([a-z]{2,3})\.vtt\b/i)?.[1] || "Unknown"
      };
    });
    var {
      data: master
    } = await axios.get(m3u8Link, {
      headers: {
        "Referer": m3u8Link,
        "User-Agent": USER_AGENT
      }
    });
    return {
      sources: [{
        quality: "auto",
        url: m3u8Link,
        isM3U8: true
      }, ...hlsVariants(master, m3u8Link)],
      subtitles
    };
  };
  return {
    extract
  };
}

// src/extractors/gdmirror.ts
var PLAYER_BASE = "https://pro.theneozen.com";
var HOSTS = [{
  key: "flls",
  name: /earnvids|filelions|vidhide/i,
  extractor: "VidHide"
}];
var BUNDLED = {
  VidHide
};
var RELEASE_TAGS = /\b(?:AMZN|NF|DSNP|JHS|ATVP|ZEE5|blu-?ray|bdrip|brrip|web[ .-]?dl|webrip|hdrip|hdtv|dvdrip|x265|x264|hevc|av1)\b/gi;
var releaseOf = filename => (filename.match(RELEASE_TAGS) ?? []).map(tag => tag.replace(/^web[ .-]?dl$/i, "WEB-DL")).join(" ");
function qualityLabels(files) {
  var names = files.map(file => file.filename ?? "");
  var resolutions = names.map(name => qualityIn(name) ?? "auto");
  var tagged = resolutions.map((resolution, i) => {
    if (resolutions.indexOf(resolution) === resolutions.lastIndexOf(resolution)) return resolution;
    return [resolution, releaseOf(names[i])].filter(Boolean).join(" ");
  });
  return tagged.map((label, i) => {
    var seen = tagged.slice(0, i).filter(other => other === label).length;
    return seen ? `${label} (${seen + 1})` : label;
  });
}
function jsonOf(data, what) {
  if (typeof data !== "string") return data;
  try {
    return JSON.parse(data);
  } catch {
    throw providerError(`GdMirror: ${what} did not answer with JSON`, {
      kind: "parse"
    });
  }
}
function bytesOf(size) {
  var match = size?.match(/([\d.]+)\s*([KMGT]?)B/i);
  if (!match) return void 0;
  var power = " KMGT".indexOf(match[2].toUpperCase() || " ");
  return Math.round(parseFloat(match[1]) * Math.pow(1024, power));
}
function GdMirror(ctx) {
  var {
    axios,
    CryptoJS,
    PolyURL
  } = ctx;
  var extractors = ctx.extractors;
  var hostExtractor = name => (extractors?.[name] ?? BUNDLED[name])(ctx);
  var listFiles = async (embed, referer) => {
    var path = embed.pathname.match(/\/embed\/(tv|movie)\/([^/]+)(?:\/([^/]+)\/([^/]+))?/);
    if (!path || path[1] === "tv" && !path[4]) {
      throw providerError(`GdMirror: not a GD mirror embed URL: ${embed.href}`, {
        kind: "parse"
      });
    }
    var [, type, id, season, episode] = path;
    var key = encodeURIComponent(embed.searchParams.get("key") ?? "");
    var title = `${/^tt\d+$/.test(id) ? "imdbid" : "tmdbid"}=${encodeURIComponent(id)}`;
    var apiUrl = type === "tv" ? `${embed.origin}/myseriesapi?${title}&season=${encodeURIComponent(season)}&epname=${encodeURIComponent(episode)}&key=${key}` : `${embed.origin}/mymovieapi?${title}&key=${key}`;
    var [answer, playerBase] = await Promise.all([
    // The API answers only requests from its own pages.
    axios.get(apiUrl, {
      headers: {
        Referer: embed.href,
        Accept: "application/json"
      }
    }).then(_ref => {
      var {
        data
      } = _ref;
      return data;
    }), axios.get(embed.href, {
      headers: referer ? {
        Referer: referer
      } : {}
    }).then(_ref2 => {
      var {
        data
      } = _ref2;
      return String(data).match(/player_base\s*=\s*["'](https?:\/\/[^"'/]+)/)?.[1] ?? PLAYER_BASE;
    }).catch(() => PLAYER_BASE)]);
    var result = jsonOf(answer, "the API");
    if (result?.error) throw providerError(`GdMirror: the API refused the request (${result.error})`, {
      kind: "blocked"
    });
    var files = (Array.isArray(result?.data) ? result.data : []).filter(file => file?.fileslug);
    if (!files.length) {
      throw providerError(`GdMirror: no files for ${embed.href} (${result?.message ?? "empty answer"})`, {
        kind: "not-found"
      });
    }
    return {
      files,
      playerBase
    };
  };
  var mirrorsOf = async (slug, playerBase, embedHost) => {
    var domains = [embedHost, new PolyURL(playerBase).hostname].filter(Boolean);
    var {
      data
    } = await axios.post(`${playerBase}/embedhelper2.php`, `sid=${encodeURIComponent(slug)}&UserFavSite=&currentDomain=${encodeURIComponent(JSON.stringify(domains))}`, {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Origin": playerBase,
        "Referer": `${playerBase}/`
      }
    });
    var helper = jsonOf(data, "the player helper");
    if (helper?.domain_blocked) {
      throw providerError(`GdMirror: ${helper.domain_block_reason || "the player refused this site"}`, {
        kind: "blocked"
      });
    }
    var hosts = helper?.sources ?? {};
    var paths = helper?.mresult ? JSON.parse(CryptoJS.enc.Base64.parse(helper.mresult).toString(CryptoJS.enc.Utf8)) : {};
    return Object.keys(hosts).filter(key => hosts[key]?.siteUrl && paths[key]).map(key => ({
      key,
      name: hosts[key].friendlyName || key,
      url: `${hosts[key].siteUrl}${paths[key]}${hosts[key].embed_suffix ?? ""}`
    }));
  };
  var playFile = async (slug, playerBase, embedHost) => {
    var mirrors = await mirrorsOf(slug, playerBase, embedHost);
    var failure;
    var _loop2 = async function (host) {
        var mirror = mirrors.find(m => m.key === host.key || host.name.test(m.name));
        if (!mirror) return 0; // continue
        try {
          var result = await hostExtractor(host.extractor).extract(mirror.url, `${playerBase}/`);
          var master = result.sources.find(video => video.quality === "auto") ?? result.sources[0];
          if (!master) throw new Error(`${mirror.name} gave no sources`);
          return {
            v: {
              master,
              mirror,
              result
            }
          };
        } catch (error) {
          failure = failure ?? error;
        }
      },
      _ret;
    for (var host of HOSTS) {
      _ret = await _loop2(host);
      if (_ret === 0) continue;
      if (_ret) return _ret.v;
    }
    if (failure) throw providerError(`GdMirror: ${slug} did not play`, {
      cause: failure
    });
    throw providerError(`GdMirror: no supported mirror for ${slug} (hosts: ${mirrors.map(m => m.name).join(", ") || "none"})`, {
      kind: "not-found"
    });
  };
  var extract = async (videoUrl, referer) => {
    var url = toUrl(PolyURL, videoUrl);
    var slug = url.pathname.match(/\/evid\/([^/?#]+)/)?.[1];
    var {
      files,
      playerBase
    } = slug ? {
      files: [{
        fileslug: slug
      }],
      playerBase: url.origin
    } : await listFiles(url, referer);
    var embedHost = slug ? void 0 : url.hostname;
    var labels = qualityLabels(files);
    var played = await mapLimit(files, 3, file => playFile(file.fileslug, playerBase, embedHost).then(value => ({
      value
    }), error => ({
      error
    })));
    var sources = [];
    var subtitles = [];
    var headers;
    played.forEach((outcome, i) => {
      if (!("value" in outcome)) return;
      var {
        master,
        mirror,
        result
      } = outcome.value;
      var size = bytesOf(files[i].fsize);
      sources.push({
        ...master,
        quality: labels[i],
        server: mirror.name,
        ...(size ? {
          size
        } : {})
      });
      (result.subtitles ?? []).forEach(track => {
        if (!subtitles.some(known => known.url === track.url)) subtitles.push(track);
      });
      headers = headers ?? result.headers ?? {
        Referer: `${new PolyURL(mirror.url).origin}/`
      };
    });
    if (!sources.length) throw played.map(outcome => "error" in outcome ? outcome.error : void 0).find(Boolean);
    return {
      sources,
      subtitles,
      headers,
      embedURL: url.href
    };
  };
  return {
    extract
  };
}