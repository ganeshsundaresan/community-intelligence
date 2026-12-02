import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { questions } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { errorResponse, HttpError, readJson } from "@/lib/http";
import { answerFromKnowledgeBase } from "@/lib/rag";
import { requireQuestion } from "@/lib/tenant";

const schema = z.object({ style: z.string().max(40).optional(), force: z.boolean().optional() });

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const { question, discussion } = await requireQuestion(id, user.id);
    const input = request.headers.get("content-type")?.includes("application/json")
      ? schema.parse(await readJson<unknown>(request))
      : { style: undefined, force: true };

    if (question.aiAnswer && !input.force) {
      return Response.json({
        answer: question.aiAnswer,
        sources: question.answerSources,
        noReliableAnswer: question.noReliableAnswer,
        cached: true,
      });
    }

    const outcome = await answerFromKnowledgeBase({
      projectId: question.projectId,
      question: question.text,
      style: input.style,
      discussionContext: `${discussion.title}\n${discussion.body}`,
    });

    await getDb()
      .update(questions)
      .set({
        aiAnswer: outcome.answer,
        answerSources: outcome.sources,
        answerEngine: outcome.engine,
        answerModel: outcome.model,
        noReliableAnswer: outcome.noReliableAnswer,
        updatedAt: new Date(),
      })
      .where(eq(questions.id, id));

    return Response.json(outcome);
  } catch (error) {
    if (error instanceof z.ZodError) return Response.json({ error: "Invalid request" }, { status: 400 });
    if (error instanceof HttpError) return errorResponse(error);
    return errorResponse(error);
  }
}
