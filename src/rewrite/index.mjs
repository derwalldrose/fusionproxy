/**
 * HTML/JavaScript/CSS rewriting.
 *
 * Rewrites absolute and relative URLs to the proxy prefix, removes integrity
 * attributes where content is modified, and handles srcset/style URLs. The
 * functions here treat the upstream body as untrusted text.
 */

import { DEFAULT_TOKEN_PREFIX } from "../config.mjs";

const EXPRESSION_CHARS = "(,;:!&|?=+-*~<>{}[]^%";
const JAVASCRIPT_KEYWORDS = new Set([
    "return",
    "throw",
    "typeof",
    "delete",
    "instanceof",
    "in",
    "of",
    "new",
    "void",
    "yield",
    "await",
    "case",
    "do",
    "else"
]);
const JAVASCRIPT_WHITESPACE = /\s/;

function isWordCharCode(code) {
    return (
        (code >= 48 && code <= 57) ||
        (code >= 65 && code <= 90) ||
        code === 95 ||
        (code >= 97 && code <= 122)
    );
}

function mayContainIdentifiers(source) {
    return (
        source.includes("location") ||
        source.includes("serviceWorker") ||
        source.includes("requestStorageAccessFor") ||
        (source.includes("?") && source.includes("window"))
    );
}

function matchIdentifier(source, index, length) {
    const char = source[index];
    const previous = index > 0 ? source.charCodeAt(index - 1) : -1;
    const startsWord = previous === -1 || !isWordCharCode(previous);

    if (startsWord) {
        if (source.startsWith("window.location", index)) {
            const end = index + 15;
            if (end === length || !isWordCharCode(source.charCodeAt(end))) {
                return { end: end, replacement: "window.___location" };
            }
        } else if (source.startsWith("self.location", index)) {
            const end = index + 13;
            if (end === length || !isWordCharCode(source.charCodeAt(end))) {
                return { end: end, replacement: "self.___location" };
            }
        } else if (source.startsWith("globalThis.location", index)) {
            const end = index + 19;
            if (end === length || !isWordCharCode(source.charCodeAt(end))) {
                return { end: end, replacement: "globalThis.___location" };
            }
        }
        if (source.startsWith("document.location", index)) {
            const end = index + 17;
            if (end === length || !isWordCharCode(source.charCodeAt(end))) {
                return { end: end, replacement: "document.___location" };
            }
        }
        if (source.startsWith("navigator.serviceWorker", index)) {
            const end = index + 23;
            if (end === length || !isWordCharCode(source.charCodeAt(end))) {
                return { end: end, replacement: "navigator.___serviceWorker" };
            }
        }
        if (source.startsWith("document.requestStorageAccessFor", index)) {
            const end = index + 32;
            if (end === length || !isWordCharCode(source.charCodeAt(end))) {
                return { end: end, replacement: "document.___requestStorageAccessFor" };
            }
        }
    }

    if (char === "l" && source.startsWith("location", index)) {
        const before = index > 0 ? source[index - 1] : "";
        const afterIndex = index + 8;
        const after = afterIndex < length ? source[afterIndex] : "";
        // Member access (`win.location`, `frame?.location`) is rewritten too: an
        // aliased window (`var w = window; w.location.pathname`, minifiers do
        // this) would otherwise read the proxy URL. For objects that are not a
        // window or document the page script's Object.prototype.___location
        // accessor reads and writes their own `location`, so `analytics.location`
        // keeps its meaning. A spread (`...location`) is not member access.
        const isMemberAccess = before === "." && source[index - 2] !== ".";
        const excludedBefore =
            (before === "." && !isMemberAccess) ||
            before === "$" ||
            before === "-" ||
            (before && isWordCharCode(before.charCodeAt(0)));
        const excludedAfter = after === "-" || (after && isWordCharCode(after.charCodeAt(0)));
        if (!excludedBefore && !excludedAfter) {
            let cursor = afterIndex;
            while (cursor < length && JAVASCRIPT_WHITESPACE.test(source[cursor])) {
                cursor++;
            }
            if (source[cursor] !== ":" && source[cursor] !== "(") {
                return { end: afterIndex, replacement: "___location" };
            }
        }
    }

    if (
        (char === "w" && source[index - 1] === "?") ||
        (JAVASCRIPT_WHITESPACE.test(char) && source[index - 1] === "?")
    ) {
        let cursor = index;
        while (cursor < length && JAVASCRIPT_WHITESPACE.test(source[cursor])) {
            cursor++;
        }
        if (source.startsWith("window", cursor)) {
            const end = cursor + 6;
            if (end === length || !isWordCharCode(source.charCodeAt(end))) {
                let colon = end;
                while (colon < length && JAVASCRIPT_WHITESPACE.test(source[colon])) {
                    colon++;
                }
                if (source[colon] === ":") {
                    return { end: end, replacement: "___window" };
                }
            }
        }
    }
    return null;
}

// Replace identifiers while preserving strings, comments, regex literals, and
// template literals. This is a small tokenizer, not a full JS parser.
function rewriteJavaScript(source) {
    let length = source.length;
    let index = 0;
    let copyIndex = 0;
    let result = "";
    let previousToken = ";";
    function emitRaw(end) {
        if (copyIndex < end) {
            result += source.slice(copyIndex, end);
        }
        copyIndex = end;
    }
    function isAfterKeyword(position) {
        let cursor = position - 1;
        while (cursor >= 0 && JAVASCRIPT_WHITESPACE.test(source[cursor])) {
            cursor--;
        }
        let code = cursor >= 0 ? source.charCodeAt(cursor) : -1;
        if (cursor < 0 || (!isWordCharCode(code) && code !== 36)) {
            return false;
        }
        let wordEnd = cursor + 1;
        while (cursor >= 0) {
            code = source.charCodeAt(cursor);
            if (!isWordCharCode(code) && code !== 36) {
                break;
            }
            cursor--;
        }
        let word = source.slice(cursor + 1, wordEnd);
        return JAVASCRIPT_KEYWORDS.has(word) && (cursor < 0 || source[cursor] !== ".");
    }
    while (index < length) {
        let char = source[index];
        const charCode = source.charCodeAt(index);
        const previousCode = index > 0 ? source.charCodeAt(index - 1) : -1;
        const mayStartIdentifier =
            charCode === 100 ||
            charCode === 103 ||
            charCode === 108 ||
            charCode === 110 ||
            charCode === 115 ||
            charCode === 119 ||
            (previousCode === 63 && JAVASCRIPT_WHITESPACE.test(char));
        if (mayStartIdentifier) {
            const identifier = matchIdentifier(source, index, length);
            if (identifier) {
                emitRaw(index);
                result += identifier.replacement;
                index = identifier.end;
                copyIndex = index;
                previousToken = source[index - 1];
                continue;
            }
        }
        if (char === "/" && source[index + 1] === "*") {
            let blockCommentEnd = index + 2;
            while (blockCommentEnd < length) {
                if (source[blockCommentEnd] === "*" && source[blockCommentEnd + 1] === "/") {
                    blockCommentEnd += 2;
                    break;
                }
                blockCommentEnd++;
            }
            emitRaw(blockCommentEnd);
            index = blockCommentEnd;
            previousToken = "/";
            continue;
        }
        if (char === "/" && (EXPRESSION_CHARS.indexOf(previousToken) !== -1 || isAfterKeyword(index))) {
            let regexScanEnd = index + 1;
            let inCharClass = false;
            let regexEnd = -1;
            while (regexScanEnd < length) {
                let scanChar = source[regexScanEnd];
                if (scanChar === "\\" && regexScanEnd + 1 < length) {
                    regexScanEnd += 2;
                    continue;
                }
                if (scanChar === "\n") {
                    break;
                }
                if (scanChar === "[") {
                    inCharClass = true;
                } else if (scanChar === "]") {
                    inCharClass = false;
                } else if (scanChar === "/" && !inCharClass) {
                    regexEnd = regexScanEnd;
                    break;
                }
                regexScanEnd++;
            }
            if (regexEnd > 0) {
                let flagsEnd = regexEnd + 1;
                while (flagsEnd < length && "gimsuy".indexOf(source[flagsEnd]) !== -1) {
                    flagsEnd++;
                }
                let nextChar = source[flagsEnd];
                if (nextChar === undefined || /[\s)\],;:!&|?+\-*=<>}.]/.test(nextChar)) {
                    emitRaw(flagsEnd);
                    index = flagsEnd;
                    previousToken = "/";
                    continue;
                }
            }
        }
        if (char === "/" && source[index + 1] === "/") {
            let lineCommentEnd = index + 2;
            while (lineCommentEnd < length && source[lineCommentEnd] !== "\n") {
                lineCommentEnd++;
            }
            emitRaw(lineCommentEnd);
            index = lineCommentEnd;
            previousToken = "/";
            continue;
        }
        if (char === '"' || char === "'" || char === "`") {
            let quote = char;
            let stringEnd = index + 1;
            while (stringEnd < length) {
                let stringChar = source[stringEnd];
                if (stringChar === "\\" && stringEnd + 1 < length) {
                    stringEnd += 2;
                    continue;
                }
                if (quote === "`" && stringChar === "$" && source[stringEnd + 1] === "{") {
                    emitRaw(stringEnd + 2);
                    let braceDepth = 1;
                    let templateEnd = stringEnd + 2;
                    let exprStart = templateEnd;
                    while (templateEnd < length && braceDepth > 0) {
                        let exprChar = source[templateEnd];
                        if (exprChar === '"' || exprChar === "'" || exprChar === "`") {
                            let nestedQuote = exprChar;
                            for (templateEnd++; templateEnd < length; ) {
                                let nestedChar = source[templateEnd];
                                if (nestedChar === "\\") {
                                    templateEnd += 2;
                                    continue;
                                }
                                if (nestedQuote === "`" && nestedChar === "$" && source[templateEnd + 1] === "{") {
                                    let nestedBraceDepth = 1;
                                    let nestedEnd = templateEnd + 2;
                                    while (nestedEnd < length && nestedBraceDepth > 0) {
                                        let nestedTemplateChar = source[nestedEnd];
                                        if (nestedTemplateChar === "{") {
                                            nestedBraceDepth++;
                                        } else if (nestedTemplateChar === "}") {
                                            nestedBraceDepth--;
                                        }
                                        nestedEnd++;
                                    }
                                    templateEnd = nestedEnd;
                                    continue;
                                }
                                if (nestedChar === nestedQuote) {
                                    templateEnd++;
                                    break;
                                }
                                templateEnd++;
                            }
                            continue;
                        }
                        if (exprChar === "{") {
                            braceDepth++;
                        } else if (exprChar === "}" && (braceDepth--, braceDepth === 0)) {
                            break;
                        }
                        templateEnd++;
                    }
                    let exprEnd = templateEnd;
                    result += rewriteJavaScript(source.slice(exprStart, exprEnd));
                    copyIndex = exprEnd;
                    stringEnd = exprEnd;
                    continue;
                }
                if (stringChar === quote) {
                    stringEnd++;
                    break;
                }
                stringEnd++;
            }
            emitRaw(stringEnd);
            index = stringEnd;
            previousToken = ")";
            continue;
        }
        if (char !== " " && char !== "\t" && char !== "\n" && char !== "\r") {
            previousToken = char;
        }
        index++;
    }
    emitRaw(length);
    return result;
}
// Rewrite each URL candidate in a srcset value while preserving descriptors.
function rewriteSrcset(srcset, rewrite) {
    let isWhitespace = (char) => char === " " || char === "\t" || char === "\n" || char === "\r" || char === "\f";
    let length = srcset.length;
    let result = "";
    let index = 0;
    while (index < length) {
        let start = index;
        while (index < length && (isWhitespace(srcset[index]) || srcset[index] === ",")) {
            index++;
        }
        result += srcset.slice(start, index);
        if (index >= length) {
            break;
        }
        let tokenStart = index;
        while (index < length && !isWhitespace(srcset[index])) {
            index++;
        }
        let candidate = srcset.slice(tokenStart, index);
        let trailingCommas = "";
        while (candidate.endsWith(",")) {
            candidate = candidate.slice(0, -1);
            trailingCommas += ",";
        }
        result += rewrite(candidate) + trailingCommas;
        if (trailingCommas) {
            continue;
        }
        let commaStart = index;
        while (index < length && srcset[index] !== ",") {
            index++;
        }
        result += srcset.slice(commaStart, index);
    }
    return result;
}
// Rewrite URLs and identifiers in an HTML/JS/CSS body. The body is treated as
// untrusted text; regexes are intentionally conservative.
function rewriteInlineScript({
    body: body,
    proxy_real_host: proxyRealHost,
    proxy_real_protocol: proxyRealProtocol,
    proxy_url_prefix: proxyUrlPrefix,
    base_url: baseUrl = "",
    token_prefix: tokenPrefix = DEFAULT_TOKEN_PREFIX,
    skipUrlRewrite = false,
    skipIdentifierRewrite = false
}) {
    let result = String(body);
    const protectedDataUrls = [];
    const protectedJsonScripts = [];
    if (!skipUrlRewrite) {
        result = result.replace(
            /<script\b[^>]*\btype\s*=\s*["'](?:application|text)\/(?:ld\+)?json["'][^>]*>[\s\S]*?<\/script>/gi,
            (match) => {
                const token =
                    "__SITEPROXY_JSON_SCRIPT_" +
                    protectedJsonScripts.length +
                    "__";
                protectedJsonScripts.push(match);
                return token;
            }
        );
        result = result.replace(/url\(\s*(["'])data:[\s\S]*?\1\s*\)/gi, (match) => {
            const token = "__SITEPROXY_DATA_URL_" + protectedDataUrls.length + "__";
            protectedDataUrls.push(match);
            return token;
        });
    }
    if (!skipIdentifierRewrite) {
        if (mayContainIdentifiers(result)) {
            result = rewriteJavaScript(result);
        }
    }
    if (!skipUrlRewrite) {
        result = result.replace(/<script[^>]*>/gi, (scriptTag) =>
            scriptTag.replace(/\s+integrity\s*=\s*['\"][^'\"]*['\"]/i, "")
        );
        result = result.replace(/<link[^>]*>/gi, (linkTag) =>
            linkTag.replace(/\s+integrity\s*=\s*['\"][^'\"]*['\"]/i, "")
        );
    }
    if (!skipUrlRewrite) {
        let documentBaseUrl =
            baseUrl || proxyRealProtocol + "://" + proxyRealHost + "/";
        let resolveProxyUrl = (value) => {
            const resolved = new URL(String(value), documentBaseUrl);
            if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
                return null;
            }
            return (
                proxyUrlPrefix +
                resolved.protocol.slice(0, -1) +
                "/" +
                resolved.host +
                resolved.pathname +
                resolved.search +
                resolved.hash
            );
        };
        let rewriteUrlValue = (url) => {
            let hasTokenPrefix =
                proxyUrlPrefix.endsWith(tokenPrefix) &&
                tokenPrefix.length > 0 &&
                proxyUrlPrefix.length > tokenPrefix.length
                    ? proxyUrlPrefix.slice(0, -tokenPrefix.length)
                    : "";
            url = url.replace(/(url)\s*\(\s*([^)'\"\s]+)\s*\)/g, (match, quote, matchedUrl) => {
                let entityPrefix = "";
                let entityMatch = matchedUrl.match(/^(&quot;|&#34;|&apos;|&#39;)/i);
                let isWrappedEntity =
                    entityMatch &&
                    matchedUrl.length > entityMatch[1].length * 2 &&
                    matchedUrl.slice(-entityMatch[1].length).toLowerCase() === entityMatch[1].toLowerCase();
                if (isWrappedEntity) {
                    entityPrefix = entityMatch[1];
                    matchedUrl = matchedUrl.slice(entityPrefix.length, matchedUrl.length - entityPrefix.length);
                }
                let isAlreadyProxied =
                    matchedUrl.startsWith("data:") ||
                    matchedUrl.startsWith("%23") ||
                    matchedUrl.startsWith("#") ||
                    matchedUrl.startsWith(proxyUrlPrefix) ||
                    matchedUrl.startsWith(tokenPrefix) ||
                    (hasTokenPrefix && matchedUrl.startsWith(hasTokenPrefix));
                if (isAlreadyProxied) {
                    return match;
                }
                let normalizedUrl;
                try {
                    normalizedUrl = resolveProxyUrl(matchedUrl);
                } catch {
                    return match;
                }
                if (!normalizedUrl) {
                    return match;
                }
                return quote + "(" + entityPrefix + normalizedUrl + entityPrefix + ")";
            });
            function findClosingQuote(source, startIndex) {
                let cursor = startIndex - 1;
                let depth = 0;
                while (cursor >= 0 && source[cursor] === "\\") {
                    depth++;
                    cursor--;
                }
                if (
                    cursor >= 0 &&
                    source[cursor] === "/" &&
                    (source.substring(cursor + 1, startIndex).match(/\\/g) || []).length % 2 === 0
                ) {
                    let nextIndex = startIndex + 1;
                    let maxDepth = 100;
                    while (
                        nextIndex < source.length &&
                        nextIndex < startIndex + maxDepth &&
                        source[nextIndex] !== "/"
                    ) {
                        nextIndex++;
                    }
                    if (nextIndex < source.length && source[nextIndex] === "/") {
                        let afterIndex = nextIndex + 1;
                        while (afterIndex < source.length && /[gimsuy]/.test(source[afterIndex])) {
                            afterIndex++;
                        }
                        return true;
                    }
                }
                return false;
            }
            function findClosingParen(source, startIndex) {
                let depth = 0;
                for (let cursor = startIndex - 1; cursor >= Math.max(0, startIndex - 16384); cursor--) {
                    let char = source[cursor];
                    if (char === ")") {
                        depth++;
                    } else if (char === "(") {
                        if (depth === 0) {
                            let previous = cursor - 1;
                            while (previous >= 0 && /\s/.test(source[previous])) {
                                previous--;
                            }
                            if (previous >= 2 && source.substring(previous - 2, previous + 1).toLowerCase() === "url") {
                                let inner = source.substring(cursor + 1, startIndex);
                                if (/\bdata:/i.test(inner)) {
                                    return true;
                                }
                            }
                            return false;
                        }
                        depth--;
                    }
                }
                return false;
            }
            const staticUrlAttributes = new Set([
                "src",
                "href",
                "action",
                "poster",
                "cite",
                "manifest",
                "data-src",
                "data-url",
                "srcset",
                "imagesrcset",
                "style"
            ]);
            function isInsideDynamicAttribute(source, endIndex) {
                const tagStart = source.lastIndexOf("<", endIndex);
                if (tagStart === -1) {
                    return false;
                }
                const tagEnd = source.lastIndexOf(">", endIndex);
                if (tagStart < tagEnd) {
                    return false;
                }
                const fragment = source.slice(tagStart, endIndex);
                const attributePattern = /(?:^|\s)([^\s=<>]+)\s*=/g;
                let attributeName = "";
                let attributeMatch;
                while ((attributeMatch = attributePattern.exec(fragment)) !== null) {
                    attributeName = attributeMatch[1];
                }
                if (!attributeName) {
                    return false;
                }
                if (/[:\[]/.test(attributeName) || /^[@(]/.test(attributeName)) {
                    return true;
                }
                return !staticUrlAttributes.has(attributeName.toLowerCase());
            }
            let quotedUrlPattern = /([\"'])((https?:\/\/[^'\"\s]+)|(\/[^'\"\s]*))[\"']/gi;
            url = url.replace(quotedUrlPattern, (match, quote, matchedUrl, offset, rest, suffix, trailing) => {
                {
                    let candidateUrl = matchedUrl || rest;
                    if (!candidateUrl) {
                        return match;
                    }
                    const preceding = trailing.slice(Math.max(0, suffix - 80), suffix);
                    if (/\bxmlns(?::[a-z0-9_-]+)?\s*=\s*$/i.test(preceding)) {
                        return match;
                    }
                    if (isInsideDynamicAttribute(trailing, suffix)) {
                        return match;
                    }
                    let isAlreadyProxied =
                        candidateUrl.startsWith("%23") ||
                        candidateUrl.startsWith(proxyUrlPrefix) ||
                        candidateUrl.startsWith(tokenPrefix) ||
                        (hasTokenPrefix && candidateUrl.startsWith(hasTokenPrefix));
                    let isInsideScript = findClosingQuote(trailing, suffix) || findClosingParen(trailing, suffix);
                    if (isAlreadyProxied || isInsideScript) {
                        return match;
                    }
                    let rewrittenUrl;
                    try {
                        rewrittenUrl = resolveProxyUrl(candidateUrl);
                    } catch {
                        return match;
                    }
                    if (!rewrittenUrl) {
                        return match;
                    }
                    return quote + rewrittenUrl + quote;
                }
            });
            let rewriteUrl = (targetUrl) => {
                if (!targetUrl) {
                    return targetUrl;
                }
                let isAlreadyProxied =
                    targetUrl.startsWith("%23") ||
                    targetUrl.startsWith(proxyUrlPrefix) ||
                    targetUrl.startsWith(tokenPrefix) ||
                    (hasTokenPrefix && targetUrl.startsWith(hasTokenPrefix));
                if (isAlreadyProxied) {
                    return targetUrl;
                }
                try {
                    return resolveProxyUrl(targetUrl) || targetUrl;
                } catch {
                    return targetUrl;
                }
            };
            let srcsetPattern = /\b(srcset|imagesrcset)\s*=\s*(["'])([^"']*)\2/gi;
            url = url.replace(
                srcsetPattern,
                (fullMatch, attrName, quoteChar, srcsetValue) =>
                    attrName + "=" + quoteChar + rewriteSrcset(srcsetValue, rewriteUrl) + quoteChar
            );
            let urlAttrPattern =
                /(?<![-\w:\[])(src|href|action|data-url|poster|cite|manifest)\s*=\s*(["']?)([^"'\s>]+)\2/gi;
            url = url.replace(urlAttrPattern, (urlAttributeMatch, urlAttributeName, urlAttributeQuote, urlValue) => {
                let rewrittenAttrUrl = rewriteUrl(urlValue);
                if (rewrittenAttrUrl === urlValue) {
                    return urlAttributeMatch;
                } else {
                    return urlAttributeName + "=" + urlAttributeQuote + rewrittenAttrUrl + urlAttributeQuote;
                }
            });
            return url;
        };
        if (result.includes("<script") || result.includes("<SCRIPT")) {
            let scriptPattern = /(<script[^>]*>)([\s\S]*?)(<\/script>)/gi;
            let output = "";
            let lastIndex = 0;
            let scriptMatch;
            while ((scriptMatch = scriptPattern.exec(result)) !== null) {
                let beforeScript = result.substring(lastIndex, scriptMatch.index);
                output += rewriteUrlValue(beforeScript);
                let openTag = scriptMatch[1];
                let scriptContent = scriptMatch[2];
                let closeTag = scriptMatch[3];
                output += rewriteUrlValue(openTag) + scriptContent + closeTag;
                lastIndex = scriptMatch.index + scriptMatch[0].length;
            }
            let rest = result.substring(lastIndex);
            output += rewriteUrlValue(rest);
            result = output;
        } else {
            result = rewriteUrlValue(result);
        }
    }
    for (let index = 0; index < protectedDataUrls.length; index++) {
        result = result.replace("__SITEPROXY_DATA_URL_" + index + "__", protectedDataUrls[index]);
    }
    for (let index = 0; index < protectedJsonScripts.length; index++) {
        result = result.replace(
            "__SITEPROXY_JSON_SCRIPT_" + index + "__",
            protectedJsonScripts[index]
        );
    }
    return result;
}

export { rewriteInlineScript };
