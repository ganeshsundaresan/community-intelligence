import { cookies } from "next/headers";
import { z } from "zod";
import { getDb } from "@/db";
import { auditLogs, platformSettings } from "@/db/schema";
import { ORG_COOKIE, listOrganisations, requireApiUser } from "@/lib/auth";
import { encryptSecret } from "@/lib/crypto";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/http";
import { integrationDisplay, refreshRuntimeConfig } from "@/lib/runtime-config";

const schema = z.object({
  aiProvider: z.string().trim().max(40).optional(),
  aiBaseUrl: z.string().trim().max(500).optional(),
  aiApiKey: z.string().trim().max(500).optional(),
  aiModel: z.string().trim().max(200).optional(),
  aiEmbeddingModel: z.string().trim().max(200).optional(),
  redditClientId: z.string().trim().max(300).optional(),
  redditClientSecret: z.string().trim().max(300).optional(),
  redditUserAgent: z.string().trim().max(300).optional(),
  redditApproved: z.boolean().optional(),
  facebookApproved: z.boolean().optional(),
  smtpHost: z.string().trim().max(300).optional(),
  smtpPort: z.number().int().min(1).max(65535).optional(),
  smtpSecure: z.boolean().optional(),
  smtpUser: z.string().trim().max(300).optional(),
  smtpPass: z.string().trim().max(300).optional(),
  smtpFrom: z.string().trim().max(300).optional(),
});

async function activeOrg(userId: string) {
  const orgs = await listOrganisations(userId);
  if (orgs.length === 0) throw new HttpError(403, "No workspace");
  const jar = await cookies();
  const cookieOrg = jar.get(ORG_COOKIE)?.value;
  return orgs.find((o) => o.id === cookieOrg) ?? orgs[0];
}

export async function GET() {
  try {
    const user = await requireApiUser();
    const org = await activeOrg(user.id);
    return Response.json({
      settings: await integrationDisplay(),
      canManage: ["owner", "admin"].includes(org.role),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const org = await activeOrg(user.id);
    if (!["owner", "admin"].includes(org.role)) {
      throw new HttpError(403, "Only owners and admins can change API keys");
    }
    const input = schema.parse(await readJson<unknown>(request));

    const values: Partial<typeof platformSettings.$inferInsert> = {
      id: "default",
      updatedAt: new Date(),
    };
    const setPlain = <K extends keyof typeof input>(key: K, column: keyof typeof platformSettings.$inferInsert) => {
      if (input[key] !== undefined) {
        (values as Record<string, unknown>)[column as string] = input[key];
      }
    };
    setPlain("aiProvider", "aiProvider");
    setPlain("aiBaseUrl", "aiBaseUrl");
    setPlain("aiModel", "aiModel");
    setPlain("aiEmbeddingModel", "aiEmbeddingModel");
    setPlain("redditUserAgent", "redditUserAgent");
    setPlain("redditApproved", "redditApproved");
    setPlain("facebookApproved", "facebookApproved");
    setPlain("smtpHost", "smtpHost");
    setPlain("smtpPort", "smtpPort");
    setPlain("smtpSecure", "smtpSecure");
    setPlain("smtpFrom", "smtpFrom");

    if (input.aiApiKey) values.aiApiKey = encryptSecret(input.aiApiKey);
    if (input.redditClientId) values.redditClientId = encryptSecret(input.redditClientId);
    if (input.redditClientSecret) {
      values.redditClientSecret = encryptSecret(input.redditClientSecret);
    }
    if (input.smtpUser) values.smtpUser = encryptSecret(input.smtpUser);
    if (input.smtpPass) values.smtpPass = encryptSecret(input.smtpPass);

    await getDb()
      .insert(platformSettings)
      .values(values as typeof platformSettings.$inferInsert)
      .onConflictDoUpdate({
        target: platformSettings.id,
        set: values,
      });

    await getDb().insert(auditLogs).values({
      organisationId: org.id,
      actorType: "user",
      actorId: user.id,
      action: "integrations.update",
      entity: "platform_settings",
      entityId: "default",
      meta: {
        aiKeyChanged: Boolean(input.aiApiKey),
        redditSecretChanged: Boolean(input.redditClientSecret),
        smtpPassChanged: Boolean(input.smtpPass),
      },
    });

    await refreshRuntimeConfig();
    return Response.json({ ok: true, settings: await integrationDisplay() });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return Response.json({ error: error.issues[0]?.message ?? "Invalid settings" }, { status: 400 });
    }
    return errorResponse(error);
  }
}
