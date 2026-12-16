import { createHmac, timingSafeEqual } from "crypto";
import { isPlatformId, type PlatformId } from "@/shared/agencyPlatforms";

// The link a client uses to send in their own ideas (/client-import/<token>), no login.
// One permanent link per client + platform. The token is the client id and platform plus a
// signature, so it needs no database column and can't be edited to point at another client.
//
// The signing key is derived from SESSION_SECRET rather than being SESSION_SECRET, so this
// token can never double as a session token (proxy.ts accepts any JWT signed with that secret).
const SIG_LENGTH = 24;

function signature(clientId: number, platform: PlatformId): string {
  const secret = process.env.SESSION_SECRET
    || (process.env.NODE_ENV !== "production" ? "clientflow-dev-secret-change-in-production" : "");
  if (!secret) throw new Error("SESSION_SECRET is not set");
  const key = createHmac("sha256", secret).update("client-import-link:v1").digest();
  return createHmac("sha256", key).update(`${clientId}:${platform}`).digest("base64url").slice(0, SIG_LENGTH);
}

export function createClientImportToken(clientId: number, platform: PlatformId): string {
  return `${clientId}-${platform}-${signature(clientId, platform)}`;
}

export function verifyClientImportToken(token: string): { clientId: number; platform: PlatformId } | null {
  const m = /^(\d{1,9})-([a-z]+)-([\w-]+)$/.exec(token);
  if (!m || !isPlatformId(m[2])) return null;
  const clientId = parseInt(m[1]);
  const given = Buffer.from(m[3]);
  const expected = Buffer.from(signature(clientId, m[2]));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return { clientId, platform: m[2] };
}
