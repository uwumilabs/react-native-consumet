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

// src/extractors/settlar.ts
var settlar_exports = {};
__export(settlar_exports, {
  Settlar: () => Settlar
});
module.exports = __toCommonJS(settlar_exports);

// src/extractors/hls.ts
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

// src/extractors/url.ts
function toUrl(URLClass, url) {
  return typeof url === "string" ? new URLClass(url) : url;
}

// src/extractors/settlar.ts
var decodeEntities = text => text.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
function Settlar(ctx) {
  var {
    axios,
    NativeConsumet,
    PolyURL
  } = ctx;
  var sessionViaWebView = async apiUrl => {
    var page = await NativeConsumet.makeGetRequestWithWebView(apiUrl, {});
    var text = /<pre[^>]*>([\s\S]*?)<\/pre>/i.exec(page.html)?.[1] ?? page.html.replace(/<[^>]*>/g, "");
    return JSON.parse(decodeEntities(text).trim());
  };
  var loadSession = async (apiUrl, embedUrl) => {
    try {
      var {
        data
      } = await axios.get(apiUrl, {
        headers: {
          Accept: "application/json",
          Referer: embedUrl
        }
      });
      return data;
    } catch (error) {
      if (error?.response?.status !== 403 || typeof NativeConsumet?.makeGetRequestWithWebView !== "function") {
        throw error;
      }
      try {
        return await sessionViaWebView(apiUrl);
      } catch {
        throw error;
      }
    }
  };
  var extract = async (videoUrl, _referer) => {
    var embed = toUrl(PolyURL, videoUrl);
    var token = embed.searchParams.get("t");
    if (!token) throw new Error(`Settlar: no token (t=) in ${embed.href}`);
    var session = await loadSession(`${embed.origin}/api/embed/session?t=${encodeURIComponent(token)}`, embed.href);
    var source = typeof session?.source === "string" ? session.source : "";
    if (!/^https?:\/\//.test(source)) throw new Error("Settlar: the embed session gave no stream");
    var headers = {
      Referer: `${embed.origin}/`,
      Origin: embed.origin
    };
    var isM3U8 = session.kind === "hls" || /\.m3u8(\?|$)/.test(source);
    var master = {
      url: source,
      isM3U8,
      quality: "auto"
    };
    var variants = isM3U8 ? await axios.get(source, {
      headers,
      responseType: "text"
    }).then(_ref => {
      var {
        data
      } = _ref;
      return hlsVariants(data, source);
    }).catch(() => []) : [];
    var subtitles = (Array.isArray(session.subtitles) ? session.subtitles : []).filter(track => typeof track?.url === "string" && /^https?:\/\//.test(track.url)).map(track => ({
      url: track.url,
      lang: track.label || track.srclang || "Unknown"
    }));
    return {
      sources: [...variants, master],
      subtitles,
      headers,
      embedURL: embed.href
    };
  };
  return {
    extract
  };
}