import { describe, expect, it } from "vitest";

process.env.SETTINGS_ENCRYPTION_KEY = "test-settings-key";

import { decryptSecret, encryptSecret, maskSecret } from "./crypto";

describe("integration secret encryption", () => {
  it("round-trips without storing plaintext", () => {
    const cipher = encryptSecret("sk-live-1234567890");
    expect(cipher).toMatch(/^v1:/);
    expect(cipher).not.toContain("sk-live");
    expect(decryptSecret(cipher)).toBe("sk-live-1234567890");
  });

  it("produces a different ciphertext each time", () => {
    expect(encryptSecret("same")).not.toBe(encryptSecret("same"));
  });

  it("masks secrets for display", () => {
    expect(maskSecret("sk-live-1234567890")).toBe("••••7890");
    expect(maskSecret("")).toBeNull();
  });
});
