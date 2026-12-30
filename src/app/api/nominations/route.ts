export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { verifyStaffRequest } from "@/lib/auth-server";
import { getFirebaseAdmin, writeAuditLog } from "@/lib/firebase-admin";
import { deriveLevel } from "@/lib/utils";

const createNomSchema = z.object({
  mode: z.literal("create"),
  targetUserId: z.string().min(1),
  suggestedStars: z.number().int().min(1).max(200),
  reason: z.string().trim().min(4).max(500),
});

const resolveNomSchema = z.object({
  mode: z.literal("resolve"),
  nominationId: z.string().min(1),
  decision: z.enum(["approve", "reject"]),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const mode = (body as { mode?: string })?.mode;

  if (mode === "create") {
    const auth = await verifyStaffRequest(request, "mentor");
    if (!auth.ok) return auth.response;
    const parsed = createNomSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Provide valid student, points (1–200), and reason." }, { status: 400 });
    }
    const admin = getFirebaseAdmin()!;
    const userSnap = await admin.db.collection("users").doc(parsed.data.targetUserId).get();
    if (!userSnap.exists) return NextResponse.json({ error: "Student not found." }, { status: 404 });
    const u = userSnap.data() || {};
    const docRef = await admin.db.collection("starNominations").add({
      targetUserId: parsed.data.targetUserId,
      targetUserEmail: String(u.email || ""),
      targetUserName: String(u.displayName || u.email || "Member"),
      suggestedStars: parsed.data.suggestedStars,
      reason: parsed.data.reason,
      nominatedByEmail: auth.email,
      nominatedByName: auth.displayName,
      status: "pending",
      resolvedBy: null,
      createdAt: FieldValue.serverTimestamp(),
      resolvedAt: null,
    });
    await writeAuditLog(admin.db, {
      action: "nomination.created",
      actorUid: auth.token.uid,
      actorEmail: auth.email,
      actorRole: auth.role,
      targetType: "nomination",
      targetId: docRef.id,
      summary: `Nominated ${u.displayName || u.email} for +${parsed.data.suggestedStars} stars`,
    });
    return NextResponse.json({ ok: true, id: docRef.id });
  }

  const auth = await verifyStaffRequest(request, "admin");
  if (!auth.ok) return auth.response;
  const parsed = resolveNomSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid resolve request." }, { status: 400 });

  const admin = getFirebaseAdmin()!;
  const nomRef = admin.db.collection("starNominations").doc(parsed.data.nominationId);

  try {
    await admin.db.runTransaction(async (tx) => {
      const snap = await tx.get(nomRef);
      if (!snap.exists) throw new Error("NOT_FOUND");
      const nom = snap.data() || {};
      if (nom.status !== "pending") throw new Error("ALREADY_RESOLVED");

      tx.update(nomRef, {
        status: parsed.data.decision === "approve" ? "approved" : "rejected",
        resolvedBy: auth.email,
        resolvedAt: FieldValue.serverTimestamp(),
      });

      if (parsed.data.decision === "approve") {
        const targetUid = String(nom.targetUserId || "");
        const stars = Number(nom.suggestedStars || 0);
        const userRef = admin.db.collection("users").doc(targetUid);
        const uSnap = await tx.get(userRef);
        const cur = typeof uSnap.data()?.synapStars === "number" ? (uSnap.data()!.synapStars as number) : 0;
        const next = cur + stars;

        tx.update(userRef, {
          synapStars: FieldValue.increment(stars),
          level: deriveLevel(next),
          updatedAt: FieldValue.serverTimestamp(),
        });

        const reason = `Mentor nomination: ${String(nom.reason || "")}`;
        tx.set(admin.db.collection("starTransactions").doc(), {
          userId: targetUid,
          submissionId: null,
          delta: stars,
          reason,
          awardedBy: auth.email,
          createdAt: FieldValue.serverTimestamp(),
        });

        tx.set(admin.db.collection("synapstars_ledger").doc(), {
          studentUid: targetUid,
          studentName: String(nom.targetUserName || "Member"),
          pointsDelta: stars,
          reason,
          submissionId: null,
          nominationId: parsed.data.nominationId,
          awardedByUid: auth.token.uid,
          awardedByEmail: auth.email,
          createdAt: FieldValue.serverTimestamp(),
        });
      }
    });

    await writeAuditLog(admin.db, {
      action: `nomination.${parsed.data.decision}`,
      actorUid: auth.token.uid,
      actorEmail: auth.email,
      actorRole: auth.role,
      targetType: "nomination",
      targetId: parsed.data.nominationId,
      summary: `${parsed.data.decision} nomination ${parsed.data.nominationId}`,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof Error && err.message === "NOT_FOUND") {
      return NextResponse.json({ error: "Nomination not found." }, { status: 404 });
    }
    if (err instanceof Error && err.message === "ALREADY_RESOLVED") {
      return NextResponse.json({ error: "Nomination was already resolved." }, { status: 409 });
    }
    return NextResponse.json({ error: "Failed resolving nomination." }, { status: 500 });
  }
}
