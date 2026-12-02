import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scrypt as scryptCb,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCb);

const KEY_LEN = 64;

/** scrypt password hash: scrypt$saltHex$hashHex */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = (await scrypt(password, salt, KEY_LEN)) as Buffer;
  return `scrypt$${salt.toString("hex")}$${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const salt = Buffer.from(parts[1], "hex");
  const expected = Buffer.from(parts[2], "hex");
  if (expected.length !== KEY_LEN) return false;
  const derived = (await scrypt(password, salt, KEY_LEN)) as Buffer;
  return timingSafeEqual(derived, expected);
}

export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

export function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || "workspace";
}

function settingsKey(): Buffer {
  const raw = process.env.SETTINGS_ENCRYPTION_KEY || process.env.CRON_SECRET || "";
  if (!raw) {
    throw new Error(
      "SETTINGS_ENCRYPTION_KEY (or CRON_SECRET) must be set to store integration secrets",
    );
  }
  return createHash("sha256").update(raw).digest();
}

/** AES-256-GCM. Format: v1:ivHex:tagHex:cipherHex */
export function encryptSecret(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", settingsKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSecret(value: string | null | undefined): string {
  if (!value) return "";
  const parts = value.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") return value;
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      settingsKey(),
      Buffer.from(parts[1], "hex"),
    );
    decipher.setAuthTag(Buffer.from(parts[2], "hex"));
    return Buffer.concat([
      decipher.update(Buffer.from(parts[3], "hex")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return "";
  }
}

export function maskSecret(value: string | null | undefined): string | null {
  if (!value) return null;
  return `••••${value.slice(-4)}`;
}
