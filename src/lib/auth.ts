import "server-only";

import { and, asc, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import {
  organisationMembers,
  organisations,
  projects,
  sessions,
  users,
} from "@/db/schema";
import { hashToken, newSessionToken } from "./crypto";
import { HttpError } from "./http";

export const SESSION_COOKIE = "ci_session";
export const ORG_COOKIE = "ci_org";
export const PROJECT_COOKIE = "ci_project";
const SESSION_DAYS = 30;

export type AuthUser = {
  id: string;
  email: string;
  name: string;
};

export async function createSession(userId: string) {
  const token = newSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  const db = getDb();
  await db.insert(sessions).values({ userId, tokenHash: hashToken(token), expiresAt });
  const jar = await cookies();
  const isHttps =
    (process.env.APP_URL ?? "").startsWith("https://") ||
    Boolean(process.env.RAILWAY_PUBLIC_DOMAIN);
  const secure =
    process.env.COOKIE_SECURE === "true" ||
    (process.env.COOKIE_SECURE !== "false" && isHttps);
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    await getDb().delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
  }
  jar.delete(SESSION_COOKIE);
  jar.delete(ORG_COOKIE);
  jar.delete(PROJECT_COOKIE);
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = getDb();
  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      expiresAt: sessions.expiresAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.tokenHash, hashToken(token)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  if (row.expiresAt.getTime() < Date.now()) {
    await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
    return null;
  }
  return { id: row.id, email: row.email, name: row.name };
}

export async function requireApiUser(): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Not signed in");
  return user;
}

export async function requireUser(): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export type OrganisationSummary = {
  id: string;
  name: string;
  slug: string;
  role: "owner" | "admin" | "member";
  notificationEmail: string | null;
  retentionDays: number;
  plan: string;
};

export async function listOrganisations(userId: string): Promise<OrganisationSummary[]> {
  return getDb()
    .select({
      id: organisations.id,
      name: organisations.name,
      slug: organisations.slug,
      role: organisationMembers.role,
      notificationEmail: organisations.notificationEmail,
      retentionDays: organisations.retentionDays,
      plan: organisations.plan,
    })
    .from(organisationMembers)
    .innerJoin(organisations, eq(organisations.id, organisationMembers.organisationId))
    .where(eq(organisationMembers.userId, userId))
    .orderBy(asc(organisations.createdAt));
}

export async function requireMembership(
  organisationId: string,
  userId: string,
  allowed?: ("owner" | "admin" | "member")[],
): Promise<OrganisationSummary> {
  const orgs = await listOrganisations(userId);
  const org = orgs.find((o) => o.id === organisationId);
  if (!org) throw new HttpError(403, "You do not have access to this workspace");
  if (allowed && !allowed.includes(org.role)) {
    throw new HttpError(403, "Your role does not allow this action");
  }
  return org;
}

export type ProjectContext = {
  user: AuthUser;
  organisation: OrganisationSummary;
  project: {
    id: string;
    name: string;
    industry: string;
    isDemo: boolean;
    keywords: string[];
    categories: string[];
  };
};

export async function requireProject(
  projectId: string,
  userId: string,
): Promise<ProjectContext> {
  const db = getDb();
  const rows = await db
    .select({
      projectId: projects.id,
      projectName: projects.name,
      industry: projects.industry,
      isDemo: projects.isDemo,
      keywords: projects.keywords,
      categories: projects.categories,
      orgId: organisations.id,
      orgName: organisations.name,
      orgSlug: organisations.slug,
      role: organisationMembers.role,
      notificationEmail: organisations.notificationEmail,
      retentionDays: organisations.retentionDays,
      plan: organisations.plan,
      userId: users.id,
      email: users.email,
      userName: users.name,
    })
    .from(projects)
    .innerJoin(organisations, eq(organisations.id, projects.organisationId))
    .innerJoin(
      organisationMembers,
      and(
        eq(organisationMembers.organisationId, organisations.id),
        eq(organisationMembers.userId, userId),
      ),
    )
    .innerJoin(users, eq(users.id, organisationMembers.userId))
    .where(eq(projects.id, projectId))
    .limit(1);
  const row = rows[0];
  if (!row) throw new HttpError(403, "You do not have access to this project");
  return {
    user: { id: row.userId, email: row.email, name: row.userName },
    organisation: {
      id: row.orgId,
      name: row.orgName,
      slug: row.orgSlug,
      role: row.role,
      notificationEmail: row.notificationEmail,
      retentionDays: row.retentionDays,
      plan: row.plan,
    },
    project: {
      id: row.projectId,
      name: row.projectName,
      industry: row.industry,
      isDemo: row.isDemo,
      keywords: row.keywords,
      categories: row.categories,
    },
  };
}

export type Workspace = {
  user: AuthUser;
  organisation: OrganisationSummary;
  organisations: OrganisationSummary[];
  projects: {
    id: string;
    name: string;
    industry: string;
    isDemo: boolean;
  }[];
  project: {
    id: string;
    name: string;
    industry: string;
    isDemo: boolean;
    keywords: string[];
    categories: string[];
  } | null;
};

/** Resolve the signed-in user's active workspace + project for pages. */
export async function getWorkspace(): Promise<Workspace> {
  const user = await requireUser();
  const orgs = await listOrganisations(user.id);
  if (orgs.length === 0) redirect("/onboarding");

  const jar = await cookies();
  const cookieOrg = jar.get(ORG_COOKIE)?.value;
  const organisation = orgs.find((o) => o.id === cookieOrg) ?? orgs[0];

  const rows = await getDb()
    .select({
      id: projects.id,
      name: projects.name,
      industry: projects.industry,
      isDemo: projects.isDemo,
      keywords: projects.keywords,
      categories: projects.categories,
    })
    .from(projects)
    .where(eq(projects.organisationId, organisation.id))
    .orderBy(asc(projects.createdAt));

  return {
    user,
    organisation,
    organisations: orgs,
    projects: rows.map((p) => ({
      id: p.id,
      name: p.name,
      industry: p.industry,
      isDemo: p.isDemo,
    })),
    project: (() => {
      const cookieProject = jar.get(PROJECT_COOKIE)?.value;
      const chosen = rows.find((p) => p.id === cookieProject) ?? rows[0];
      return chosen
        ? {
            id: chosen.id,
            name: chosen.name,
            industry: chosen.industry,
            isDemo: chosen.isDemo,
            keywords: chosen.keywords,
            categories: chosen.categories,
          }
        : null;
    })(),
  };
}
