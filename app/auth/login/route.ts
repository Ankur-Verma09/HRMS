import { env } from "cloudflare:workers";
import {
  cookieNames,
  getAppOrigin,
  getClientId,
  getVcsOrigin,
  getSessionUser,
  LOGIN_TX_TTL_MS,
  loginStateCookieName,
  randomToken,
  safeRelativeReturnPath,
  serializeCookie,
  sha256Base64Url,
  sha256Hex,
} from "../../vcs-auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!env.DB) {
    return Response.json({ error: "Database unavailable" }, { status: 503 });
  }

  const reqUrl = new URL(req.url);
  const appOrigin = getAppOrigin(req.url);
  const isHttps = appOrigin.startsWith("https://");
  const returnTo = safeRelativeReturnPath(reqUrl.searchParams.get("return_to"));
  const forceLogin = reqUrl.searchParams.get("switch") === "1";
  if(!forceLogin && await getSessionUser(req)){
    return new Response(null,{status:302,headers:{Location:`${appOrigin}${returnTo}`,'Cache-Control':'no-store'}});
  }

  const state = randomToken(32);
  const verifier = randomToken(48);
  const nonce = randomToken(24);
  const now = Date.now();

  await env.DB.batch([
    env.DB.prepare("DELETE FROM login_transactions WHERE expires_at<=?").bind(now),
    env.DB.prepare(
      "DELETE FROM auth_sessions WHERE idle_expires_at<=? OR absolute_expires_at<=?",
    ).bind(now, now),
    env.DB.prepare(
      "INSERT INTO login_transactions(state_hash, verifier, nonce, return_to, expires_at) VALUES (?,?,?,?,?)",
    ).bind(
      await sha256Hex(state),
      verifier,
      nonce,
      returnTo,
      now + LOGIN_TX_TTL_MS,
    ),
  ]);

  const target = new URL(forceLogin ? "/login.html" : "/api/auth/oidc/authorize", getVcsOrigin());
  target.search = new URLSearchParams({
    client_id: getClientId(),
    redirect_uri: `${appOrigin}/auth/callback`,
    response_type: "code",
    scope: "openid profile email",
    state,
    nonce,
    code_challenge: await sha256Base64Url(verifier),
    code_challenge_method: "S256",
  }).toString();
  if (forceLogin) target.searchParams.set("prompt", "login");

  const names = cookieNames(isHttps);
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
  headers.append(
    "Set-Cookie",
    serializeCookie(loginStateCookieName(isHttps, state), state, {
      isHttps,
      maxAge: 300,
      httpOnly: true,
      sameSite: "Lax",
    }),
  );

  return new Response(null, { status: 302, headers });
}
