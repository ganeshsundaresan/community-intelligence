import { describe, expect, it } from "vitest";
import { parseFeed } from "./rss";
import { hashPassword, hashToken, slugify, verifyPassword } from "../crypto";

const RSS = `<?xml version="1.0"?>
<rss version="2.0"><channel>
<title>Solar News</title>
<item>
  <title>Battery prices fall</title>
  <link>https://example.com/battery-prices</link>
  <description><![CDATA[<p>Home battery <b>prices</b> fell this quarter.</p>]]></description>
  <pubDate>Wed, 02 Dec 2026 09:00:00 GMT</pubDate>
  <guid>post-1</guid>
  <dc:creator>Editor</dc:creator>
</item>
</channel></rss>`;

const ATOM = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<title>Solar Blog</title>
<entry>
  <title>SEG explained</title>
  <link rel="alternate" href="https://example.com/seg" />
  <summary>How export tariffs work.</summary>
  <updated>2026-12-01T10:00:00Z</updated>
  <id>urn:seg</id>
  <author><name>Jo</name></author>
</entry>
</feed>`;

describe("feed parsing", () => {
  it("parses RSS items and strips HTML", async () => {
    const items = await parseFeed(RSS, "https://example.com/feed.xml");
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("Battery prices fall");
    expect(items[0].body).toBe("Home battery prices fell this quarter.");
    expect(items[0].externalId).toBe("post-1");
    expect(items[0].community).toBe("Solar News");
  });

  it("parses Atom entries", async () => {
    const items = await parseFeed(ATOM, "https://example.com/atom.xml");
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe("https://example.com/seg");
    expect(items[0].author).toBe("Jo");
  });
});

describe("auth crypto", () => {
  it("hashes and verifies passwords without storing the plaintext", async () => {
    const hash = await hashPassword("correct horse battery staple");
    expect(hash).toMatch(/^scrypt\$/);
    expect(hash).not.toContain("correct horse");
    await expect(verifyPassword("correct horse battery staple", hash)).resolves.toBe(true);
    await expect(verifyPassword("wrong password", hash)).resolves.toBe(false);
  });

  it("rejects malformed hashes", async () => {
    await expect(verifyPassword("x", "nope")).resolves.toBe(false);
  });

  it("hashes session tokens deterministically and slugifies names", () => {
    expect(hashToken("abc")).toBe(hashToken("abc"));
    expect(hashToken("abc")).not.toBe(hashToken("abd"));
    expect(slugify("Acme Solar & Storage!")).toBe("acme-solar-storage");
  });
});
