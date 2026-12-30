export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { verifyStaffRequest } from "@/lib/auth-server";
import { getFirebaseAdmin, writeAuditLog } from "@/lib/firebase-admin";

const replySchema = z.object({
  action: z.literal("reply"),
  doubtId: z.string().min(1),
  answer: z.string().trim().min(2).max(2000),
  publishAsFaq: z.boolean().default(false),
  faqCategory: z.string().trim().max(40).default("General"),
});

const statusSchema = z.object({
  action: z.literal("status"),
  doubtId: z.string().min(1),
  status: z.enum(["pending", "in_progress", "answered"]),
});

const deleteSchema = z.object({
  action: z.literal("delete"),
  doubtId: z.string().min(1),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const action = (body as { action?: string })?.action;

  if (action === "delete") {
    const auth = await verifyStaffRequest(request, "admin");
    if (!auth.ok) return auth.response;
    const parsed = deleteSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Invalid doubt ID." }, { status: 400 });
    const admin = getFirebaseAdmin()!;
    await admin.db.collection("doubts").doc(parsed.data.doubtId).delete();
    await writeAuditLog(admin.db, {
      action: "doubt.deleted",
      actorUid: auth.token.uid,
      actorEmail: auth.email,
      actorRole: auth.role,
      targetType: "doubt",
      targetId: parsed.data.doubtId,
      summary: `Deleted student doubt ${parsed.data.doubtId}`,
    });
    return NextResponse.json({ ok: true });
  }

  if (action === "status") {
    const auth = await verifyStaffRequest(request, "mentor");
    if (!auth.ok) return auth.response;
    const parsed = statusSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Invalid status update." }, { status: 400 });
    const admin = getFirebaseAdmin()!;
    await admin.db.collection("doubts").doc(parsed.data.doubtId).update({
      status: parsed.data.status,
      updatedAt: FieldValue.serverTimestamp(),
    });
    await writeAuditLog(admin.db, {
      action: "doubt.status_changed",
      actorUid: auth.token.uid,
      actorEmail: auth.email,
      actorRole: auth.role,
      targetType: "doubt",
      targetId: parsed.data.doubtId,
      summary: `Marked doubt as ${parsed.data.status}`,
    });
    return NextResponse.json({ ok: true });
  }

  const auth = await verifyStaffRequest(request, "mentor");
  if (!auth.ok) return auth.response;
  const parsed = replySchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Please enter a valid answer." }, { status: 400 });

  const admin = getFirebaseAdmin()!;
  const doubtRef = admin.db.collection("doubts").doc(parsed.data.doubtId);
  const snap = await doubtRef.get();
  if (!snap.exists) return NextResponse.json({ error: "Doubt not found." }, { status: 404 });

  let publishedFaqId: string | null = snap.data()?.publishedFaqId || null;
  if (parsed.data.publishAsFaq && !publishedFaqId) {
    const questionText = String(snap.data()?.question || "");
    const keywords = questionText
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2)
      .slice(0, 8);
    const faqRef = await admin.db.collection("faqs").add({
      question: questionText,
      answer: parsed.data.answer,
      keywords,
      category: parsed.data.faqCategory || "General",
      published: true,
      sourceDoubtId: parsed.data.doubtId,
      updatedBy: auth.email,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    publishedFaqId = faqRef.id;
  }

  await doubtRef.update({
    status: "answered",
    answer: parsed.data.answer,
    answeredBy: auth.email,
    answeredByName: auth.displayName,
    publishedFaqId,
    answeredAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  await writeAuditLog(admin.db, {
    action: "doubt.answered",
    actorUid: auth.token.uid,
    actorEmail: auth.email,
    actorRole: auth.role,
    targetType: "doubt",
    targetId: parsed.data.doubtId,
    summary: `Answered doubt${parsed.data.publishAsFaq ? " & published as FAQ" : ""}`,
  });

  return NextResponse.json({ ok: true, publishedFaqId });
}
