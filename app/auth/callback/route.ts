import { env } from "cloudflare:workers";
import {
  ADMIN_SESSION_MS,
  cookieNames,
  getAppOrigin,
  getClientId,
  getVcsOrigin,
  loginStateCookieName,
  parseCookieHeader,
  randomToken,
  safeRelativeReturnPath,
  serializeCookie,
  SESSION_IDLE_MS,
  sha256Hex,
  timingSafeEqual,
  USER_SESSION_MS,
  verifyIdToken,
} from "../../vcs-auth";

export const dynamic = "force-dynamic";

function redirectWithLoginError(
  reqUrl: string,
  reason: string,
  state?: string,
): Response {
  const appOrigin = getAppOrigin(reqUrl);
  const isHttps = appOrigin.startsWith("https://");
  const names = cookieNames(isHttps);
  const target = new URL("/login.html", getVcsOrigin());
  target.searchParams.set("auth_error", reason);

  const headers = new Headers({
    Location: target.toString(),
    "Cache-Control": "no-store",
  });
  headers.append(
    "Set-Cookie",
    serializeCookie(names.session, "", {
      isHttps,
      maxAge: 0,
      httpOnly: true,
      sameSite: "Lax",
    }),
  );
  headers.append(
    "Set-Cookie",
    serializeCookie(names.csrf, "", {
      isHttps,
      maxAge: 0,
      httpOnly: false,
      sameSite: "Strict",
    }),
  );
  if (state) {
    headers.append(
      "Set-Cookie",
      serializeCookie(loginStateCookieName(isHttps, state), "", {
        isHttps,
        maxAge: 0,
        httpOnly: true,
        sameSite: "Lax",
      }),
    );
  }
  return new Response(null, { status: 302, headers });
}

export async function GET(req: Request) {
  const reqUrl = new URL(req.url);
  const code = reqUrl.searchParams.get("code") || "";
  const state = reqUrl.searchParams.get("state") || "";

  if (!env.DB) {
    return redirectWithLoginError(req.url, "service_unavailable", state);
  }
  if (!code || !state) {
    return redirectWithLoginError(req.url, "missing_params", state);
  }

  const appOrigin = getAppOrigin(req.url);
  const isHttps = appOrigin.startsWith("https://");
  const stateCookieName = loginStateCookieName(isHttps, state);
  const cookieState = parseCookieHeader(req.headers.get("cookie"), stateCookieName);
  if (!cookieState || !timingSafeEqual(cookieState, state)) {
    return redirectWithLoginError(req.url, "state_mismatch", state);
  }

  const stateHash = await sha256Hex(state);
  const tx = await env.DB.prepare(
    "DELETE FROM login_transactions WHERE state_hash=? RETURNING *",
  )
    .bind(stateHash)
    .first<{
      verifier: string;
      nonce: string;
      return_to: string;
      expires_at: number;
    }>();

  if (!tx || tx.expires_at <= Date.now()) {
    return redirectWithLoginError(req.url, "transaction_expired", state);
  }

  const vcsOrigin = getVcsOrigin();
  const clientId = getClientId();
  const redirectUri = `${appOrigin}/auth/callback`;

  let tokens: {
    access_token?: string;
    id_token?: string;
    expires_in?: number;
  };
  try {
    const tokenRes = await fetch(`${vcsOrigin}/api/auth/oidc/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: clientId,
        redirect_uri: redirectUri,
        code,
        code_verifier: tx.verifier,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!tokenRes.ok) {
      return redirectWithLoginError(req.url, "token_rejected", state);
    }

    tokens = (await tokenRes.json()) as {
      access_token?: string;
      id_token?: string;
      expires_in?: number;
    };
  } catch {
    return redirectWithLoginError(req.url, "token_exchange_failed", state);
  }

  if (!tokens.id_token || !tokens.access_token) {
    return redirectWithLoginError(req.url, "incomplete_tokens", state);
  }

  let claims: { sub: string; email: string; name: string; role: string };
  try {
    claims = await verifyIdToken(tokens.id_token, tx.nonce);
  } catch {
    return redirectWithLoginError(req.url, "invalid_id_token", state);
  }

  let role = claims.role || "client";
  let hasAccess = role === "admin";

  try {
    const accessRes = await fetch(`${vcsOrigin}/api/auth/access/check`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${tokens.access_token}`,
      },
      body: JSON.stringify({ tool: clientId }),
      signal: AbortSignal.timeout(5000),
    });
    if (accessRes.ok) {
      const accessData = (await accessRes.json()) as {
        role?: string;
        enabled?: boolean;
      };
      if (accessData.role) role = accessData.role;
      hasAccess = role === "admin" || accessData.enabled === true;
    }
  } catch {
    hasAccess = role === "admin";
  }

  if (!hasAccess && role !== "admin") {
    return redirectWithLoginError(req.url, "access_denied", state);
  }

  const sessionToken = randomToken(32);
  const csrfToken = randomToken(32);
  const now = Date.now();
  const maxLifetime = role === "admin" ? ADMIN_SESSION_MS : USER_SESSION_MS;
  const absoluteExpiresAt = now + maxLifetime;
  const idleExpiresAt = Math.min(now + SESSION_IDLE_MS, absoluteExpiresAt);

  await env.DB.prepare(
    `INSERT INTO auth_sessions(
      token_hash, user_id, email, name, role, has_access,
      provider_token, csrf_hash, idle_expires_at, absolute_expires_at,
      created_at, last_seen_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
  )
    .bind(
      await sha256Hex(sessionToken),
      claims.sub,
      claims.email,
      claims.name,
      role,
      hasAccess ? 1 : 0,
      tokens.access_token,
      await sha256Hex(csrfToken),
      idleExpiresAt,
      absoluteExpiresAt,
      new Date(now).toISOString(),
      now,
    )
    .run();

  const names = cookieNames(isHttps);
  const maxAgeSec = Math.floor(maxLifetime / 1000);
  const returnTo = safeRelativeReturnPath(tx.return_to);

  const headers = new Headers({
    Location: `${appOrigin}${returnTo}`,
    "Cache-Control": "no-store",
  });
  headers.append(
    "Set-Cookie",
    serializeCookie(names.session, sessionToken, {
      isHttps,
      maxAge: maxAgeSec,
      httpOnly: true,
      sameSite: "Lax",
    }),
  );
  headers.append(
    "Set-Cookie",
    serializeCookie(names.csrf, csrfToken, {
      isHttps,
      maxAge: maxAgeSec,
      httpOnly: false,
      sameSite: "Strict",
    }),
  );
  headers.append(
    "Set-Cookie",
    serializeCookie(stateCookieName, "", {
      isHttps,
      maxAge: 0,
      httpOnly: true,
      sameSite: "Lax",
    }),
  );

  return new Response(null, { status: 302, headers });
}
