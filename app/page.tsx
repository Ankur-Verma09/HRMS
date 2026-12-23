import { env } from "cloudflare:workers";
import Portal from "./portal";
import { loadPortalDataWithEtag } from "./portal-data";
import { requireSessionUser, resolveUserRoleContext } from "./vcs-auth";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await requireSessionUser("/");
  const ctx = await resolveUserRoleContext(env.DB, user);

  if (!ctx.isAdmin && !ctx.isPartner && !ctx.isHr) {
    return <main className="session-screen"><img src="/vcs-logo.svg" alt="Verma Consultancy Services" width="264" height="54"/><h1>Access not enabled</h1><p>Your account does not have an active People Hub assignment. Ask your VCS administrator to enable access and check your partner account.</p><a className="primary" href="/auth/login?switch=1">Switch account</a></main>;
  }

  const initial = env.DB
    ? await loadPortalDataWithEtag(env.DB, user, ctx)
    : undefined;

  return (
    <Portal
      userName={user.name || user.email || "VCS User"}
      userRole={ctx.isAdmin ? "admin" : ctx.isHr ? "hr" : "partner"}
      partnerId={ctx.partnerId}
      initialData={initial?.payload}
      initialEtag={initial?.etag}
    />
  );
}
