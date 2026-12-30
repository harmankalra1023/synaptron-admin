export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { verifyStaffRequest } from "@/lib/auth-server";
import { getFirebaseAdmin, writeAuditLog } from "@/lib/firebase-admin";

const memberSchema = z.object({
  name: z.string().trim().min(1).max(80),
  badges: z.array(z.string().trim().min(1).max(40)).max(5).optional(),
});

const rosterSchema = z.object({
  coreTeam: z.array(memberSchema).min(1).max(50),
  buildboxTeam: z.array(memberSchema).min(1).max(50),
});

export async function POST(request: Request) {
  const auth = await verifyStaffRequest(request, "admin");
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = rosterSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid roster payload." }, { status: 400 });

  const admin = getFirebaseAdmin()!;
  const batch = admin.db.batch();

  batch.set(
    admin.db.collection("roster").doc("main"),
    {
      coreTeam: parsed.data.coreTeam,
      buildboxTeam: parsed.data.buildboxTeam,
      updatedBy: auth.email,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  // Sync `team/{id}` collection cleanly
  const existingTeam = await admin.db.collection("team").get();
  existingTeam.docs.forEach((d) => batch.delete(d.ref));

  parsed.data.coreTeam.forEach((m, i) => {
    batch.set(admin.db.collection("team").doc(`core-${String(i + 1).padStart(2, "0")}`), {
      order: i + 1,
      name: m.name,
      group: "core",
      badges: m.badges || [],
      active: true,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });

  parsed.data.buildboxTeam.forEach((m, i) => {
    batch.set(admin.db.collection("team").doc(`buildbox-${String(i + 1).padStart(2, "0")}`), {
      order: i + 1,
      name: m.name,
      group: "buildbox",
      badges: m.badges || [],
      active: true,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });

  await batch.commit();

  await writeAuditLog(admin.db, {
    action: "roster.updated",
    actorUid: auth.token.uid,
    actorEmail: auth.email,
    actorRole: auth.role,
    targetType: "roster",
    targetId: "main",
    summary: `Updated Avengers roster (${parsed.data.coreTeam.length} Core, ${parsed.data.buildboxTeam.length} BUILDBOX)`,
  });

  return NextResponse.json({ ok: true });
}
