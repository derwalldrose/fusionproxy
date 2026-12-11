/**
 * HLS and DASH manifest rewriting.
 */

export const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;

export function isHlsManifest(contentType, pathname) {
    return /mpegurl/i.test(String(contentType || "")) || /\.m3u8$/i.test(String(pathname || ""));
}

export function isDashManifest(contentType, pathname) {
    return /dash\+xml/i.test(String(contentType || "")) || /\.mpd$/i.test(String(pathname || ""));
}

function proxifyManifestUrl(value, baseUrl, proxyPrefix) {
    const trimmed = String(value || "").trim();
    if (!trimmed || /^(data|blob):/i.test(trimmed) || trimmed.startsWith("#")) {
        return value;
    }
    if (!/^(https?:)?\/\//i.test(trimmed) && !trimmed.startsWith("/")) {
        return value;
    }
    let absolute;
    try {
        absolute = new URL(trimmed, baseUrl);
    } catch {
        return value;
    }
    if (absolute.protocol !== "http:" && absolute.protocol !== "https:") {
        return value;
    }
    if (absolute.href.startsWith(proxyPrefix)) {
        return value;
    }
    return proxyPrefix + absolute.protocol.slice(0, -1) + "/" + absolute.host + absolute.pathname + absolute.search + absolute.hash;
}

export function rewriteHlsManifest(text, baseUrl, proxyPrefix) {
    return String(text)
        .split(/\r?\n/)
        .map((line) => {
            if (!line) {
                return line;
            }
            if (line.startsWith("#")) {
                return line.replace(/URI="([^"]*)"/g, (_match, url) => {
                    return 'URI="' + proxifyManifestUrl(url, baseUrl, proxyPrefix) + '"';
                });
            }
            return proxifyManifestUrl(line, baseUrl, proxyPrefix);
        })
        .join("\n");
}

export function rewriteDashManifest(text, baseUrl, proxyPrefix) {
    return String(text)
        .replace(/(<BaseURL\b[^>]*>)([^<]*)(<\/BaseURL>)/g, (_match, open, url, close) => {
            return open + proxifyManifestUrl(url, baseUrl, proxyPrefix) + close;
        })
        .replace(/\b(media|initialization|sourceURL|index)="([^"]*)"/g, (_match, attribute, url) => {
            return attribute + '="' + proxifyManifestUrl(url, baseUrl, proxyPrefix) + '"';
        });
}
