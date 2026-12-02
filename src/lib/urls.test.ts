import { describe, expect, it } from "vitest";
import { assertSafePublicUrl, sanitizeHttpUrl } from "./urls";

describe("sanitizeHttpUrl", () => {
  it("keeps http and https links", () => {
    expect(sanitizeHttpUrl("https://example.com/thread")).toBe("https://example.com/thread");
    expect(sanitizeHttpUrl("http://example.com/a?b=1")).toBe("http://example.com/a?b=1");
  });

  it("rejects script, data and file URLs", () => {
    expect(sanitizeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeHttpUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(sanitizeHttpUrl("file:///etc/passwd")).toBeNull();
    expect(sanitizeHttpUrl("not a url")).toBeNull();
  });

  it("uses a fallback when provided", () => {
    expect(sanitizeHttpUrl("javascript:alert(1)", "https://source.invalid/")).toBe("https://source.invalid/");
  });
});

describe("assertSafePublicUrl", () => {
  it("blocks loopback and private addresses", async () => {
    await expect(assertSafePublicUrl("http://127.0.0.1/admin")).rejects.toThrow();
    await expect(assertSafePublicUrl("http://10.0.0.5/")).rejects.toThrow();
    await expect(assertSafePublicUrl("http://localhost:3000/")).rejects.toThrow();
    await expect(assertSafePublicUrl("http://169.254.169.254/latest/meta-data")).rejects.toThrow();
  });

  it("blocks non-http schemes", async () => {
    await expect(assertSafePublicUrl("file:///etc/passwd")).rejects.toThrow();
    await expect(assertSafePublicUrl("ftp://example.com/file")).rejects.toThrow();
  });
});
