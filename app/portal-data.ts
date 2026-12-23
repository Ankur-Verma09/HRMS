import type { RoleContext, VcsUser } from "./vcs-auth";

export type PortalDataPayload = {
  viewer: { role: "admin" | "hr" | "partner"; partnerId: string | null };
  records: any[];
  applications: any[];
  blocks: any[];
};

const isolateCache = new Map<
  string,
  { etag: string; payload: PortalDataPayload; expiresAt: number }
>();
const ISOLATE_CACHE_MS = 15_000;

export function invalidatePortalDataCache() {
  isolateCache.clear();
}

function roleCacheKey(ctx: RoleContext): string {
  return ctx.isAdmin
    ? "admin"
    : ctx.isHr
      ? "hr"
      : `partner:${ctx.partnerId || ""}`;
}

export async function getPortalDataEtag(
  db: D1Database,
  ctx: RoleContext,
): Promise<string> {
  const row = await db
    .prepare(
      ctx.isPartner ? `WITH my_jds AS (
        SELECT id FROM records WHERE kind='jds' AND json_extract(data,'$.partnerId')=?
      ), my_records AS (
        SELECT updated_at FROM records WHERE kind='candidates' OR id=? OR id IN (SELECT id FROM my_jds)
      ), my_apps AS (
        SELECT updated_at FROM applications WHERE jd_id IN (SELECT id FROM my_jds)
      ), my_files AS (
        SELECT updated_at FROM resumes
      ), my_blocks AS (
        SELECT updated_at FROM candidate_blocks WHERE partner_id=?
      ) SELECT
        (SELECT COALESCE(MAX(updated_at),'') FROM my_records) r_max,
        (SELECT COALESCE(MAX(updated_at),'') FROM my_apps) a_max,
        (SELECT COALESCE(MAX(updated_at),'') FROM my_files) f_max,
        (SELECT COALESCE(MAX(updated_at),'') FROM my_blocks) b_max,
        (SELECT COUNT(*) FROM my_records) r_cnt,(SELECT COUNT(*) FROM my_apps) a_cnt,
        (SELECT COUNT(*) FROM my_files) f_cnt,(SELECT COUNT(*) FROM my_blocks) b_cnt`
      : `SELECT
        (SELECT COALESCE(MAX(updated_at), '') FROM records) AS r_max,
        (SELECT COALESCE(MAX(updated_at), '') FROM applications) AS a_max,
        (SELECT COALESCE(MAX(updated_at), '') FROM resumes) AS f_max,
        (SELECT COALESCE(MAX(updated_at), '') FROM candidate_blocks) AS b_max,
        (SELECT COUNT(*) FROM records) AS r_cnt,
        (SELECT COUNT(*) FROM applications) AS a_cnt,
        (SELECT COUNT(*) FROM resumes) AS f_cnt,
        (SELECT COUNT(*) FROM candidate_blocks) AS b_cnt,
        (SELECT COUNT(*) FROM resume_downloads) AS d_cnt`,
    )
    .bind(...(ctx.isPartner?[ctx.partnerId,ctx.partnerId,ctx.partnerId]:[]))
    .first<Record<string, string | number>>();

  return `"${roleCacheKey(ctx)}:${row?.r_max || ""}:${row?.a_max || ""}:${row?.f_max || ""}:${row?.b_max || ""}:${row?.r_cnt || 0}:${row?.a_cnt || 0}:${row?.f_cnt || 0}:${row?.b_cnt || 0}:${ctx.isAdmin ? row?.d_cnt || 0 : 0}"`;
}

export async function loadPortalDataWithEtag(
  db: D1Database,
  _user: VcsUser,
  ctx: RoleContext,
  knownEtag?: string,
): Promise<{ payload: PortalDataPayload; etag: string }> {
  const key = roleCacheKey(ctx);
  knownEtag ??= await getPortalDataEtag(db,ctx);
  const now = Date.now();
  const cached = isolateCache.get(key);
  if (
    cached &&
    cached.expiresAt > now &&
    (!knownEtag || cached.etag === knownEtag)
  ) {
    return { payload: cached.payload, etag: cached.etag };
  }

  const recordQuery = ctx.isHr
    ? db.prepare(
        "SELECT id, kind, data, created_at, updated_at FROM records WHERE kind IN ('candidates','jds','employees') ORDER BY created_at DESC",
      )
    : db.prepare(
        "SELECT id, kind, data, created_at, updated_at FROM records ORDER BY created_at DESC",
      );

  const resumeQuery = ctx.isAdmin
    ? db.prepare(
        "SELECT candidate_id, filename, original_size, stored_size, updated_at, COALESCE(download_count, 0) AS download_count FROM resumes",
      )
    : db.prepare(
        "SELECT candidate_id, filename, original_size, stored_size, updated_at FROM resumes",
      );

  const appQuery = db.prepare(
    "SELECT id, candidate_id, jd_id, data, created_at, updated_at FROM applications ORDER BY created_at DESC",
  );

  const statements: D1PreparedStatement[] = [recordQuery, appQuery, resumeQuery];
  if (ctx.isAdmin) {
    statements.push(
      db.prepare("SELECT * FROM candidate_blocks ORDER BY updated_at DESC"),
      db.prepare(
        "SELECT candidate_id, user_email, user_role, partner_id, COALESCE(action, 'download') AS action, downloaded_at FROM resume_downloads ORDER BY downloaded_at DESC",
      ),
    );
  } else if (ctx.isPartner && ctx.partnerId) {
    statements.push(
      db
        .prepare(
          "SELECT * FROM candidate_blocks WHERE partner_id=? ORDER BY updated_at DESC",
        )
        .bind(ctx.partnerId),
    );
  }

  // db.batch executes all statements in a single D1 round-trip while keeping SQLite indexes.
  const batchResults = await db.batch(statements);
  const rRows = (batchResults[0]?.results || []) as any[];
  const aRows = (batchResults[1]?.results || []) as any[];
  const fRows = (batchResults[2]?.results || []) as any[];
  const bRows = (batchResults[3]?.results || []) as any[];
  const dRows = (ctx.isAdmin ? batchResults[4]?.results || [] : []) as any[];

  const logsByCandidate = new Map<string, any[]>();
  if (ctx.isAdmin) {
    for (const d of dRows) {
      const list = logsByCandidate.get(d.candidate_id) || [];
      list.push({
        userEmail: d.user_email,
        userRole: d.user_role,
        partnerId: d.partner_id || "",
        action: d.action || "download",
        downloadedAt: d.downloaded_at,
      });
      logsByCandidate.set(d.candidate_id, list);
    }
  }

  let rMax = "",
    aMax = "",
    fMax = "",
    bMax = "";

  const resumes = new Map<string, any>();
  for (const f of fRows) {
    if (f.updated_at > fMax) fMax = f.updated_at;
    const logs = ctx.isAdmin ? logsByCandidate.get(f.candidate_id) || [] : [];
    const dlLogs = logs.filter((l) => l.action !== "view");
    const viewLogs = logs.filter((l) => l.action === "view");
    resumes.set(
      f.candidate_id,
      ctx.isAdmin
        ? {
            filename: f.filename,
            originalSize: f.original_size,
            storedSize: f.stored_size,
            updatedAt: f.updated_at,
            downloadCount: Math.max(Number(f.download_count || 0), dlLogs.length),
            viewCount: viewLogs.length,
            activityLogs: logs,
          }
        : {
            filename: f.filename,
            originalSize: f.original_size,
            storedSize: f.stored_size,
            updatedAt: f.updated_at,
          },
    );
  }

  const allRecords = rRows.map((row) => {
    if (row.updated_at > rMax) rMax = row.updated_at;
    return {
      ...JSON.parse(row.data),
      id: row.id,
      kind: row.kind,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      resume: resumes.get(row.id) || null,
    };
  });

  const allApps = aRows.map((row) => {
    if (row.updated_at > aMax) aMax = row.updated_at;
    return {
      ...JSON.parse(row.data),
      id: row.id,
      candidateId: row.candidate_id,
      jdId: row.jd_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });

  const allBlocks = bRows.map((row) => {
    if (row.updated_at > bMax) bMax = row.updated_at;
    return {
      id: row.id,
      candidateId: row.candidate_id,
      partnerId: row.partner_id,
      jdId: row.jd_id || "",
      status: row.status,
      notes: row.notes || "",
      blockedByUserId: row.blocked_by_user_id || "",
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });

  const etag =
    knownEtag ||
    `"${key}:${rMax}:${aMax}:${fMax}:${bMax}:${rRows.length}:${aRows.length}:${fRows.length}:${bRows.length}"`;

  const stripCandidateOwner = (rec: any) => {
    if (rec.kind !== "candidates") return rec;
    const {
      ownerUserId: _u,
      ownerName: _n,
      ownerEmail: _e,
      ownerRole: _r,
      ...rest
    } = rec;
    return rest;
  };

  let payload: PortalDataPayload;
  if (ctx.isAdmin) {
    payload = {
      viewer: { role: "admin", partnerId: null },
      records: allRecords,
      applications: allApps,
      blocks: allBlocks,
    };
  } else if (ctx.isHr) {
    const visibleRecords = allRecords.map((rec) => {
      if (rec.kind === "employees") return { ...rec, partnerIds: [] };
      if (rec.kind === "jds") return { ...rec, partnerId: "" };
      return stripCandidateOwner(rec);
    });
    payload = {
      viewer: { role: "hr", partnerId: null },
      records: visibleRecords,
      applications: allApps,
      blocks: [],
    };
  } else {
    const myPartnerId = ctx.partnerId!;
    const myJdIds = new Set(
      allRecords
        .filter((rec) => rec.kind === "jds" && rec.partnerId === myPartnerId)
        .map((rec) => rec.id),
    );
    const myApps = allApps.filter((app) => myJdIds.has(app.jdId));
    const visibleRecords = allRecords
      .filter((rec) => {
        if (rec.kind === "candidates") return true;
        if (rec.kind === "partners") return rec.id === myPartnerId;
        if (rec.kind === "jds") return rec.partnerId === myPartnerId;
        return false;
      })
      .map((rec) => {
        const clean=stripCandidateOwner(rec);
        if(rec.kind==='candidates')return {...clean,notes:'',source:''};
        if(rec.kind==='partners')return {...clean,notes:'',ownerUserId:''};
        return clean;
      });
    payload = {
      viewer: { role: "partner", partnerId: myPartnerId },
      records: visibleRecords,
      applications: myApps,
      blocks: allBlocks.filter((b) => !b.jdId || myJdIds.has(b.jdId)),
    };
  }

  isolateCache.set(key, { etag, payload, expiresAt: now + ISOLATE_CACHE_MS });
  return { payload, etag };
}
