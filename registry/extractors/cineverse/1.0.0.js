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

// src/extractors/cineverse.ts
var cineverse_exports = {};
__export(cineverse_exports, {
  Cineverse: () => Cineverse
});
module.exports = __toCommonJS(cineverse_exports);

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

// src/extractors/cineverse.ts
var pageVar = (html, name) => {
  var quoted = new RegExp(`\\bvar ${name}\\s*=\\s*("(?:[^"\\\\]|\\\\.)*")`).exec(html)?.[1];
  if (!quoted) return "";
  try {
    var value = JSON.parse(quoted);
    return typeof value === "string" ? value : "";
  } catch {
    return "";
  }
};
var isHttp = url => /^https?:\/\//i.test(url);
var UNPLAYABLE = /* @__PURE__ */new Set(["streamhg"]);
function Cineverse(ctx) {
  var {
    axios,
    load,
    PolyURL
  } = ctx;
  var proxyPages = (html, embed) => {
    var $ = load(html);
    var frame = $("#playerFrame").attr("src");
    if (!frame || !frame.includes("proxy.php")) return [];
    var active = new PolyURL(frame, embed.href);
    var servers = $(".srv-item[data-platform]").toArray().map(el => ({
      platform: $(el).attr("data-platform") ?? "",
      code: $(el).attr("data-code") ?? ""
    })).filter(server => server.platform && server.code && !UNPLAYABLE.has(server.platform));
    var others = servers.filter(server => server.platform !== active.searchParams.get("p") || server.code !== active.searchParams.get("c")).map(server => {
      var page = new PolyURL(active.href);
      page.searchParams.set("p", server.platform);
      page.searchParams.set("c", server.code);
      return page.href;
    });
    return UNPLAYABLE.has(active.searchParams.get("p") ?? "") ? others : [active.href, ...others];
  };
  var resolve = (html, pageUrl) => {
    if (/\bCV_EMBED_MODE\s*=\s*true\b/.test(html)) return void 0;
    var url = pageVar(html, "directSrc");
    if (!isHttp(url)) url = pageVar(html, "src");
    var upstream = pageVar(html, "SEG_REF") || pageVar(html, "PLATFORM_REF");
    if (url.startsWith("/stream_proxy.php?")) {
      var relay = new PolyURL(url, pageUrl);
      url = relay.searchParams.get("url") ?? "";
      upstream = relay.searchParams.get("ref") || upstream;
    }
    if (!isHttp(url)) return void 0;
    var tracks = /\bCV_SUBTITLES\s*=\s*(\[[\s\S]*?\]);?\s*<\/script>/.exec(html)?.[1];
    var listed = [];
    try {
      listed = tracks ? JSON.parse(tracks) : [];
    } catch {
      listed = [];
    }
    var subtitles = (Array.isArray(listed) ? listed : []).filter(track => typeof track?.url === "string" && track.url).map(track => ({
      url: subtitleUrl(track.url, pageUrl),
      lang: track.label || track.lang || "Unknown"
    }));
    return {
      url,
      upstream,
      subtitles
    };
  };
  var subtitleUrl = (listed, pageUrl) => {
    var proxied = new PolyURL(listed, pageUrl);
    var file = proxied.pathname.endsWith("/sub_proxy.php") ? proxied.searchParams.get("url") : null;
    return file && isHttp(file) ? file : proxied.href;
  };
  var extract = async (videoUrl, referer) => {
    var embed = toUrl(PolyURL, videoUrl);
    var {
      data: embedPage
    } = await axios.get(embed.href, {
      headers: referer ? {
        Referer: referer
      } : {},
      responseType: "text"
    });
    var pages = proxyPages(String(embedPage), embed);
    if (!pages.length) throw new Error(`Cineverse: no player in ${embed.href}`);
    var failures = [];
    var resolved;
    for (var page of pages) {
      var server = new PolyURL(page).searchParams.get("p");
      try {
        var {
          data
        } = await axios.get(page, {
          headers: {
            Referer: embed.href
          },
          responseType: "text"
        });
        resolved = resolve(String(data), page);
        if (resolved) break;
        failures.push(`${server}: no stream`);
      } catch (error) {
        failures.push(`${server}: ${error?.message ?? error}`);
      }
    }
    if (!resolved) throw new Error(`Cineverse: no server gave a stream for ${embed.href} (${failures.join("; ")})`);
    var origin = new PolyURL(isHttp(resolved.upstream) ? resolved.upstream : embed.href).origin;
    var headers = {
      Referer: `${origin}/`,
      Origin: origin
    };
    var isM3U8 = !/\.mp4(\?|#|$)/i.test(resolved.url);
    var master = {
      url: resolved.url,
      isM3U8,
      quality: "auto"
    };
    var variants = isM3U8 ? await axios.get(resolved.url, {
      headers,
      responseType: "text"
    }).then(_ref => {
      var {
        data
      } = _ref;
      return hlsVariants(data, resolved.url);
    }).catch(() => []) : [];
    return {
      sources: [...variants, master],
      subtitles: resolved.subtitles,
      headers,
      embedURL: embed.href
    };
  };
  return {
    extract
  };
}