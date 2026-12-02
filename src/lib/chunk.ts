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
        let end = Math.min(start + size, paragraph.length);
        if (end < paragraph.length) {
          const space = paragraph.lastIndexOf(" ", end);
          if (space > start + Math.floor(size * 0.6)) end = space;
        }
        chunks.push(paragraph.slice(start, end).trim());
        if (end === paragraph.length) break;
        let next = Math.max(end - overlap, start + 1);
        const nextSpace = paragraph.indexOf(" ", next);
        if (nextSpace !== -1 && nextSpace < end) next = nextSpace + 1;
        start = next;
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
