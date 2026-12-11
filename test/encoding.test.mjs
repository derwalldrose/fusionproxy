import assert from "node:assert/strict";
import test from "node:test";
import { decompressBody } from "../src/proxy/encoding.mjs";

test("a gzip header over an already-decoded body is treated as plain data", async () => {
    const body = new TextEncoder().encode("<html>plain</html>");
    const output = await decompressBody(body, "gzip");
    assert.deepEqual(output, body);
});
