import { env } from "cloudflare:workers";
import {
  cookieNames,
  getAppOrigin,
  getSessionUser,
  getVcsOrigin,
  requireCsrf,
  serializeCookie,
} from "../../vcs-auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const user = await getSessionUser(req);
  if (user) {
    const csrf = await requireCsrf(req, user);
    if (!csrf.ok) {
      return Response.json(
        { error: csrf.error },
        { status: csrf.status, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (user.providerToken) {
      await fetch(`${getVcsOrigin()}/api/auth/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${user.providerToken}` },
        signal: AbortSignal.timeout(5000),
      }).catch(() => {});
    }

    if (env.DB) {
      await env.DB.prepare("DELETE FROM auth_sessions WHERE token_hash=?")
        .bind(user.tokenHash)
        .run();
    }
  }

  const appOrigin = getAppOrigin(req.url);
  const isHttps = appOrigin.startsWith("https://");
  const names = cookieNames(isHttps);
  const logoutUrl = `${getVcsOrigin()}/api/auth/oidc/logout?post_logout_redirect_uri=${encodeURIComponent(`${appOrigin}/signed-out`)}`;

  const headers = new Headers({
    "Content-Type": "application/json",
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

  return new Response(JSON.stringify({ ok: true, logoutUrl }), {
    status: 200,
    headers,
  });
}
