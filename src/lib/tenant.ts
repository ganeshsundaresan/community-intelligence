import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  competitors,
  discussions,
  knowledgeDocuments,
  opportunities,
  organisationMembers,
  projects,
  questions,
  reports,
  sources,
  suggestedResponses,
} from "@/db/schema";
import { HttpError } from "./http";

/** Verify the signed-in user belongs to the organisation that owns a project. */
export async function requireProjectAccess(projectId: string, userId: string) {
  const rows = await getDb()
    .select({
      projectId: projects.id,
      organisationId: projects.organisationId,
      isDemo: projects.isDemo,
      role: organisationMembers.role,
    })
    .from(projects)
    .innerJoin(
      organisationMembers,
      and(
        eq(organisationMembers.organisationId, projects.organisationId),
        eq(organisationMembers.userId, userId),
      ),
    )
    .where(eq(projects.id, projectId))
    .limit(1);
  const row = rows[0];
  if (!row) throw new HttpError(403, "You do not have access to this project");
  return row;
}

export async function requireSource(sourceId: string, userId: string) {
  const rows = await getDb()
    .select({ source: sources, projectId: projects.id, organisationId: projects.organisationId })
    .from(sources)
    .innerJoin(projects, eq(projects.id, sources.projectId))
    .innerJoin(
      organisationMembers,
      and(
        eq(organisationMembers.organisationId, projects.organisationId),
        eq(organisationMembers.userId, userId),
      ),
    )
    .where(eq(sources.id, sourceId))
    .limit(1);
  if (!rows[0]) throw new HttpError(403, "Source not found");
  return rows[0];
}

export async function requireQuestion(questionId: string, userId: string) {
  const rows = await getDb()
    .select({
      question: questions,
      discussion: discussions,
      projectId: projects.id,
      organisationId: projects.organisationId,
    })
    .from(questions)
    .innerJoin(discussions, eq(discussions.id, questions.discussionId))
    .innerJoin(projects, eq(projects.id, questions.projectId))
    .innerJoin(
      organisationMembers,
      and(
        eq(organisationMembers.organisationId, projects.organisationId),
        eq(organisationMembers.userId, userId),
      ),
    )
    .where(eq(questions.id, questionId))
    .limit(1);
  if (!rows[0]) throw new HttpError(403, "Question not found");
  return rows[0];
}

export async function requireDiscussion(discussionId: string, userId: string) {
  const rows = await getDb()
    .select({ discussion: discussions, projectId: projects.id, organisationId: projects.organisationId })
    .from(discussions)
    .innerJoin(projects, eq(projects.id, discussions.projectId))
    .innerJoin(
      organisationMembers,
      and(
        eq(organisationMembers.organisationId, projects.organisationId),
        eq(organisationMembers.userId, userId),
      ),
    )
    .where(eq(discussions.id, discussionId))
    .limit(1);
  if (!rows[0]) throw new HttpError(403, "Discussion not found");
  return rows[0];
}

export async function requireOpportunity(opportunityId: string, userId: string) {
  const rows = await getDb()
    .select({ opportunity: opportunities, projectId: projects.id, organisationId: projects.organisationId })
    .from(opportunities)
    .innerJoin(projects, eq(projects.id, opportunities.projectId))
    .innerJoin(
      organisationMembers,
      and(
        eq(organisationMembers.organisationId, projects.organisationId),
        eq(organisationMembers.userId, userId),
      ),
    )
    .where(eq(opportunities.id, opportunityId))
    .limit(1);
  if (!rows[0]) throw new HttpError(403, "Opportunity not found");
  return rows[0];
}

export async function requireResponse(responseId: string, userId: string) {
  const rows = await getDb()
    .select({ response: suggestedResponses, projectId: projects.id, organisationId: projects.organisationId })
    .from(suggestedResponses)
    .innerJoin(projects, eq(projects.id, suggestedResponses.projectId))
    .innerJoin(
      organisationMembers,
      and(
        eq(organisationMembers.organisationId, projects.organisationId),
        eq(organisationMembers.userId, userId),
      ),
    )
    .where(eq(suggestedResponses.id, responseId))
    .limit(1);
  if (!rows[0]) throw new HttpError(403, "Response not found");
  return rows[0];
}

export async function requireKnowledgeDocument(documentId: string, userId: string) {
  const rows = await getDb()
    .select({ document: knowledgeDocuments, projectId: projects.id, organisationId: projects.organisationId })
    .from(knowledgeDocuments)
    .innerJoin(projects, eq(projects.id, knowledgeDocuments.projectId))
    .innerJoin(
      organisationMembers,
      and(
        eq(organisationMembers.organisationId, projects.organisationId),
        eq(organisationMembers.userId, userId),
      ),
    )
    .where(eq(knowledgeDocuments.id, documentId))
    .limit(1);
  if (!rows[0]) throw new HttpError(403, "Document not found");
  return rows[0];
}

export async function requireCompetitor(competitorId: string, userId: string) {
  const rows = await getDb()
    .select({ competitor: competitors, projectId: projects.id, organisationId: projects.organisationId })
    .from(competitors)
    .innerJoin(projects, eq(projects.id, competitors.projectId))
    .innerJoin(
      organisationMembers,
      and(
        eq(organisationMembers.organisationId, projects.organisationId),
        eq(organisationMembers.userId, userId),
      ),
    )
    .where(eq(competitors.id, competitorId))
    .limit(1);
  if (!rows[0]) throw new HttpError(403, "Competitor not found");
  return rows[0];
}

export async function requireReport(reportId: string, userId: string) {
  const rows = await getDb()
    .select({ report: reports, projectId: projects.id, organisationId: projects.organisationId })
    .from(reports)
    .innerJoin(projects, eq(projects.id, reports.projectId))
    .innerJoin(
      organisationMembers,
      and(
        eq(organisationMembers.organisationId, projects.organisationId),
        eq(organisationMembers.userId, userId),
      ),
    )
    .where(eq(reports.id, reportId))
    .limit(1);
  if (!rows[0]) throw new HttpError(403, "Report not found");
  return rows[0];
}
