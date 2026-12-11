/**
 * Body decompression using the Workers/workerd Web API.
 */

export async function decompressBody(buffer, encoding) {
    const normalized = String(encoding || "").toLowerCase().trim();
    if (!normalized || normalized === "identity") {
        return buffer;
    }
    if (typeof DecompressionStream === "undefined") {
        throw new Error("DecompressionStream is unavailable");
    }
    if (normalized !== "gzip" && normalized !== "deflate") {
        throw new Error("Unsupported content encoding: " + normalized);
    }
    const bytes = new Uint8Array(buffer);
    if (normalized === "gzip" && (bytes.byteLength < 2 || bytes[0] !== 31 || bytes[1] !== 139)) {
        // Workers fetch may decompress the body while preserving the upstream
        // Content-Encoding header. Treat already-decoded bytes as plain data.
        return buffer;
    }
    const stream = new Response(buffer).body.pipeThrough(new DecompressionStream(normalized));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}
