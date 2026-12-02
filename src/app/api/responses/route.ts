import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { auditLogs, questions, suggestedResponses } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/http";
import { answerFromKnowledgeBase, RESPONSE_STYLES } from "@/lib/rag";
import { requireProjectAccess, requireDiscussion, requireQuestion } from "@/lib/tenant";

const schema = z.object({
  questionId: z.string().uuid().optional(),
  discussionId: z.string().uuid().optional(),
  style: z.enum(["helpful", "technical", "short", "detailed", "professional"]).optional().default("helpful"),
});

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    const projectId = new URL(request.url).searchParams.get("projectId");
    if (!projectId) return Response.json({ error: "projectId is required" }, { status: 400 });
    await requireProjectAccess(projectId, user.id);
    const rows = await getDb()
      .select()
      .from(suggestedResponses)
      .where(eq(suggestedResponses.projectId, projectId))
      .orderBy(desc(suggestedResponses.createdAt))
      .limit(100);
    return Response.json({ responses: rows });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const input = schema.parse(await readJson<unknown>(request));
    if (!input.questionId && !input.discussionId) {
      throw new HttpError(400, "Choose a question or discussion to reply to");
    }
    if (!RESPONSE_STYLES.includes(input.style)) throw new HttpError(400, "Unknown response style");

    let projectId: string;
    let organisationId: string;
    let discussionId: string;
    let questionId: string | null = null;
    let questionText: string;
    let context: string;
    let cached: { answer: string; sources: typeof suggestedResponses.$inferInsert["sources"]; engine: string } | null = null;

    if (input.questionId) {
      const data = await requireQuestion(input.questionId, user.id);
      projectId = data.projectId;
      organisationId = data.organisationId;
      discussionId = data.discussion.id;
      questionId = data.question.id;
      questionText = data.question.text;
      context = `${data.discussion.title}\n${data.discussion.body}`;
      if (
        data.question.aiAnswer &&
        !data.question.noReliableAnswer &&
        input.style === "helpful"
      ) {
        cached = {
          answer: data.question.aiAnswer,
          sources: data.question.answerSources,
          engine: data.question.answerEngine ?? "heuristic",
        };
      }
    } else {
      const data = await requireDiscussion(input.discussionId!, user.id);
      projectId = data.projectId;
      organisationId = data.organisationId;
      discussionId = data.discussion.id;
      const existing = await getDb()
        .select({ text: questions.text })
        .from(questions)
        .where(and(eq(questions.discussionId, discussionId), eq(questions.projectId, projectId)))
        .orderBy(desc(questions.priority))
        .limit(1);
      questionText = existing[0]?.text ?? data.discussion.title;
      context = `${data.discussion.title}\n${data.discussion.body}`;
    }

    const outcome = cached
      ? {
          answer: cached.answer,
          sources: cached.sources,
          noReliableAnswer: false,
          engine: cached.engine,
          model: "stored-answer",
        }
      : await answerFromKnowledgeBase({
          projectId,
          question: questionText,
          style: input.style,
          discussionContext: context,
        });
    if (!outcome.answer) {
      return Response.json(
        {
          error:
            "note" in outcome && outcome.note
              ? outcome.note
              : "No reliable knowledge-base answer exists for this thread. Add the relevant content before drafting.",
          noReliableAnswer: true,
        },
        { status: 422 },
      );
    }

    const inserted = await getDb()
      .insert(suggestedResponses)
      .values({
        projectId,
        discussionId,
        questionId,
        style: input.style,
        content: outcome.answer,
        sources: outcome.sources,
        engine: outcome.engine === "openai" ? "openai" : "heuristic",
        status: "draft",
      })
      .returning({ id: suggestedResponses.id });

    await getDb().insert(auditLogs).values({
      organisationId,
      actorType: "user",
      actorId: user.id,
      action: "response.generate",
      entity: "suggested_response",
      entityId: inserted[0].id,
      meta: { engine: outcome.engine, style: input.style },
    });

    return Response.json({ id: inserted[0].id, ...outcome }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) return Response.json({ error: "Invalid request" }, { status: 400 });
    return errorResponse(error);
  }
}
