import { describe, expect, it } from "vitest";

import {
  decryptText,
  decryptTextAsync,
  encryptText,
  hmacSha256Hex,
  isLegacyCiphertext,
  passphraseStrength,
  sealLegacy,
} from "@/mitigo/crypto.server.js";

const PASS = "correcthorsebatterystaple-0123456789abcdef";

// A ciphertext written by a build before v2: one unversioned blob (no "v2."
// prefix) with a fixed IV, tag and body. It is recorded here as data rather
// than constructed, because constructing it would mean writing the weak
// password hash this test exists to prove is no longer used.
const PRE_V2_BLOB = "QVw5QtFsgCeZxh2A.rKe5AlViZZAe/LIyEYCBjQ==.dATCzTzcxBs6WNbkXccX";

describe("field encryption (v2 scrypt + AES-256-GCM)", () => {
  it("round-trips and produces versioned, non-deterministic ciphertext", () => {
    const a = encryptText("db-password-hunter2", PASS);
    const b = encryptText("db-password-hunter2", PASS);
    expect(a.startsWith("v2.")).toBe(true);
    expect(a).not.toBe(b);
    expect(a).not.toContain("hunter2");
    expect(decryptText(a, PASS)).toBe("db-password-hunter2");
    expect(isLegacyCiphertext(a)).toBe(false);
  });

  it("still opens unversioned pre-v2 blobs", () => {
    expect(isLegacyCiphertext(PRE_V2_BLOB)).toBe(true);
    expect(decryptText(PRE_V2_BLOB, PASS)).toBe("asset-creds-123");
  });

  it("re-seals a pre-v2 blob as v2 and the sealed copy decrypts", () => {
    const sealed = sealLegacy(PRE_V2_BLOB, "asset-creds-123", PASS);
    expect(sealed.startsWith("v2.")).toBe(true);
    expect(isLegacyCiphertext(sealed)).toBe(false);
    expect(decryptText(sealed, PASS)).toBe("asset-creds-123");
    // Nothing to do for a value that is already v2, or for an empty one.
    expect(sealLegacy(sealed, "asset-creds-123", PASS)).toBe("");
    expect(sealLegacy("", "", PASS)).toBe("");
  });

  it("fails closed on tampering and wrong passphrases", () => {
    const blob = encryptText("s3cr3t-value", PASS);
    const tampered = blob.slice(0, -4) + "AAAA";
    expect(() => decryptText(tampered, PASS)).toThrow();
    expect(() => decryptText(blob, PASS + "x")).toThrow();
  });

  it("handles empty input like the old helpers", () => {
    expect(encryptText("", PASS)).toBe("");
    expect(decryptText("", PASS)).toBe("");
  });
});

describe("passphrase strength", () => {
  it("requires 32+ characters and rewards 48+ diverse ones", () => {
    expect(passphraseStrength("short-key")).toMatchObject({ ok: false, strong: false });
    expect(passphraseStrength("a".repeat(40))).toMatchObject({ ok: true, strong: false });
    expect(passphraseStrength("0123456789abcdef".repeat(4))).toMatchObject({
      length: 64,
      ok: true,
      strong: true,
    });
    expect(passphraseStrength("")).toMatchObject({ ok: false });
  });
});

describe("webhook HMAC signing", () => {
  it("produces the well-known HMAC-SHA256 test vector", () => {
    // key="key", msg="The quick brown fox jumps over the lazy dog"
    expect(hmacSha256Hex("key", "The quick brown fox jumps over the lazy dog")).toBe(
      "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8",
    );
  });

  it("differs per secret and per message", () => {
    const a = hmacSha256Hex("secret-one", "{}");
    expect(hmacSha256Hex("secret-two", "{}")).not.toBe(a);
    expect(hmacSha256Hex("secret-one", '{"x":1}')).not.toBe(a);
  });
});

describe("async decrypt and derived-key reuse", () => {
  it("decryptTextAsync matches decryptText for v2 and pre-v2 blobs", async () => {
    const v2 = encryptText("asset-creds-123", PASS);
    await expect(decryptTextAsync(v2, PASS)).resolves.toBe("asset-creds-123");
    await expect(decryptTextAsync(PRE_V2_BLOB, PASS)).resolves.toBe("asset-creds-123");
    await expect(decryptTextAsync("", PASS)).resolves.toBe("");
  });

  it("fails closed on tampering and wrong passphrases", async () => {
    const blob = encryptText("s3cr3t-value", PASS);
    const tampered = blob.slice(0, -4) + "AAAA";
    await expect(decryptTextAsync(tampered, PASS)).rejects.toThrow();
    await expect(decryptTextAsync(blob, PASS + "x")).rejects.toThrow();
    await expect(decryptTextAsync("v2.too.few", PASS)).rejects.toThrow();
  });

  it("reuses the derived key so a repeat decrypt of one blob is not a second scrypt", async () => {
    // Encrypting derives the key once for the fresh salt; decrypting the same
    // blob must hit the cache. A second derivation here would cost ~100 ms.
    const blob = encryptText("cached-value", PASS);
    const started = performance.now();
    for (let i = 0; i < 20; i += 1) {
      expect(decryptText(blob, PASS)).toBe("cached-value");
    }
    const elapsed = performance.now() - started;
    // 20 uncached scrypts (N=32768) would be ~2 s; 20 cache hits are sub-ms.
    expect(elapsed).toBeLessThan(500);
  });

  it("keeps distinct salts distinct - two blobs never share a derived key", async () => {
    const a = encryptText("same-plaintext", PASS);
    const b = encryptText("same-plaintext", PASS);
    expect(a.split(".")[1]).not.toBe(b.split(".")[1]);
    await expect(decryptTextAsync(a, PASS)).resolves.toBe("same-plaintext");
    await expect(decryptTextAsync(b, PASS)).resolves.toBe("same-plaintext");
  });
});
