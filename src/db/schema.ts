import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/* ------------------------------------------------------------------ */
/* pgvector                                                             */
/* ------------------------------------------------------------------ */

export const vector = customType<{
  data: number[];
  driverData: string;
  notNull: false;
  default: false;
}>({
  dataType() {
    return "vector(1536)";
  },
  toDriver(value: number[]) {
    return `[${value.join(",")}]`;
  },
  fromDriver(value: unknown) {
    if (Array.isArray(value)) return value as number[];
    if (typeof value === "string") {
      try {
        return JSON.parse(value) as number[];
      } catch {
        return [];
      }
    }
    return [];
  },
});

/* ------------------------------------------------------------------ */
/* Enums                                                               */
/* ------------------------------------------------------------------ */

export const memberRole = pgEnum("member_role", ["owner", "admin", "member"]);
export const sourceType = pgEnum("source_type", [
  "reddit",
  "reddit_rss",
  "reddit_archive",
  "rss",
  "forum",
  "facebook",
  "import",
  "website",
]);
export const sourceStatus = pgEnum("source_status", [
  "connected",
  "needs_credentials",
  "needs_approval",
  "error",
  "paused",
]);
export const sentimentEnum = pgEnum("sentiment", [
  "positive",
  "neutral",
  "negative",
  "mixed",
]);
export const priorityEnum = pgEnum("priority", ["high", "medium", "low"]);
export const questionStatus = pgEnum("question_status", [
  "new",
  "reviewed",
  "answered",
  "archived",
]);
export const opportunityLevel = pgEnum("opportunity_level", [
  "high",
  "medium",
  "low",
]);
export const opportunityStatus = pgEnum("opportunity_status", [
  "new",
  "actioned",
  "dismissed",
]);
export const responseStatus = pgEnum("response_status", [
  "draft",
  "approved",
  "rejected",
]);
export const documentStatus = pgEnum("document_status", [
  "pending",
  "processing",
  "ready",
  "error",
]);
export const reportType = pgEnum("report_type", ["daily", "weekly", "monthly"]);
export const jobStatus = pgEnum("job_status", [
  "queued",
  "running",
  "done",
  "failed",
]);

/* ------------------------------------------------------------------ */
/* Tenancy & auth                                                      */
/* ------------------------------------------------------------------ */

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("users_email_idx").on(t.email)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("sessions_token_idx").on(t.tokenHash),
    index("sessions_user_idx").on(t.userId),
  ],
);

export const organisations = pgTable(
  "organisations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    plan: text("plan").notNull().default("starter"),
    notificationEmail: text("notification_email"),
    retentionDays: integer("retention_days").notNull().default(365),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("organisations_slug_idx").on(t.slug)],
);

export const organisationMembers = pgTable(
  "organisation_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: memberRole("role").notNull().default("member"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("org_members_unique_idx").on(t.organisationId, t.userId),
    index("org_members_user_idx").on(t.userId),
  ],
);

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    industry: text("industry").notNull().default("solar"),
    description: text("description"),
    keywords: text("keywords").array().notNull().default([]),
    categories: jsonb("categories").$type<string[]>().notNull().default([]),
    isDemo: boolean("is_demo").notNull().default(false),
    notificationPrefs: jsonb("notification_prefs")
      .$type<Record<string, boolean>>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("projects_org_idx").on(t.organisationId)],
);

/* ------------------------------------------------------------------ */
/* Sources & monitoring                                                */
/* ------------------------------------------------------------------ */

export const sources = pgTable(
  "sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    type: sourceType("type").notNull(),
    name: text("name").notNull(),
    url: text("url"),
    config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
    keywords: text("keywords").array().notNull().default([]),
    enabled: boolean("enabled").notNull().default(true),
    frequencyMinutes: integer("frequency_minutes").notNull().default(60),
    status: sourceStatus("status").notNull().default("connected"),
    statusDetail: text("status_detail"),
    compliance: text("compliance"),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sources_project_idx").on(t.projectId)],
);

export const sourceRuns = pgTable(
  "source_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("running"),
    itemsFetched: integer("items_fetched").notNull().default(0),
    itemsNew: integer("items_new").notNull().default(0),
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("source_runs_source_idx").on(t.sourceId, t.startedAt)],
);

export const discussions = pgTable(
  "discussions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    url: text("url").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    author: text("author"),
    community: text("community"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
    contentHash: text("content_hash").notNull(),
    // AI fields
    analysedAt: timestamp("analysed_at", { withTimezone: true }),
    aiEngine: text("ai_engine"),
    category: text("category"),
    topics: text("topics").array().notNull().default([]),
    sentiment: sentimentEnum("sentiment"),
    sentimentScore: real("sentiment_score"),
    urgency: priorityEnum("urgency"),
    relevance: real("relevance"),
    purchaseIntent: real("purchase_intent"),
    opportunityScore: integer("opportunity_score"),
    summary: text("summary"),
    recommendedAction: text("recommended_action"),
    isQuestion: boolean("is_question").notNull().default(false),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
  },
  (t) => [
    uniqueIndex("discussions_external_idx").on(t.sourceId, t.externalId),
    index("discussions_project_idx").on(t.projectId, t.publishedAt),
    index("discussions_analysis_idx").on(t.projectId, t.analysedAt),
  ],
);

export const comments = pgTable(
  "comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    discussionId: uuid("discussion_id")
      .notNull()
      .references(() => discussions.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    body: text("body").notNull(),
    author: text("author"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    sentiment: sentimentEnum("sentiment"),
    isQuestion: boolean("is_question").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("comments_external_idx").on(t.discussionId, t.externalId),
    index("comments_project_idx").on(t.projectId),
  ],
);

export const questionClusters = pgTable(
  "question_clusters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    canonicalQuestion: text("canonical_question").notNull(),
    category: text("category"),
    count: integer("count").notNull().default(1),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    trendScore: real("trend_score").notNull().default(0),
    embedding: vector("embedding"),
  },
  (t) => [index("question_clusters_project_idx").on(t.projectId)],
);

export const questions = pgTable(
  "questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    discussionId: uuid("discussion_id")
      .notNull()
      .references(() => discussions.id, { onDelete: "cascade" }),
    commentId: uuid("comment_id").references(() => comments.id, {
      onDelete: "set null",
    }),
    text: text("text").notNull(),
    normalised: text("normalised").notNull(),
    category: text("category"),
    topic: text("topic"),
    priority: priorityEnum("priority").notNull().default("medium"),
    status: questionStatus("status").notNull().default("new"),
    aiAnswer: text("ai_answer"),
    answerSources: jsonb("answer_sources")
      .$type<{ documentId: string; title: string; url?: string; snippet: string; score: number }[]>()
      .notNull()
      .default([]),
    answerEngine: text("answer_engine"),
    answerModel: text("answer_model"),
    noReliableAnswer: boolean("no_reliable_answer").notNull().default(false),
    clusterId: uuid("cluster_id").references(() => questionClusters.id, {
      onDelete: "set null",
    }),
    embedding: vector("embedding"),
    detectedAt: timestamp("detected_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("questions_project_idx").on(t.projectId, t.detectedAt),
    index("questions_cluster_idx").on(t.clusterId),
    index("questions_status_idx").on(t.projectId, t.status),
  ],
);

export const aiClassifications = pgTable(
  "ai_classifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    discussionId: uuid("discussion_id")
      .notNull()
      .references(() => discussions.id, { onDelete: "cascade" }),
    engine: text("engine").notNull(),
    model: text("model"),
    output: jsonb("output").$type<Record<string, unknown>>().notNull(),
    inputHash: text("input_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ai_classifications_discussion_idx").on(t.discussionId)],
);

export const opportunities = pgTable(
  "opportunities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    discussionId: uuid("discussion_id")
      .notNull()
      .references(() => discussions.id, { onDelete: "cascade" }),
    level: opportunityLevel("level").notNull(),
    score: integer("score").notNull(),
    reasons: jsonb("reasons").$type<string[]>().notNull().default([]),
    product: text("product"),
    nextAction: text("next_action"),
    status: opportunityStatus("status").notNull().default("new"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("opportunities_discussion_idx").on(t.discussionId),
    index("opportunities_project_idx").on(t.projectId, t.score),
  ],
);

export const competitors = pgTable(
  "competitors",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    aliases: text("aliases").array().notNull().default([]),
    website: text("website"),
    isAuto: boolean("is_auto").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("competitors_project_idx").on(t.projectId)],
);

export const competitorMentions = pgTable(
  "competitor_mentions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    competitorId: uuid("competitor_id")
      .notNull()
      .references(() => competitors.id, { onDelete: "cascade" }),
    discussionId: uuid("discussion_id")
      .notNull()
      .references(() => discussions.id, { onDelete: "cascade" }),
    sentiment: sentimentEnum("sentiment").notNull().default("neutral"),
    context: text("context").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("competitor_mentions_unique_idx").on(t.competitorId, t.discussionId),
    index("competitor_mentions_project_idx").on(t.projectId, t.createdAt),
  ],
);

/* ------------------------------------------------------------------ */
/* Knowledge base                                                     */
/* ------------------------------------------------------------------ */

export const knowledgeDocuments = pgTable(
  "knowledge_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    sourceType: text("source_type").notNull().default("manual"),
    url: text("url"),
    storageKey: text("storage_key"),
    mimeType: text("mime_type"),
    content: text("content").notNull().default(""),
    status: documentStatus("status").notNull().default("pending"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("knowledge_docs_project_idx").on(t.projectId, t.createdAt)],
);

export const knowledgeChunks = pgTable(
  "knowledge_chunks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    documentId: uuid("document_id")
      .notNull()
      .references(() => knowledgeDocuments.id, { onDelete: "cascade" }),
    chunkIndex: integer("chunk_index").notNull(),
    content: text("content").notNull(),
    tokenCount: integer("token_count").notNull().default(0),
    embedding: vector("embedding"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("knowledge_chunks_doc_idx").on(t.documentId),
    index("knowledge_chunks_project_idx").on(t.projectId),
  ],
);

/* ------------------------------------------------------------------ */
/* Responses, reports, notifications, audit                           */
/* ------------------------------------------------------------------ */

export const suggestedResponses = pgTable(
  "suggested_responses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    discussionId: uuid("discussion_id").references(() => discussions.id, {
      onDelete: "cascade",
    }),
    questionId: uuid("question_id").references(() => questions.id, {
      onDelete: "set null",
    }),
    style: text("style").notNull().default("helpful"),
    content: text("content").notNull(),
    sources: jsonb("sources")
      .$type<{ title: string; url?: string; snippet?: string }[]>()
      .notNull()
      .default([]),
    engine: text("engine").notNull().default("heuristic"),
    status: responseStatus("status").notNull().default("draft"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  },
  (t) => [index("responses_project_idx").on(t.projectId, t.createdAt)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, {
      onDelete: "cascade",
    }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    link: text("link"),
    dedupeKey: text("dedupe_key").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    emailedAt: timestamp("emailed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("notifications_dedupe_idx").on(t.dedupeKey),
    index("notifications_org_idx").on(t.organisationId, t.createdAt),
  ],
);

export const reports = pgTable(
  "reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    type: reportType("type").notNull(),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
    summary: text("summary").notNull().default(""),
    content: jsonb("content").$type<Record<string, unknown>>().notNull(),
    engine: text("engine").notNull().default("heuristic"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("reports_project_idx").on(t.projectId, t.createdAt)],
);

export const integrationLogs = pgTable(
  "integration_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    sourceId: uuid("source_id").references(() => sources.id, {
      onDelete: "cascade",
    }),
    level: text("level").notNull().default("info"),
    message: text("message").notNull(),
    meta: jsonb("meta").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("integration_logs_org_idx").on(t.organisationId, t.createdAt)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organisationId: uuid("organisation_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    actorType: text("actor_type").notNull().default("user"),
    actorId: text("actor_id"),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    meta: jsonb("meta").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_logs_org_idx").on(t.organisationId, t.createdAt)],
);

export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    status: jobStatus("status").notNull().default("queued"),
    runAt: timestamp("run_at", { withTimezone: true }).notNull().defaultNow(),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(3),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("jobs_poll_idx").on(t.status, t.runAt),
    index("jobs_dedupe_idx").on(t.type, t.status),
  ],
);

/**
 * Deployment-level integration credentials, edited in Settings.
 * Secrets are AES-GCM encrypted before they reach this table. This is for a
 * single-business deployment; per-organisation keys would be the next step for
 * a large multi-tenant SaaS.
 */
export const platformSettings = pgTable("platform_settings", {
  id: text("id").primaryKey().default("default"),
  aiProvider: text("ai_provider"),
  aiBaseUrl: text("ai_base_url"),
  aiApiKey: text("ai_api_key"),
  aiModel: text("ai_model"),
  aiEmbeddingModel: text("ai_embedding_model"),
  redditClientId: text("reddit_client_id"),
  redditClientSecret: text("reddit_client_secret"),
  redditUserAgent: text("reddit_user_agent"),
  redditAccessToken: text("reddit_access_token"),
  redditRefreshToken: text("reddit_refresh_token"),
  redditTokenExpiresAt: timestamp("reddit_token_expires_at", { withTimezone: true }),
  redditUsername: text("reddit_username"),
  redditApproved: boolean("reddit_approved").notNull().default(false),
  facebookApproved: boolean("facebook_approved").notNull().default(false),
  smtpHost: text("smtp_host"),
  smtpPort: integer("smtp_port"),
  smtpSecure: boolean("smtp_secure").notNull().default(false),
  smtpUser: text("smtp_user"),
  smtpPass: text("smtp_pass"),
  smtpFrom: text("smtp_from"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
