/**
 * Runtime configuration helpers for the Cloudflare Workers build.
 */

const DEFAULT_TOKEN_PREFIX = "/default/";

/**
 * Reject empty/root tokens and replace them with a deterministic default. The
 * application still returns 503 unless a real token was configured.
 */
export function normalizeConfig(config = {}) {
    const tokenMissing =
        config.token_prefix === undefined ||
        config.token_prefix === null ||
        config.token_prefix === "" ||
        config.token_prefix === "/" ||
        config.token_prefix === "//";
    const tokenPrefix = tokenMissing ? DEFAULT_TOKEN_PREFIX : String(config.token_prefix);
    return {
        ...config,
        token_prefix: tokenPrefix,
        token_configured: !tokenMissing,
        default_password: tokenPrefix === DEFAULT_TOKEN_PREFIX
    };
}

/**
 * Apply a Worker invocation's hostname and bindings. The public origin always
 * comes from the current request so workers.dev and custom domains share one
 * deployment.
 */
export function applyWorkerEnv(env, requestUrl) {
    let requestOrigin = "";
    try {
        requestOrigin = requestUrl ? new URL(requestUrl).origin : "";
    } catch (error) {
        console.error("Invalid Worker request URL:", error);
    }
    globalThis.proxy_url = requestOrigin;
    globalThis.token_prefix = env?.token_prefix;
    globalThis.proxy_password = env?.PASSWORD || "";
    globalThis.home_sites = env?.HOME_SITES || "";
    globalThis.direct_sites = env?.DIRECT_SITES || "";
    return getConfig();
}

export function getConfig() {
    return normalizeConfig({
        proxy_url: globalThis.proxy_url || "http://localhost:8787",
        token_prefix: globalThis.token_prefix,
        password: globalThis.proxy_password || "",
        home_sites: globalThis.home_sites || "",
        direct_sites: globalThis.direct_sites || ""
    });
}

export { DEFAULT_TOKEN_PREFIX };
