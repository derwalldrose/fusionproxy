/**
 * Target validation.
 *
 * Cloudflare Workers cannot reach RFC 1918 or loopback addresses, which is the
 * primary SSRF boundary. These checks also reject private literals and local
 * names before a request is attempted, so local `wrangler dev` stays safe.
 */

const BLOCKED_HOST_SUFFIXES = [
    "localhost",
    "local",
    "internal",
    "localdomain",
    "lan",
    "home.arpa"
];

function normalizeHostname(hostname) {
    return String(hostname || "")
        .trim()
        .toLowerCase()
        .replace(/^\[|\]$/g, "")
        .replace(/\.$/, "");
}

function parseIpv4(hostname) {
    const parts = normalizeHostname(hostname).split(".");
    if (parts.length !== 4) {
        return null;
    }
    const octets = parts.map((part) => Number(part));
    if (octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
        return null;
    }
    return octets;
}

function isBlockedIpv4(hostname) {
    const octets = parseIpv4(hostname);
    if (!octets) {
        return false;
    }
    const [a, b, c] = octets;
    return (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 100 && b >= 64 && b <= 127) ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 0 && (c === 0 || c === 2)) ||
        (a === 192 && b === 88 && c === 99) ||
        (a === 192 && b === 168) ||
        (a === 198 && (b === 18 || b === 19)) ||
        (a === 198 && b === 51 && c === 100) ||
        (a === 203 && b === 0 && c === 113) ||
        a >= 224
    );
}

function embeddedIpv4FromIpv6(hostname) {
    const normalized = normalizeHostname(hostname);
    if (!normalized.startsWith("::ffff:")) {
        return null;
    }
    const mapped = normalized.slice("::ffff:".length);
    if (mapped.includes(".")) {
        return parseIpv4(mapped) ? mapped : null;
    }
    const groups = mapped.split(":");
    if (groups.length !== 2 || groups.some((group) => !/^[0-9a-f]{1,4}$/i.test(group))) {
        return null;
    }
    const high = Number.parseInt(groups[0], 16);
    const low = Number.parseInt(groups[1], 16);
    return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}

function isBlockedIpv6(hostname) {
    const normalized = normalizeHostname(hostname);
    if (!normalized.includes(":")) {
        return false;
    }
    if (normalized.includes("%")) {
        return true;
    }
    const embeddedIpv4 = embeddedIpv4FromIpv6(normalized);
    if (embeddedIpv4) {
        return isBlockedIpv4(embeddedIpv4);
    }
    return (
        normalized === "::" ||
        normalized === "::1" ||
        /^f[cd][0-9a-f]{2}:/.test(normalized) ||
        /^fe[89ab][0-9a-f]:/.test(normalized) ||
        /^ff[0-9a-f]{2}:/.test(normalized) ||
        /^2001:db8:/.test(normalized)
    );
}

export function isBlockedIpAddress(hostname) {
    return isBlockedIpv4(hostname) || isBlockedIpv6(hostname);
}

export function isBlockedTargetHostname(hostname, proxyUrl = "") {
    const normalized = normalizeHostname(hostname);
    if (!normalized) {
        return true;
    }
    if (isBlockedIpAddress(normalized)) {
        return true;
    }
    if (BLOCKED_HOST_SUFFIXES.some((suffix) => normalized === suffix || normalized.endsWith("." + suffix))) {
        return true;
    }
    if (proxyUrl) {
        try {
            if (normalized === normalizeHostname(new URL(proxyUrl).hostname)) {
                return true;
            }
        } catch {
            // Invalid proxy configuration is handled by the application.
        }
    }
    return false;
}

export class BlockedTargetError extends Error {
    constructor(message = "Target address is not allowed") {
        super(message);
        this.name = "BlockedTargetError";
        this.status = 403;
    }
}

export async function validateTargetUrl(input, { proxyUrl = "" } = {}) {
    let target;
    try {
        target = input instanceof URL ? new URL(input.href) : new URL(String(input));
    } catch {
        throw new BlockedTargetError("Invalid target URL");
    }
    if (target.protocol !== "http:" && target.protocol !== "https:") {
        throw new BlockedTargetError("Only HTTP and HTTPS targets are allowed");
    }
    if (target.username || target.password) {
        throw new BlockedTargetError("Target URLs may not contain credentials");
    }
    if (isBlockedTargetHostname(target.hostname, proxyUrl)) {
        throw new BlockedTargetError();
    }
    return target;
}
