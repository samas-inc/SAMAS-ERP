import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE_NAME = "samas_erp_session";
export const SESSION_DURATION_SECONDS = 10 * 365 * 24 * 60 * 60;
const DEVELOPMENT_SESSION_SECRET = "local-only-samas-erp-session-secret";

type SessionClaims = {
  username: string;
  issuedAt: number;
  expiresAt: number;
};

export function getSessionSecret() {
  if (process.env.NODE_ENV === "development") return DEVELOPMENT_SESSION_SECRET;
  return process.env.SESSION_SECRET ?? null;
}

function safeEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export function credentialsAreConfigured() {
  return Boolean(
    process.env.PANEL_USERNAME?.trim() &&
      process.env.PANEL_PASSWORD &&
      getSessionSecret(),
  );
}

export function verifyPanelCredentials(username: string, password: string) {
  const expectedUsername = process.env.PANEL_USERNAME?.trim();
  const expectedPassword = process.env.PANEL_PASSWORD;
  if (!expectedUsername || !expectedPassword) return false;
  return safeEqual(username.trim(), expectedUsername) && safeEqual(password, expectedPassword);
}

export function createSessionToken(username: string) {
  const secret = getSessionSecret();
  if (!secret) throw new Error("SESSION_SECRET yapılandırılmamış.");

  const now = Math.floor(Date.now() / 1000);
  const claims: SessionClaims = {
    username,
    issuedAt: now,
    expiresAt: now + SESSION_DURATION_SECONDS,
  };
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function verifySessionToken(token: string | undefined | null): SessionClaims | null {
  const secret = getSessionSecret();
  if (!token || !secret) return null;

  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;

  const expected = createHmac("sha256", secret).update(payload).digest();
  let received: Buffer;
  try {
    received = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;

  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as SessionClaims;
    const now = Math.floor(Date.now() / 1000);
    if (
      typeof claims.username !== "string" ||
      !claims.username ||
      !Number.isInteger(claims.issuedAt) ||
      !Number.isInteger(claims.expiresAt) ||
      claims.expiresAt <= now ||
      claims.issuedAt > now + 60 ||
      claims.expiresAt - claims.issuedAt > SESSION_DURATION_SECONDS
    ) {
      return null;
    }
    return claims;
  } catch {
    return null;
  }
}

export function isSameOriginRequest(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("sec-fetch-site") === "same-origin";
  try {
    const requestUrl = new URL(request.url);
    const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ??
      request.headers.get("host") ??
      requestUrl.host;
    const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ??
      requestUrl.protocol.replace(":", "");
    return new URL(origin).origin === `${protocol}://${host}`;
  } catch {
    return false;
  }
}
