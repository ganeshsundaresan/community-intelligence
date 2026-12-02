export type Chunk = { content: string; index: number; tokenCount: number };

/**
 * Structure-aware fixed-size chunking with overlap. Keeps whole paragraphs
 * together where possible so retrieved context reads cleanly.
 */
export function chunkText(
  text: string,
  options: { size?: number; overlap?: number } = {},
): Chunk[] {
  const size = options.size ?? 900;
  const overlap = options.overlap ?? 150;
  const clean = text
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!clean) return [];

  const paragraphs = clean.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = "";

  const push = () => {
    if (current.trim()) chunks.push(current.trim());
  };

  for (const paragraph of paragraphs) {
    if (paragraph.length > size) {
      push();
      current = "";
      let start = 0;
      while (start < paragraph.length) {
        const end = Math.min(start + size, paragraph.length);
        chunks.push(paragraph.slice(start, end).trim());
        if (end === paragraph.length) break;
        start = Math.max(end - overlap, start + 1);
      }
      continue;
    }
    if ((current + "\n\n" + paragraph).length > size) {
      push();
      const tail = current.slice(-overlap);
      current = tail ? `${tail}\n\n${paragraph}` : paragraph;
    } else {
      current = current ? `${current}\n\n${paragraph}` : paragraph;
    }
  }
  push();

  return chunks
    .filter((c) => c.length > 30)
    .map((content, index) => ({
      content,
      index,
      tokenCount: Math.ceil(content.length / 4),
    }));
}
