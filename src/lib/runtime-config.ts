import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { platformSettings } from "@/db/schema";
import { decryptSecret, maskSecret } from "./crypto";

export type RuntimeIntegrations = {
  ai: {
    provider?: string;
    baseUrl?: string;
    apiKey?: string;
    model?: string;
    embeddingModel?: string;
  };
  reddit: {
    clientId?: string;
    clientSecret?: string;
    userAgent?: string;
    accessToken?: string;
    refreshToken?: string;
    tokenExpiresAt?: number;
    username?: string;
    approved: boolean;
  };
  facebook: { approved: boolean };
  smtp: {
    host?: string;
    port?: number;
    secure?: boolean;
    user?: string;
    pass?: string;
    from?: string;
  };
};

const EMPTY: RuntimeIntegrations = {
  ai: {},
  reddit: { approved: false },
  facebook: { approved: false },
  smtp: {},
};

let cache: RuntimeIntegrations = EMPTY;
let loaded = false;

export function getIntegrations(): RuntimeIntegrations {
  return cache;
}

export async function refreshRuntimeConfig(): Promise<RuntimeIntegrations> {
  try {
    const rows = await getDb()
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.id, "default"))
      .limit(1);
    const row = rows[0];
    if (!row) {
      cache = EMPTY;
      loaded = true;
      return cache;
    }
    cache = {
      ai: {
        provider: row.aiProvider ?? undefined,
        baseUrl: row.aiBaseUrl ?? undefined,
        apiKey: decryptSecret(row.aiApiKey) || undefined,
        model: row.aiModel ?? undefined,
        embeddingModel: row.aiEmbeddingModel ?? undefined,
      },
      reddit: {
        clientId: decryptSecret(row.redditClientId) || undefined,
        clientSecret: decryptSecret(row.redditClientSecret) || undefined,
        userAgent: row.redditUserAgent ?? undefined,
        accessToken: decryptSecret(row.redditAccessToken) || undefined,
        refreshToken: decryptSecret(row.redditRefreshToken) || undefined,
        tokenExpiresAt: row.redditTokenExpiresAt?.getTime(),
        username: row.redditUsername ?? undefined,
        approved: row.redditApproved,
      },
      facebook: { approved: row.facebookApproved },
      smtp: {
        host: row.smtpHost ?? undefined,
        port: row.smtpPort ?? undefined,
        secure: row.smtpSecure,
        user: decryptSecret(row.smtpUser) || undefined,
        pass: decryptSecret(row.smtpPass) || undefined,
        from: row.smtpFrom ?? undefined,
      },
    };
  } catch (error) {
    if (!loaded) {
      console.warn(
        "[integrations] settings not loaded yet:",
        error instanceof Error ? error.message : error,
      );
    }
    cache = EMPTY;
  }
  loaded = true;
  return cache;
}

export type IntegrationDisplay = {
  aiProvider: string;
  aiBaseUrl: string;
  aiModel: string;
  aiEmbeddingModel: string;
  aiKeyMasked: string | null;
  redditClientIdMasked: string | null;
  redditSecretSet: boolean;
  redditUserAgent: string;
  redditAuthorized: boolean;
  redditUser: string;
  redditApproved: boolean;
  facebookApproved: boolean;
  smtpHost: string;
  smtpPort: string;
  smtpSecure: boolean;
  smtpUserSet: boolean;
  smtpPassSet: boolean;
  smtpFrom: string;
};

export async function integrationDisplay(): Promise<IntegrationDisplay> {
  const rows = await getDb()
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.id, "default"))
    .limit(1);
  const row = rows[0];
  return {
    aiProvider: row?.aiProvider ?? "",
    aiBaseUrl: row?.aiBaseUrl ?? "",
    aiModel: row?.aiModel ?? "",
    aiEmbeddingModel: row?.aiEmbeddingModel ?? "",
    aiKeyMasked: maskSecret(decryptSecret(row?.aiApiKey)),
    redditClientIdMasked: maskSecret(decryptSecret(row?.redditClientId)),
    redditSecretSet: Boolean(row?.redditClientSecret),
    redditUserAgent: row?.redditUserAgent ?? "",
    redditAuthorized: Boolean(row?.redditAccessToken || row?.redditRefreshToken),
    redditUser: row?.redditUsername ?? "",
    redditApproved: row?.redditApproved ?? false,
    facebookApproved: row?.facebookApproved ?? false,
    smtpHost: row?.smtpHost ?? "",
    smtpPort: row?.smtpPort ? String(row.smtpPort) : "",
    smtpSecure: row?.smtpSecure ?? false,
    smtpUserSet: Boolean(row?.smtpUser),
    smtpPassSet: Boolean(row?.smtpPass),
    smtpFrom: row?.smtpFrom ?? "",
  };
}
