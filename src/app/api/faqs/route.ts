export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { verifyStaffRequest } from "@/lib/auth-server";
import { getFirebaseAdmin, writeAuditLog } from "@/lib/firebase-admin";

const faqSchema = z.object({
  mode: z.enum(["create", "update"]),
  id: z.string().optional(),
  question: z.string().trim().min(4).max(300),
  answer: z.string().trim().min(4).max(2000),
  category: z.string().trim().max(40).default("General"),
  keywords: z.array(z.string().trim().min(1).max(30)).max(15).default([]),
  published: z.boolean().default(true),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const mode = (body as { mode?: string })?.mode;

  if (mode === "delete") {
    const auth = await verifyStaffRequest(request, "admin");
    if (!auth.ok) return auth.response;
    const id = String((body as { id?: string }).id || "").trim();
    if (!id) return NextResponse.json({ error: "FAQ ID required." }, { status: 400 });
    const admin = getFirebaseAdmin()!;
    await admin.db.collection("faqs").doc(id).delete();
    await writeAuditLog(admin.db, {
      action: "faq.deleted",
      actorUid: auth.token.uid,
      actorEmail: auth.email,
      actorRole: auth.role,
      targetType: "faq",
      targetId: id,
      summary: `Deleted FAQ ${id}`,
    });
    return NextResponse.json({ ok: true });
  }

  const auth = await verifyStaffRequest(request, "mentor");
  if (!auth.ok) return auth.response;
  const parsed = faqSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Enter valid question and plain-English answer." }, { status: 400 });

  const admin = getFirebaseAdmin()!;
  const data = {
    question: parsed.data.question,
    answer: parsed.data.answer,
    category: parsed.data.category || "General",
    keywords: parsed.data.keywords,
    published: parsed.data.published,
    updatedBy: auth.email,
    updatedAt: FieldValue.serverTimestamp(),
  };

  if (parsed.data.mode === "update" && parsed.data.id) {
    await admin.db.collection("faqs").doc(parsed.data.id).update(data);
    await writeAuditLog(admin.db, {
      action: "faq.updated",
      actorUid: auth.token.uid,
      actorEmail: auth.email,
      actorRole: auth.role,
      targetType: "faq",
      targetId: parsed.data.id,
      summary: `Updated FAQ: ${parsed.data.question}`,
    });
    return NextResponse.json({ ok: true, id: parsed.data.id });
  }

  const ref = await admin.db.collection("faqs").add({
    ...data,
    createdBy: auth.email,
    createdAt: FieldValue.serverTimestamp(),
  });
  await writeAuditLog(admin.db, {
    action: "faq.created",
    actorUid: auth.token.uid,
    actorEmail: auth.email,
    actorRole: auth.role,
    targetType: "faq",
    targetId: ref.id,
    summary: `Published FAQ: ${parsed.data.question}`,
  });
  return NextResponse.json({ ok: true, id: ref.id });
}
