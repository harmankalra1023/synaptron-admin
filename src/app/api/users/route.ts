export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { verifyStaffRequest } from "@/lib/auth-server";
import { isPrimaryOwnerEmail } from "@/lib/env";
import { getFirebaseAdmin, writeAuditLog } from "@/lib/firebase-admin";
import { deriveLevel } from "@/lib/utils";

const starsSchema = z.object({
  mode: z.literal("stars"),
  userId: z.string().min(1),
  delta: z.number().int().min(-500).max(500).refine((n) => n !== 0, "Delta cannot be zero"),
  reason: z.string().trim().min(3).max(400),
});

const roleSchema = z.object({
  mode: z.literal("role"),
  userId: z.string().min(1),
  role: z.enum(["student", "mentor", "admin"]),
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

  const admin = getFirebaseAdmin()!;
  const mode = (body as { mode?: string })?.mode;

  if (mode === "role") {
    const parsed = roleSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Invalid role payload." }, { status: 400 });

    const userRef = admin.db.collection("users").doc(parsed.data.userId);
    const snap = await userRef.get();
    if (!snap.exists) return NextResponse.json({ error: "User not found." }, { status: 404 });
    const targetEmail = String(snap.data()?.email || "").toLowerCase();

    if (isPrimaryOwnerEmail(targetEmail)) {
      return NextResponse.json(
        { error: "Primary owner account cannot be modified or demoted." },
        { status: 403 }
      );
    }

    await userRef.update({
      role: parsed.data.role,
      updatedAt: FieldValue.serverTimestamp(),
    });

    await writeAuditLog(admin.db, {
      action: "role.changed",
      actorUid: auth.token.uid,
      actorEmail: auth.email,
      actorRole: auth.role,
      targetType: "user",
      targetId: parsed.data.userId,
      summary: `Set role of ${targetEmail} to ${parsed.data.role}`,
    });

    return NextResponse.json({ ok: true });
  }

  const parsed = starsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter non-zero points (-500 to 500) and a reason." }, { status: 400 });
  }

  const userRef = admin.db.collection("users").doc(parsed.data.userId);
  try {
    const result = await admin.db.runTransaction(async (tx) => {
      const snap = await tx.get(userRef);
      if (!snap.exists) throw new Error("NOT_FOUND");
      const u = snap.data() || {};
      const cur = typeof u.synapStars === "number" ? (u.synapStars as number) : 0;
      const next = Math.max(0, cur + parsed.data.delta);
      const applied = next - cur;

      tx.update(userRef, {
        synapStars: next,
        level: deriveLevel(next),
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.set(admin.db.collection("starTransactions").doc(), {
        userId: parsed.data.userId,
        submissionId: null,
        delta: applied,
        reason: parsed.data.reason,
        awardedBy: auth.email,
        createdAt: FieldValue.serverTimestamp(),
      });

      tx.set(admin.db.collection("synapstars_ledger").doc(), {
        studentUid: parsed.data.userId,
        studentName: String(u.displayName || u.email || "Member"),
        pointsDelta: applied,
        reason: parsed.data.reason,
        submissionId: null,
        nominationId: null,
        awardedByUid: auth.token.uid,
        awardedByEmail: auth.email,
        createdAt: FieldValue.serverTimestamp(),
      });

      return { name: String(u.displayName || u.email), applied, next, level: deriveLevel(next) };
    });

    await writeAuditLog(admin.db, {
      action: "stars.manual_adjust",
      actorUid: auth.token.uid,
      actorEmail: auth.email,
      actorRole: auth.role,
      targetType: "user",
      targetId: parsed.data.userId,
      summary: `Adjusted ${result.name} by ${result.applied >= 0 ? "+" : ""}${result.applied} stars (${parsed.data.reason})`,
    });

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    if (err instanceof Error && err.message === "NOT_FOUND") {
      return NextResponse.json({ error: "User not found." }, { status: 404 });
    }
    return NextResponse.json({ error: "Star adjustment failed." }, { status: 500 });
  }
}
