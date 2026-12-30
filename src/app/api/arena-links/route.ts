export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { verifyStaffRequest } from "@/lib/auth-server";
import { getFirebaseAdmin, writeAuditLog } from "@/lib/firebase-admin";

const saveSchema = z.object({
  mode: z.enum(["create", "update"]),
  id: z.string().optional(),
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().min(2).max(400),
  url: z.string().trim().url(),
  category: z.enum(["hackathon", "practice", "competition"]).default("hackathon"),
  pinned: z.boolean().default(false),
});

export async function POST(request: Request) {
  const auth = await verifyStaffRequest(request, "admin");
  if (!auth.ok) return auth.response;
  const admin = getFirebaseAdmin()!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  if ((body as { mode?: string })?.mode === "delete") {
    const id = String((body as { id?: string }).id || "").trim();
    if (!id) return NextResponse.json({ error: "Link ID required." }, { status: 400 });
    await admin.db.collection("arena_links").doc(id).delete();
    await writeAuditLog(admin.db, {
      action: "arena_link.deleted",
      actorUid: auth.token.uid,
      actorEmail: auth.email,
      actorRole: auth.role,
      targetType: "arena_link",
      targetId: id,
      summary: `Deleted Arena link ${id}`,
    });
    return NextResponse.json({ ok: true });
  }

  const parsed = saveSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Enter valid title, description, and HTTPS URL." }, { status: 400 });
  const payload = {
    title: parsed.data.title,
    description: parsed.data.description,
    url: parsed.data.url,
    category: parsed.data.category,
    pinned: parsed.data.pinned,
    updatedAt: FieldValue.serverTimestamp(),
  };

  if (parsed.data.mode === "update" && parsed.data.id) {
    await admin.db.collection("arena_links").doc(parsed.data.id).update(payload);
    return NextResponse.json({ ok: true, id: parsed.data.id });
  }

  const ref = await admin.db.collection("arena_links").add(payload);
  await writeAuditLog(admin.db, {
    action: "arena_link.created",
    actorUid: auth.token.uid,
    actorEmail: auth.email,
    actorRole: auth.role,
    targetType: "arena_link",
    targetId: ref.id,
    summary: `Added Arena link: ${parsed.data.title}`,
  });
  return NextResponse.json({ ok: true, id: ref.id });
}
