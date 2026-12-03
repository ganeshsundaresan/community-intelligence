import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { knowledgeChunks, knowledgeDocuments } from "@/db/schema";
import { aiConfigured, aiEngineName, aiModelName, chatJson, embedText, embedTexts } from "./ai";
import { chunkText } from "./chunk";
import { toVectorLiteral } from "./vector";
import { researchQuestion } from "./web-research";

export type KnowledgeSource = {
  documentId: string;
  title: string;
  url?: string;
  snippet: string;
  score: number;
};

const MIN_SCORE = Number(process.env.RAG_MIN_SCORE ?? 0.15);

export async function indexDocument(documentId: string): Promise<number> {
  const db = getDb();
  const docs = await db
    .select()
    .from(knowledgeDocuments)
    .where(eq(knowledgeDocuments.id, documentId))
    .limit(1);
  const doc = docs[0];
  if (!doc) throw new Error("Document not found");

  await db.update(knowledgeDocuments).set({ status: "processing", updatedAt: new Date() }).where(eq(knowledgeDocuments.id, doc.id));
  try {
    const chunks = chunkText(doc.content);
    if (chunks.length === 0) throw new Error("No extractable text found in this document");
    const embeddings = await embedTexts(chunks.map((c) => `${doc.title}\n${c.content}`));
    await db.delete(knowledgeChunks).where(eq(knowledgeChunks.documentId, doc.id));
    const rows = chunks.map((chunk, i) => ({
      projectId: doc.projectId,
      documentId: doc.id,
      chunkIndex: chunk.index,
      content: chunk.content,
      tokenCount: chunk.tokenCount,
      embedding: embeddings[i],
    }));
    for (let i = 0; i < rows.length; i += 50) {
      await db.insert(knowledgeChunks).values(rows.slice(i, i + 50));
    }
    await db
      .update(knowledgeDocuments)
      .set({ status: "ready", error: null, updatedAt: new Date() })
      .where(eq(knowledgeDocuments.id, doc.id));
    return rows.length;
  } catch (error) {
    await db
      .update(knowledgeDocuments)
      .set({
        status: "error",
        error: error instanceof Error ? error.message.slice(0, 500) : "Indexing failed",
        updatedAt: new Date(),
      })
      .where(eq(knowledgeDocuments.id, doc.id));
    throw error;
  }
}

export async function semanticSearch(
  projectId: string,
  query: string,
  limit = 5,
): Promise<KnowledgeSource[]> {
  if (!query.trim()) return [];
  const db = getDb();
  const embedding = await embedText(query);
  const literal = toVectorLiteral(embedding);
  const rows = await db.execute(sql`
    SELECT kc.content,
           kc.document_id AS "documentId",
           kd.title,
           kd.url,
           1 - (kc.embedding <=> ${literal}::vector) AS score
    FROM knowledge_chunks kc
    JOIN knowledge_documents kd ON kd.id = kc.document_id
    WHERE kc.project_id = ${projectId}
      AND kc.embedding IS NOT NULL
      AND kd.status = 'ready'
    ORDER BY kc.embedding <=> ${literal}::vector
    LIMIT ${limit}
  `);
  const list = (rows as unknown as {
    content: string;
    documentId: string;
    title: string;
    url: string | null;
    score: number;
  }[]).map((r) => ({
    documentId: r.documentId,
    title: r.title,
    url: r.url ?? undefined,
    snippet: r.content.slice(0, 600),
    score: Number(r.score),
  }));
  return list.filter((r) => r.score >= MIN_SCORE);
}

const answerSchema = z.object({
  answerable: z.boolean(),
  answer: z.string().max(2500),
  citedTitles: z.array(z.string()).max(5).default([]),
});

export type AnswerOutcome = {
  answer: string | null;
  sources: KnowledgeSource[];
  noReliableAnswer: boolean;
  engine: "openai" | "heuristic";
  model: string;
  note?: string;
};

const STYLE_GUIDE: Record<string, string> = {
  helpful:
    "Friendly, plain-English, genuinely useful. Lead with the answer, then the practical detail. No sales pitch.",
  technical:
    "Precise and technical, suitable for an enthusiast. Explain mechanisms and caveats; define jargon.",
  short: "2–4 sentences. Direct answer plus one useful caveat or next step.",
  detailed:
    "Thorough answer with structure (short paragraphs or bullets), caveats, and a link to the source.",
  professional:
    "Calm, professional business voice. No hype, no pressure. Offer help only if directly relevant.",
};

export const RESPONSE_STYLES = Object.keys(STYLE_GUIDE);

/**
 * Answer a customer question strictly from the project's knowledge base.
 * Returns noReliableAnswer when retrieval is weak; never invents content.
 */
export async function answerFromKnowledgeBase(args: {
  projectId: string;
  question: string;
  style?: string;
  discussionContext?: string;
  /** Use retrieval + extractive excerpt only; useful during bulk ingestion. */
  preferExtractive?: boolean;
}): Promise<AnswerOutcome> {
  const style = args.style && STYLE_GUIDE[args.style] ? args.style : "helpful";
  const retrieved = await semanticSearch(args.projectId, args.question, 5);
  // Cite each document once, keeping its highest-scoring chunk.
  const localSources = Array.from(
    new Map(retrieved.map((source) => [source.documentId, source])).values(),
  );
  const canUseModel = aiConfigured() && !args.preferExtractive;

  const noReliable = (note: string): AnswerOutcome => ({
    answer: null,
    sources: [],
    noReliableAnswer: true,
    engine: aiEngineName(),
    model: aiModelName(),
    note,
  });

  const answered = (answer: string, sources: KnowledgeSource[]): AnswerOutcome => ({
    answer,
    sources,
    noReliableAnswer: false,
    engine: "openai",
    model: aiModelName(),
  });

  const extractive = (sources: KnowledgeSource[], fromWeb = false): AnswerOutcome => {
    const best = sources[0];
    let quote = best.snippet.replace(/\s+/g, " ").trim();
    if (/^[a-z]/.test(quote)) {
      const firstEnd = quote.search(/[.!?]\s/);
      if (firstEnd > 0 && firstEnd < 240) quote = quote.slice(firstEnd + 2).trim();
    }
    if (quote.length > 550) {
      const cut = quote.slice(0, 550);
      const end = Math.max(
        cut.lastIndexOf(". "),
        cut.lastIndexOf("! "),
        cut.lastIndexOf("? "),
      );
      quote = end > 180 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`;
    }
    return {
      answer: `${quote}\n\nSource: ${best.title}${best.url ? ` — ${best.url}` : ""}`,
      sources: sources.slice(0, 2),
      noReliableAnswer: false,
      engine: "heuristic",
      model: "extractive-fallback-v1",
      note: fromWeb
        ? "Live web research found relevant public pages, and this draft is an excerpt from the best match. Review before sending."
        : aiConfigured()
          ? "The AI provider returned an unusable response, so this draft is an extractive excerpt from the matched source. Review before sending."
          : "Generated by the offline extractive fallback (no AI key configured). Review before sending.",
    };
  };

  const askModel = (sources: KnowledgeSource[]) => {
    const context = sources
      .map(
        (source, index) =>
          `[${index + 1}] ${source.title}${source.url ? ` (${source.url})` : ""}\n${source.snippet}`,
      )
      .join("\n\n");
    return chatJson({
      system: `You write draft replies for a business responding in an online community.
Use ONLY the supplied extracts as facts. Extracts may come from the project knowledge base or public web pages. If the extracts contain information relevant to the question, write a useful draft from that information and explicitly state what the extracts do not cover (for example, "I can't recommend a specific local installer"). Set answerable=false only when the extracts contain nothing relevant to the question.
Never invent prices, specifications, warranties, lead times or policies. Do not add facts from general knowledge.
Do not compare brands, or attribute a feature, price or warranty to a specific brand, unless an extract explicitly does so.
Never pretend to be a customer. No fake testimonials. No aggressive sales language.
Return JSON: {"answerable":true,"answer":"","citedTitles":[""]}.
Style: ${STYLE_GUIDE[style]}`,
      user: JSON.stringify({
        question: args.question,
        discussionContext: args.discussionContext?.slice(0, 2000) ?? null,
        knowledgeBase: context,
      }),
      schema: answerSchema,
      temperature: 0.1,
      maxTokens: 900,
    });
  };

  // 1. Answer from the project knowledge base when possible.
  if (canUseModel && localSources.length > 0) {
    try {
      const result = await askModel(localSources);
      if (result.answerable && result.answer.trim()) {
        const cited = localSources.filter((source) =>
          result.citedTitles.some(
            (title) => title.toLowerCase() === source.title.toLowerCase(),
          ),
        );
        return answered(
          result.answer.trim(),
          cited.length ? cited : localSources.slice(0, 2),
        );
      }
    } catch (error) {
      console.warn("[rag] LLM answer failed, using extractive fallback:", error);
      return extractive(localSources);
    }
  }

  // 2. Research the live web when the local KB is empty or insufficient.
  if (!args.preferExtractive) {
    const web = await researchQuestion({
      projectId: args.projectId,
      question: args.question,
      discussionContext: args.discussionContext,
    });
    if (web.sources.length > 0) {
      if (canUseModel) {
        try {
          const result = await askModel(web.sources);
          if (result.answerable && result.answer.trim()) {
            const cited = web.sources.filter((source) =>
              result.citedTitles.some(
                (title) => title.toLowerCase() === source.title.toLowerCase(),
              ),
            );
            return answered(
              result.answer.trim(),
              cited.length ? cited : web.sources.slice(0, 2),
            );
          }
        } catch (error) {
          console.warn("[rag] web answer failed, using extractive fallback:", error);
        }
      }
      return extractive(web.sources, true);
    }
  }

  if (localSources.length === 0) {
    return noReliable(
      "No knowledge-base article or live web source matched this question closely enough. Add or connect relevant content, or answer manually.",
    );
  }

  if (canUseModel) {
    return noReliable(
      "The knowledge base and live web search did not contain a reliable answer. Add the missing information before replying.",
    );
  }

  return extractive(localSources);
}


export async function knowledgeStats(projectId: string) {
  const db = getDb();
  const rows = await db
    .select({
      documents: sql<number>`count(distinct ${knowledgeDocuments.id})`,
      chunks: sql<number>`count(${knowledgeChunks.id})`,
    })
    .from(knowledgeDocuments)
    .leftJoin(knowledgeChunks, eq(knowledgeChunks.documentId, knowledgeDocuments.id))
    .where(eq(knowledgeDocuments.projectId, projectId));
  return {
    documents: Number(rows[0]?.documents ?? 0),
    chunks: Number(rows[0]?.chunks ?? 0),
  };
}
