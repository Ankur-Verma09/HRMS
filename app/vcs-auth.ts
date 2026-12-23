import { env } from "cloudflare:workers";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export const SESSION_IDLE_MS = 30 * 60 * 1000;
export const USER_SESSION_MS = 12 * 60 * 60 * 1000;
export const ADMIN_SESSION_MS = 4 * 60 * 60 * 1000;
export const LOGIN_TX_TTL_MS = 5 * 60 * 1000;

export type VcsUser = {
  userId: string;
  email: string;
  name: string;
  role: string;
  isAdmin: boolean;
  hasAccess: boolean;
  tokenHash: string;
  csrfHash: string;
  providerToken: string | null;
  absoluteExpiresAt: number;
};

export function getVcsOrigin(): string {
  return (env.VCS_ORIGIN || "https://vcs.org.in").replace(/\/+$/, "");
}

export function getClientId(): string {
  return env.VCS_CLIENT_ID || "vcs-people";
}

export function getAppOrigin(requestUrl?: string): string {
  if (env.APP_ORIGIN) return env.APP_ORIGIN.replace(/\/+$/, "");
  if (requestUrl) return new URL(requestUrl).origin;
  return "https://people.vcs.org.in";
}

export function cookieNames(isHttps: boolean) {
  const prefix = isHttps ? "__Host-" : "";
  return {
    session: `${prefix}vcs_people_session`,
    csrf: `${prefix}vcs_people_csrf`,
    state: `${prefix}vcs_people_login_state`,
  };
}

export function loginStateCookieName(isHttps: boolean, state: string): string {
  return `${cookieNames(isHttps).state}_${state.slice(0, 16)}`;
}

export function serializeCookie(
  name: string,
  value: string,
  options: {
    isHttps: boolean;
    maxAge: number;
    httpOnly?: boolean;
    sameSite?: "Lax" | "Strict" | "None";
    partitioned?: boolean;
  },
): string {
  const parts = [
    `${name}=${value}`,
    "Path=/",
    `Max-Age=${Math.max(0, Math.floor(options.maxAge))}`,
    `SameSite=${options.sameSite ?? "Lax"}`,
  ];
  if (options.isHttps) parts.push("Secure");
  if (options.httpOnly !== false) parts.push("HttpOnly");
  if (options.partitioned && options.isHttps) parts.push("Partitioned");
  return parts.join("; ");
}

export function randomToken(bytes = 32): string {
  const buf = crypto.getRandomValues(new Uint8Array(bytes));
  return toBase64Url(buf);
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return toBase64Url(new Uint8Array(digest));
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function fromBase64Url(input: string): Uint8Array<ArrayBuffer> {
  const padded = input.replaceAll("-", "+").replaceAll("_", "/") +
    "=".repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function safeRelativeReturnPath(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/";
  try {
    const url = new URL(value, "https://app.local");
    if (url.origin !== "https://app.local") return "/";
    if (url.pathname.startsWith("/auth/")) return "/";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}

export function parseCookieHeader(header: string | null, name: string): string {
  if (!header) return "";
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${name}=`)) {
      return trimmed.slice(name.length + 1);
    }
  }
  return "";
}

type CachedJwks = {
  keys: Array<JsonWebKey & { kid?: string }>;
  expiresAt: number;
};

let jwksCache: CachedJwks | null = null;
const JWKS_CACHE_MS = 15 * 60 * 1000;

async function fetchJwksKeys(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && jwksCache && jwksCache.expiresAt > now) {
    return jwksCache.keys;
  }
  const vcsOrigin = getVcsOrigin();
  const jwksRes = await fetch(`${vcsOrigin}/.well-known/jwks.json`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!jwksRes.ok) throw new Error("Unable to fetch VCS JWKS");
  const jwks = (await jwksRes.json()) as {
    keys?: Array<JsonWebKey & { kid?: string }>;
  };
  const keys = jwks.keys || [];
  jwksCache = { keys, expiresAt: now + JWKS_CACHE_MS };
  return keys;
}

export async function verifyIdToken(
  idToken: string,
  expectedNonce: string,
): Promise<{
  sub: string;
  email: string;
  name: string;
  role: string;
}> {
  const parts = idToken.split(".");
  if (parts.length !== 3) throw new Error("Invalid ID token format");
  const [headerB64, payloadB64, sigB64] = parts;

  const header = JSON.parse(
    new TextDecoder().decode(fromBase64Url(headerB64)),
  ) as { alg?: string; kid?: string };
  if (header.alg !== "RS256") throw new Error("Unsupported ID token algorithm");

  const vcsOrigin = getVcsOrigin();
  let keys = await fetchJwksKeys(false);
  let jwk =
    keys.find((k) => !header.kid || k.kid === header.kid) ??
    (!header.kid ? keys[0] : undefined);
  if (!jwk) {
    keys = await fetchJwksKeys(true);
    jwk = keys.find((k) => !header.kid || k.kid === header.kid) ?? (!header.kid ? keys[0] : undefined);
  }
  if (!jwk) throw new Error("Matching signing key not found");

  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const sigBytes = fromBase64Url(sigB64);
  const dataBytes = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    sigBytes,
    dataBytes,
  );
  if (!valid) throw new Error("ID token signature verification failed");

  const claims = JSON.parse(
    new TextDecoder().decode(fromBase64Url(payloadB64)),
  ) as {
    iss?: string;
    aud?: string | string[];
    sub?: string;
    exp?: number;
    nonce?: string;
    email?: string;
    name?: string;
    role?: string;
  };

  if (claims.iss !== vcsOrigin) throw new Error("ID token issuer mismatch");
  const clientId = getClientId();
  const audMatch = Array.isArray(claims.aud)
    ? claims.aud.includes(clientId)
    : claims.aud === clientId;
  if (!audMatch) throw new Error("ID token audience mismatch");

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== "number" || claims.exp <= nowSec - 5) {
    throw new Error("ID token expired");
  }
  if (!claims.sub) throw new Error("ID token subject missing");
  if (!claims.nonce || !timingSafeEqual(String(claims.nonce), expectedNonce)) {
    throw new Error("ID token nonce mismatch");
  }

  return {
    sub: String(claims.sub),
    email: String(claims.email || ""),
    name: String(claims.name || claims.email || "VCS User"),
    role: String(claims.role || "client"),
  };
}

export async function getSessionUser(req?: Request): Promise<VcsUser | null> {
  if (!env.DB) return null;

  let token = "";
  let isHttps = true;

  if (req) {
    isHttps = new URL(req.url).protocol === "https:";
    const names = cookieNames(isHttps);
    token =
      parseCookieHeader(req.headers.get("cookie"), names.session) ||
      parseCookieHeader(req.headers.get("cookie"), cookieNames(false).session);
  } else {
    const cookieStore = await cookies();
    token =
      cookieStore.get(cookieNames(true).session)?.value ||
      cookieStore.get(cookieNames(false).session)?.value ||
      "";
  }

  if (!token) return null;

  const tokenHash = await sha256Hex(token);
  const now = Date.now();
  const row = await env.DB.prepare(
    "SELECT * FROM auth_sessions WHERE token_hash=? AND idle_expires_at>? AND absolute_expires_at>?",
  )
    .bind(tokenHash, now, now)
    .first<{
      token_hash: string;
      user_id: string;
      email: string;
      name: string;
      role: string;
      has_access: number;
      provider_token: string | null;
      csrf_hash: string;
      idle_expires_at: number;
      absolute_expires_at: number;
      last_seen_at: number;
    }>();

  if (!row) return null;

  if (now - row.last_seen_at > 60_000 || row.idle_expires_at - now < 5 * 60_000) {
    const nextIdle = Math.min(now + SESSION_IDLE_MS, row.absolute_expires_at);
    await env.DB.prepare(
      "UPDATE auth_sessions SET idle_expires_at=?, last_seen_at=? WHERE token_hash=?",
    )
      .bind(nextIdle, now, tokenHash)
      .run();
  }

  const isAdmin = row.role === "admin";
  return {
    userId: row.user_id,
    email: row.email,
    name: row.name,
    role: row.role,
    isAdmin,
    hasAccess: isAdmin || row.has_access === 1,
    tokenHash: row.token_hash,
    csrfHash: row.csrf_hash,
    providerToken: row.provider_token,
    absoluteExpiresAt: row.absolute_expires_at,
  };
}

export async function requireSessionUser(returnTo = "/"): Promise<VcsUser> {
  const user = await getSessionUser();
  if (user) return user;
  const safe = safeRelativeReturnPath(returnTo);
  redirect(`/auth/login?return_to=${encodeURIComponent(safe)}`);
}

export async function requireCsrf(
  req: Request,
  user: VcsUser,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const method = req.method.toUpperCase();
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return { ok: true };

  const origin = req.headers.get("origin");
  const expectedOrigin = getAppOrigin(req.url);
  if (origin && origin !== expectedOrigin && origin !== new URL(req.url).origin) {
    return { ok: false, status: 403, error: "Invalid request origin." };
  }

  const supplied = req.headers.get("x-csrf-token") || "";
  if (!supplied) {
    return { ok: false, status: 403, error: "CSRF token missing." };
  }
  const suppliedHash = await sha256Hex(supplied);
  if (!timingSafeEqual(suppliedHash, user.csrfHash)) {
    return { ok: false, status: 403, error: "CSRF validation failed." };
  }
  return { ok: true };
}

export type RoleContext = {
  isAdmin: boolean;
  isPartner: boolean;
  isHr: boolean;
  partnerId: string | null;
};

// Kept as the shared invalidation hook for partner record writes.
export function invalidatePartnerCache() {}

export async function resolveUserRoleContext(
  db: D1Database | undefined,
  user: VcsUser,
): Promise<RoleContext> {
  if (user.isAdmin) {
    return { isAdmin: true, isPartner: false, isHr: false, partnerId: null };
  }
  if(!user.hasAccess){
    return {isAdmin:false,isPartner:false,isHr:false,partnerId:null};
  }
  if (user.role === "hr") {
    return { isAdmin: false, isPartner: false, isHr: true, partnerId: null };
  }
  if (!db) {
    return { isAdmin: false, isPartner: false, isHr: false, partnerId: null };
  }

  // Re-read ownership and active status for every request so revocations take effect immediately.

  const { results } = await db
    .prepare("SELECT id, data FROM records WHERE kind='partners' ORDER BY created_at ASC")
    .all<{ id: string; data: string }>();

  const userEmail=(user.email||'').trim().toLowerCase();
  const matches=(results||[]).flatMap(row=>{
    try{
      const data=JSON.parse(row.data) as {email?:string;ownerUserId?:string;status?:string};
      const ownerMatch=Boolean(data.ownerUserId&&String(data.ownerUserId)===String(user.userId));
      const emailMatch=Boolean(userEmail&&data.email&&data.email.trim().toLowerCase()===userEmail);
      return ownerMatch||emailMatch?[{id:row.id,status:data.status}]:[];
    }catch{return [];}
  });
  // Admin must assign one active partner record. Do not create companies on a read request.
  if(matches.length!==1||matches[0].status==='Inactive'){
    return {isAdmin:false,isPartner:false,isHr:false,partnerId:null};
  }
  return {isAdmin:false,isPartner:true,isHr:false,partnerId:matches[0].id};
}
