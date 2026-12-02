export type NewComment = {
  externalId: string;
  body: string;
  author?: string | null;
  publishedAt?: Date | null;
};

export type NewItem = {
  externalId: string;
  url: string;
  title: string;
  body: string;
  author?: string | null;
  community?: string | null;
  publishedAt?: Date | null;
  comments?: NewComment[];
  raw?: Record<string, unknown>;
};

export type ConnectorSource = {
  id: string;
  type: string;
  name: string;
  url: string | null;
  config: Record<string, unknown>;
};

export type ConnectorOutcome = {
  /** ok = items returned (possibly zero), skipped = cannot collect without setup. */
  status: "ok" | "skipped" | "error";
  items: NewItem[];
  message?: string;
  /** Persisted onto the source when set. */
  sourceStatus?: "connected" | "needs_credentials" | "needs_approval" | "error" | "paused";
  statusDetail?: string;
};

export type Connector = {
  type: string;
  label: string;
  description: string;
  compliance: string;
  /** Whether the connector can collect right now, without external approval. */
  availability(): {
    available: boolean;
    status: "connected" | "needs_credentials" | "needs_approval";
    detail: string;
  };
  fetch(source: ConnectorSource, limit?: number): Promise<ConnectorOutcome>;
};

export function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}
