/**
 * Deterministic offline embedding: signed feature hashing of word unigrams,
 * bigrams and character trigrams into 1536 dimensions, L2 normalised.
 *
 * It keeps the full product functional without an API key (demo mode) and is
 * good enough for lexical clustering. With an API key, real embeddings are used.
 */
export const EMBEDDING_DIMENSIONS = 1536;

const STOP_WORDS = new Set(
  "the a an and or but if then than that this these those is are was were be been being of to in on for with at by from as it its i you we they he she my our your their me us them do does did can could should would will just about into over after before out up down not no yes so very really".split(
    " ",
  ),
);

function hash32(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function addFeature(vec: Float64Array, feature: string, weight: number) {
  const h = hash32(feature);
  const index = h % EMBEDDING_DIMENSIONS;
  const sign = (h >>> 31) & 1 ? -1 : 1;
  vec[index] += sign * weight;
}

export function localEmbedding(text: string): number[] {
  const clean = text.toLowerCase().replace(/[^a-z0-9£%.\s-]/g, " ");
  const words = clean.split(/\s+/).filter((w) => w.length > 1 && !STOP_WORDS.has(w));
  const vec = new Float64Array(EMBEDDING_DIMENSIONS);
  const counts = new Map<string, number>();
  for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
  for (const [word, count] of counts) {
    addFeature(vec, `w:${word}`, 1 + Math.log(count));
  }
  for (let i = 0; i < words.length - 1; i++) {
    addFeature(vec, `b:${words[i]}_${words[i + 1]}`, 0.7);
  }
  for (const word of counts.keys()) {
    if (word.length < 4) continue;
    const padded = `#${word}#`;
    for (let i = 0; i < padded.length - 2; i++) {
      addFeature(vec, `c:${padded.slice(i, i + 3)}`, 0.25);
    }
  }
  return l2Normalise(Array.from(vec));
}

export function l2Normalise(vec: number[]): number[] {
  let sum = 0;
  for (const v of vec) sum += v * v;
  const norm = Math.sqrt(sum);
  if (norm === 0) return vec;
  return vec.map((v) => v / norm);
}

export function cosine(a: number[], b: number[]): number {
  if (!a.length || !b.length) return 0;
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/** pgvector literal for raw SQL comparisons. */
export function toVectorLiteral(vec: number[]): string {
  return `[${vec.join(",")}]`;
}
