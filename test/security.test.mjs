import assert from "node:assert/strict";
import test from "node:test";
import {
    BlockedTargetError,
    isBlockedIpAddress,
    isBlockedTargetHostname,
    validateTargetUrl
} from "../src/security/target.mjs";

test("private, loopback and metadata addresses are blocked", () => {
    for (const address of [
        "127.0.0.1",
        "10.1.2.3",
        "172.16.10.1",
        "192.168.1.1",
        "169.254.169.254",
        "100.64.0.1",
        "::1",
        "fc00::1",
        "fe80::1",
        "::ffff:127.0.0.1"
    ]) {
        assert.equal(isBlockedIpAddress(address), true, address);
    }
    assert.equal(isBlockedIpAddress("8.8.8.8"), false);
});

test("local names and the proxy's own hostname are blocked", () => {
    assert.equal(isBlockedTargetHostname("service.internal"), true);
    assert.equal(isBlockedTargetHostname("localhost"), true);
    assert.equal(isBlockedTargetHostname("proxy.example.com", "https://proxy.example.com"), true);
    assert.equal(isBlockedTargetHostname("example.com", "https://proxy.example.com"), false);
});

test("target validation rejects credentials and unsafe literals", async () => {
    await assert.rejects(
        validateTargetUrl("https://user:pass@example.com/"),
        BlockedTargetError
    );
    await assert.rejects(validateTargetUrl("https://127.0.0.1/"), BlockedTargetError);
    const target = await validateTargetUrl("https://example.com/path");
    assert.equal(target.hostname, "example.com");
});
