import { env } from "cloudflare:workers";
import {
  cookieNames,
  getAppOrigin,
  getSessionUser,
  parseCookieHeader,
  randomToken,
  serializeCookie,
  sha256Hex,
  timingSafeEqual,
} from "../../vcs-auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) {
    return Response.json(
      { authenticated: false },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const isHttps = getAppOrigin(req.url).startsWith("https://");
  const names = cookieNames(isHttps);
  let csrfToken =
    parseCookieHeader(req.headers.get("cookie"), names.csrf) ||
    parseCookieHeader(req.headers.get("cookie"), cookieNames(false).csrf);

  const headers = new Headers({ "Cache-Control": "no-store" });
  const csrfMatches =
    csrfToken && timingSafeEqual(await sha256Hex(csrfToken), user.csrfHash);

  if (!csrfMatches && env.DB) {
    csrfToken = randomToken(32);
    await env.DB.prepare(
      "UPDATE auth_sessions SET csrf_hash=? WHERE token_hash=?",
    )
      .bind(await sha256Hex(csrfToken), user.tokenHash)
      .run();
    const maxAgeSec = Math.max(
      60,
      Math.floor((user.absoluteExpiresAt - Date.now()) / 1000),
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
  }

  return Response.json(
    {
      authenticated: true,
      user: {
        id: user.userId,
        email: user.email,
        name: user.name,
        role: user.role,
        isAdmin: user.isAdmin,
        hasAccess: user.hasAccess,
      },
      csrfToken,
    },
    { status: 200, headers },
  );
}
