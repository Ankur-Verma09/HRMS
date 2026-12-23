import { env } from "cloudflare:workers";
import {
  getSessionUser,
  invalidatePartnerCache,
  requireCsrf,
  resolveUserRoleContext,
} from "../../vcs-auth";
import {
  getPortalDataEtag,
  invalidatePortalDataCache,
  loadPortalDataWithEtag,
} from "../../portal-data";
import {
  applicationSchema,
  blockSchema,
  candidateStatuses,
  kinds,
  recordSchema,
} from "../../model";

export const dynamic = "force-dynamic";

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

async function syncHiredCandidateToEmployee(
  db: D1Database,
  candidateId: string,
  candidateData: Record<string, unknown>,
  now: string,
) {
  const [existingEmpRows, selectedBlocks, joinedApps] = await Promise.all([
    db.prepare("SELECT id, data FROM records WHERE kind='employees'").all<{
      id: string;
      data: string;
    }>(),
    db
      .prepare(
        "SELECT partner_id FROM candidate_blocks WHERE candidate_id=? AND status='Selected'",
      )
      .bind(candidateId)
      .all<{ partner_id: string }>(),
    db
      .prepare(
        "SELECT a.jd_id, r.data AS jd_data FROM applications a JOIN records r ON r.id=a.jd_id WHERE a.candidate_id=?",
      )
      .bind(candidateId)
      .all<{ jd_id: string; jd_data: string }>(),
  ]);

  const partnerIdSet = new Set<string>();
  for (const b of selectedBlocks.results || []) {
    if (b.partner_id) partnerIdSet.add(b.partner_id);
  }
  for (const app of joinedApps.results || []) {
    try {
      const jd = JSON.parse(app.jd_data) as { partnerId?: string };
      if (jd.partnerId) partnerIdSet.add(jd.partnerId);
    } catch {
      // Ignore malformed JD
    }
  }

  let existingEmp: { id: string; parsed: Record<string, unknown> } | null =
    null;
  for (const row of existingEmpRows.results || []) {
    try {
      const parsed = JSON.parse(row.data) as Record<string, unknown>;
      if (parsed.candidateId === candidateId) {
        existingEmp = { id: row.id, parsed };
        break;
      }
    } catch {
      // Ignore malformed employee
    }
  }

  if (existingEmp) {
    const prevIds = Array.isArray(existingEmp.parsed.partnerIds)
      ? (existingEmp.parsed.partnerIds as string[])
      : [];
    for (const pid of prevIds) partnerIdSet.add(pid);
    const updated = {
      ...existingEmp.parsed,
      name: candidateData.name || existingEmp.parsed.name,
      email: candidateData.email || existingEmp.parsed.email || "",
      phone: candidateData.phone || existingEmp.parsed.phone || "",
      location: candidateData.location || existingEmp.parsed.location || "",
      partnerIds: Array.from(partnerIdSet),
    };
    await db
      .prepare("UPDATE records SET data=?, updated_at=? WHERE id=?")
      .bind(JSON.stringify(updated), now, existingEmp.id)
      .run();
    return existingEmp.id;
  }

  const empId = "EMP-" + crypto.randomUUID().toUpperCase();
  const empData = {
    name: candidateData.name,
    email: candidateData.email || "",
    phone: candidateData.phone || "",
    location: candidateData.location || "",
    status: "Active",
    notes: candidateData.notes || "",
    skills: candidateData.skills || "",
    experience: candidateData.experience || "",
    department: "",
    designation: "",
    joiningDate: new Date().toLocaleDateString("en-CA", {
      timeZone: "Asia/Kolkata",
    }),
    manager: "",
    employmentType: "Full-time",
    candidateId,
    partnerIds: Array.from(partnerIdSet),
  };
  await db
    .prepare(
      "INSERT INTO records (id, kind, data, created_at, updated_at) VALUES (?,?,?,?,?)",
    )
    .bind(empId, "employees", JSON.stringify(empData), now, now)
    .run();
  return empId;
}

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return json({ error: "Please sign in to continue." }, 401);
  if (!env.DB) return json({ error: "Database unavailable." }, 503);

  const ctx = await resolveUserRoleContext(env.DB, user);
  if (!ctx.isAdmin && !ctx.isPartner && !ctx.isHr) {
    return json(
      { error: "Access to VCS People Hub is not enabled for this account." },
      403,
    );
  }

  const etag = await getPortalDataEtag(env.DB, ctx);
  const ifNoneMatch = req.headers.get("if-none-match");
  if (ifNoneMatch && ifNoneMatch === etag) {
    return new Response(null, {
      status: 304,
      headers: { ETag: etag, "Cache-Control": "no-store" },
    });
  }

  const { payload } = await loadPortalDataWithEtag(env.DB, user, ctx, etag);
  return Response.json(payload, {
    status: 200,
    headers: { ETag: etag, "Cache-Control": "no-store" },
  });
}

export async function POST(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return json({ error: "Please sign in to continue." }, 401);
  if (!env.DB) return json({ error: "Database unavailable." }, 503);

  const ctx = await resolveUserRoleContext(env.DB, user);
  if (!ctx.isAdmin && !ctx.isPartner && !ctx.isHr) {
    return json(
      { error: "Access to VCS People Hub is not enabled for this account." },
      403,
    );
  }

  const csrf = await requireCsrf(req, user);
  if (!csrf.ok) return json({ error: csrf.error }, csrf.status);

  try {
    const body = (await req.json()) as any;
    const now = new Date().toISOString();

    if (body.kind === "blocks") {
      if (ctx.isHr) {
        return json({ error: "HR cannot manage partner candidate locks." }, 403);
      }
      if (body.action === "release") {
        const candidateId = String(body.data?.candidateId || "");
        const targetPartnerId = ctx.isPartner
          ? ctx.partnerId!
          : String(body.data?.partnerId || "");
        if (!candidateId || !targetPartnerId) {
          return json({ error: "Candidate and partner are required." }, 400);
        }
        await env.DB.prepare(
          "DELETE FROM candidate_blocks WHERE candidate_id=? AND partner_id=?",
        )
          .bind(candidateId, targetPartnerId)
          .run();
        invalidatePortalDataCache();
        return json({ released: true });
      }
      const d = blockSchema.parse(body.data);
      const cand = await env.DB.prepare(
        "SELECT kind FROM records WHERE id=?",
      )
        .bind(d.candidateId)
        .first<{ kind: string }>();
      if (cand?.kind !== "candidates") {
        return json({ error: "Candidate not found." }, 404);
      }

      const targetPartnerId = ctx.isPartner ? ctx.partnerId! : d.partnerId;
      if (!targetPartnerId) {
        return json({ error: "Partner is required to block a candidate." }, 400);
      }
      const partnerRow = await env.DB.prepare(
        "SELECT kind FROM records WHERE id=?",
      )
        .bind(targetPartnerId)
        .first<{ kind: string }>();
      if (partnerRow?.kind !== "partners") {
        return json({ error: "Partner not found." }, 400);
      }

      if (d.jdId) {
        const jdRow = await env.DB.prepare(
          "SELECT kind, data FROM records WHERE id=?",
        )
          .bind(d.jdId)
          .first<{ kind: string; data: string }>();
        if (jdRow?.kind !== "jds") {
          return json({ error: "Selected JD not found." }, 400);
        }
        const jdParsed = JSON.parse(jdRow.data) as { partnerId?: string };
        if (jdParsed.partnerId !== targetPartnerId) {
          return json({ error: "You can only link your own JDs." }, 403);
        }
      }

      const existing = await env.DB.prepare(
        "SELECT id FROM candidate_blocks WHERE candidate_id=? AND partner_id=?",
      )
        .bind(d.candidateId, targetPartnerId)
        .first<{ id: string }>();

      const id = existing?.id || "BLK-" + crypto.randomUUID().toUpperCase();
      if (existing) {
        await env.DB.prepare(
          "UPDATE candidate_blocks SET jd_id=?, status=?, notes=?, updated_at=? WHERE id=?",
        )
          .bind(d.jdId || "", d.status, d.notes, now, id)
          .run();
      } else {
        await env.DB.prepare(
          "INSERT INTO candidate_blocks (id, candidate_id, partner_id, jd_id, status, notes, blocked_by_user_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
        )
          .bind(
            id,
            d.candidateId,
            targetPartnerId,
            d.jdId || "",
            d.status,
            d.notes,
            user.userId,
            now,
            now,
          )
          .run();
      }
      invalidatePortalDataCache();
      return json({ id });
    }

    if (body.kind === "applications") {
      const d = applicationSchema.parse(body.data);
      const [c, j] = await Promise.all([
        env.DB.prepare("SELECT kind FROM records WHERE id=?")
          .bind(d.candidateId)
          .first<{ kind: string }>(),
        env.DB.prepare("SELECT kind, data FROM records WHERE id=?")
          .bind(d.jdId)
          .first<{ kind: string; data: string }>(),
      ]);
      if (c?.kind !== "candidates" || j?.kind !== "jds") {
        return json({ error: "Choose an existing candidate and JD." }, 400);
      }
      if (ctx.isPartner) {
        const jdData = JSON.parse(j.data) as { partnerId?: string };
        if (jdData.partnerId !== ctx.partnerId) {
          return json(
            { error: "Partners can only manage applications for their own JDs." },
            403,
          );
        }
      }

      const id = body.id || "APP-" + crypto.randomUUID().toUpperCase();
      if (body.id) {
        const old = await env.DB.prepare(
          "SELECT id FROM applications WHERE id=? AND candidate_id=? AND jd_id=?",
        )
          .bind(id, d.candidateId, d.jdId)
          .first();
        if (!old) return json({ error: "Application not found." }, 404);
        await env.DB.prepare(
          "UPDATE applications SET data=?, updated_at=? WHERE id=?",
        )
          .bind(JSON.stringify(d), now, id)
          .run();
      } else {
        const result = await env.DB.prepare(
          "INSERT INTO applications (id, candidate_id, jd_id, data, created_at, updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(candidate_id, jd_id) DO NOTHING",
        )
          .bind(id, d.candidateId, d.jdId, JSON.stringify(d), now, now)
          .run();
        if (!result.meta.changes) {
          return json(
            {
              error:
                "This candidate is already linked to this JD. Edit the existing application.",
            },
            409,
          );
        }
      }
      invalidatePortalDataCache();
      return json({ id });
    }

    if (!kinds.includes(body.kind)) {
      return json({ error: "Invalid record type." }, 400);
    }

    if (ctx.isPartner && body.kind !== "jds") {
      return json(
        { error: "Only administrators can create or edit this record type." },
        403,
      );
    }

    if (ctx.isHr && body.kind !== "candidates") {
      return json(
        { error: "HR can only create candidates and update candidate status." },
        403,
      );
    }

    const d = recordSchema.parse(body.data);
    const validStatuses: Record<string, string[]> = {
      employees: ["Active", "On leave", "Exited"],
      candidates: [...candidateStatuses],
      jds: ["Open", "On hold", "Closed"],
      partners: ["Active", "Inactive"],
    };
    if (!validStatuses[body.kind].includes(d.status)) {
      return json({ error: "Choose a valid status." }, 400);
    }

    if (body.kind === "jds") {
      if (ctx.isPartner) {
        d.partnerId = ctx.partnerId!;
      }
      if (!d.partnerId || !d.description.trim()) {
        return json(
          { error: "Partner and job description are required." },
          400,
        );
      }
      if (
        d.salaryType === "Range" &&
        d.salaryMin &&
        d.salaryMax &&
        Number(d.salaryMax) < Number(d.salaryMin)
      ) {
        return json(
          { error: "Maximum monthly salary must be at least the minimum." },
          400,
        );
      }
      const p = await env.DB.prepare("SELECT kind FROM records WHERE id=?")
        .bind(d.partnerId)
        .first<{ kind: string }>();
      if (p?.kind !== "partners") {
        return json({ error: "Partner not found." }, 400);
      }
    }

    if (body.kind === "employees" && d.partnerIds.length > 0) {
      const uniqueIds = Array.from(new Set(d.partnerIds));
      const placeholders = uniqueIds.map(() => "?").join(",");
      const found = await env.DB.prepare(
        `SELECT id FROM records WHERE kind='partners' AND id IN (${placeholders})`,
      )
        .bind(...uniqueIds)
        .all<{ id: string }>();
      if ((found.results || []).length !== uniqueIds.length) {
        return json({ error: "Associated partner not found." }, 400);
      }
      d.partnerIds = uniqueIds;
    }

    const prefix: Record<string, string> = {
      employees: "EMP",
      candidates: "CAN",
      jds: "JD",
      partners: "PTR",
    };
    const id = body.id || prefix[body.kind] + "-" + crypto.randomUUID().toUpperCase();

    if (body.id) {
      const exists = await env.DB.prepare(
        "SELECT id, data FROM records WHERE id=? AND kind=?",
      )
        .bind(id, body.kind)
        .first<{ id: string; data: string }>();
      if (!exists) return json({ error: "Record not found." }, 404);
      if (ctx.isPartner && body.kind === "jds") {
        const existingJd = JSON.parse(exists.data) as { partnerId?: string };
        if (existingJd.partnerId !== ctx.partnerId) {
          return json(
            { error: "You can only edit your own job descriptions." },
            403,
          );
        }
      }
      let nextData: Record<string, unknown> = d;
      if (body.kind === "candidates") {
        const existingCand = JSON.parse(exists.data) as Record<string, unknown>;
        // Preserve original candidate owner metadata.
        nextData = {
          ...d,
          ownerUserId: existingCand.ownerUserId || "",
          ownerName: existingCand.ownerName || "",
          ownerEmail: existingCand.ownerEmail || "",
          ownerRole: existingCand.ownerRole || "",
        };
      }
      await env.DB.prepare(
        "UPDATE records SET data=?, updated_at=? WHERE id=?",
      )
        .bind(JSON.stringify(nextData), now, id)
        .run();
    } else {
      let createData: Record<string, unknown> = d;
      if (body.kind === "candidates") {
        createData = {
          ...d,
          ownerUserId: user.userId,
          ownerName: user.name || user.email,
          ownerEmail: user.email,
          ownerRole: ctx.isAdmin ? "admin" : "hr",
        };
      }
      await env.DB.prepare(
        "INSERT INTO records (id, kind, data, created_at, updated_at) VALUES (?,?,?,?,?)",
      )
        .bind(id, body.kind, JSON.stringify(createData), now, now)
        .run();
    }

    let hiredEmployeeId: string | undefined;
    if (body.kind === "candidates" && d.status === "Hired") {
      hiredEmployeeId = await syncHiredCandidateToEmployee(env.DB, id, d, now);
    }
    if (body.kind === "partners") {
      invalidatePartnerCache();
    }
    invalidatePortalDataCache();

    return json({ id, ...(hiredEmployeeId ? { employeeId: hiredEmployeeId } : {}) });
  } catch (e: any) {
    return json(
      {
        error:
          e.issues?.[0]?.message ||
          "Could not save. Please check your details and try again.",
      },
      400,
    );
  }
}
