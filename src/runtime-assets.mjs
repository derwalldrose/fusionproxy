/**
 * Build-time assets needed by modules that unit tests import directly.
 *
 * The text assets are bundled by esbuild (src/embedded), which Node cannot
 * import on its own; the entry module fills this registry at startup instead,
 * and tests may fill it themselves.
 */
export const runtimeAssets = {
    clientScriptVersion: "dev",
    workerRuntimeSource: ""
};

/** The Worker runtime with its placeholders filled in. */
export function workerRuntimeFor(tokenPrefix, fixedBase = "") {
    if (!runtimeAssets.workerRuntimeSource) return "";
    const token = tokenPrefix.endsWith("/") ? tokenPrefix : tokenPrefix + "/";
    // JSON.stringify escapes the values; "</" is escaped too in case the runtime is ever inlined in HTML.
    return runtimeAssets.workerRuntimeSource
        .replace('"__FP_TOKEN__"', () => JSON.stringify(token))
        .replace('"__FP_BASE__"', () => JSON.stringify(String(fixedBase)).replace(/<\//g, "<\\/"));
}
