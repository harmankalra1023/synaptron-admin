export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { verifyStaffRequest } from "@/lib/auth-server";
import { getFirebaseAdmin, writeAuditLog } from "@/lib/firebase-admin";
import { deriveLevel } from "@/lib/utils";

const adminReviewSchema = z.object({
  mode: z.literal("admin"),
  submissionId: z.string().min(1),
  action: z.enum(["approve", "needs_revision"]),
  starsAwarded: z.number().int().min(0).max(500).default(0),
  published: z.boolean().default(false),
  feedback: z.string().max(1500).default(""),
});

const mentorNoteSchema = z.object({
  mode: z.literal("mentor"),
  submissionId: z.string().min(1),
  comment: z.string().trim().min(2).max(1200),
  flaggedForAdmin: z.boolean().optional(),
});

const deleteSchema = z.object({
  mode: z.literal("delete"),
  submissionId: z.string().min(1),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const mode = (body as { mode?: string })?.mode;

  if (mode === "mentor") {
    const auth = await verifyStaffRequest(request, "mentor");
    if (!auth.ok) return auth.response;
    const parsed = mentorNoteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid mentor feedback payload." }, { status: 400 });
    }
    const admin = getFirebaseAdmin()!;
    const ref = admin.db.collection("submissions").doc(parsed.data.submissionId);
    const snap = await ref.get();
    if (!snap.exists) {
      return NextResponse.json({ error: "Submission not found." }, { status: 404 });
    }
    const existingComments = Array.isArray(snap.data()?.mentorComments)
      ? snap.data()!.mentorComments
      : [];
    const newComment = {
      id: `${Date.now()}`,
      authorEmail: auth.email,
      authorName: auth.displayName,
      authorRole: auth.role,
      text: parsed.data.comment,
      createdAt: new Date().toISOString(),
    };
    await ref.update({
      mentorComments: [...existingComments, newComment],
      ...(typeof parsed.data.flaggedForAdmin === "boolean"
        ? { flaggedForAdmin: parsed.data.flaggedForAdmin }
        : {}),
    });
    await writeAuditLog(admin.db, {
      action: "submission.mentor_comment",
      actorUid: auth.token.uid,
      actorEmail: auth.email,
      actorRole: auth.role,
      targetType: "submission",
      targetId: parsed.data.submissionId,
      summary: `Added feedback note on submission ${parsed.data.submissionId}`,
    });
    return NextResponse.json({ ok: true });
  }

  if (mode === "delete") {
    const auth = await verifyStaffRequest(request, "admin");
    if (!auth.ok) return auth.response;
    const parsed = deleteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid submission ID." }, { status: 400 });
    }
    const admin = getFirebaseAdmin()!;
    await admin.db.collection("submissions").doc(parsed.data.submissionId).delete();
    await writeAuditLog(admin.db, {
      action: "submission.deleted",
      actorUid: auth.token.uid,
      actorEmail: auth.email,
      actorRole: auth.role,
      targetType: "submission",
      targetId: parsed.data.submissionId,
      summary: `Deleted submission ${parsed.data.submissionId}`,
    });
    return NextResponse.json({ ok: true });
  }

  const auth = await verifyStaffRequest(request, "admin");
  if (!auth.ok) return auth.response;
  const parsed = adminReviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid review payload." }, { status: 400 });
  }

  const admin = getFirebaseAdmin()!;
  const { submissionId, action, starsAwarded, published, feedback } = parsed.data;
  const targetStatus = action === "approve" ? "approved" : "needs_revision";
  const effectiveStars = action === "approve" ? starsAwarded : 0;
  const effectivePublished = action === "approve" ? published : false;

  const submissionRef = admin.db.collection("submissions").doc(submissionId);

  try {
    const result = await admin.db.runTransaction(async (tx) => {
      const subSnap = await tx.get(submissionRef);
      if (!subSnap.exists) throw new Error("NOT_FOUND");
      const sub = subSnap.data() || {};
      const userId = String(sub.userId || sub.authorUid || "");
      if (!userId) throw new Error("NO_OWNER");

      const prevStars = typeof sub.starsAwarded === "number" ? sub.starsAwarded : 0;
      const delta = effectiveStars - prevStars;

      const userRef = admin.db.collection("users").doc(userId);
      const userSnap = await tx.get(userRef);
      const current = typeof userSnap.data()?.synapStars === "number" ? (userSnap.data()!.synapStars as number) : 0;
      const nextBalance = Math.max(0, current + delta);
      const appliedDelta = nextBalance - current;

      tx.update(submissionRef, {
        status: targetStatus,
        starsAwarded: effectiveStars,
        published: effectivePublished,
        feedback: feedback.trim(),
        reviewedBy: auth.email,
        reviewedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (userSnap.exists) {
        if (appliedDelta !== 0) {
          tx.update(userRef, {
            synapStars: FieldValue.increment(appliedDelta),
            level: deriveLevel(nextBalance),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      } else {
        tx.set(
          userRef,
          {
            uid: userId,
            email: sub.userEmail || sub.authorEmail || "",
            displayName: sub.userName || sub.authorName || "Member",
            photoURL: null,
            role: "student",
            synapStars: Math.max(0, effectiveStars),
            level: deriveLevel(Math.max(0, effectiveStars)),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }

      if (appliedDelta !== 0) {
        const title = String(
          (sub.payload as Record<string, unknown> | undefined)?.title ||
            (sub.payload as Record<string, unknown> | undefined)?.ideaPitch ||
            sub.title ||
            "Submission"
        );
        const reason =
          prevStars === 0
            ? `Approved: ${title}`
            : `Review adjustment (${prevStars} → ${effectiveStars}): ${title}`;

        tx.set(admin.db.collection("starTransactions").doc(), {
          userId,
          submissionId,
          delta: appliedDelta,
          reason,
          awardedBy: auth.email,
          createdAt: FieldValue.serverTimestamp(),
        });

        tx.set(admin.db.collection("synapstars_ledger").doc(), {
          studentUid: userId,
          studentName: String(sub.userName || sub.authorName || "Member"),
          pointsDelta: appliedDelta,
          reason,
          submissionId,
          nominationId: null,
          awardedByUid: auth.token.uid,
          awardedByEmail: auth.email,
          createdAt: FieldValue.serverTimestamp(),
        });
      }

      return {
        userName: String(sub.userName || sub.authorName || "Member"),
        appliedDelta,
        nextBalance,
        level: deriveLevel(nextBalance),
        targetStatus,
      };
    });

    await writeAuditLog(admin.db, {
      action: `submission.${result.targetStatus}`,
      actorUid: auth.token.uid,
      actorEmail: auth.email,
      actorRole: auth.role,
      targetType: "submission",
      targetId: submissionId,
      summary: `${result.targetStatus} submission for ${result.userName} (${result.appliedDelta >= 0 ? "+" : ""}${result.appliedDelta} stars)`,
    });

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    if (err instanceof Error && err.message === "NOT_FOUND") {
      return NextResponse.json({ error: "Submission not found." }, { status: 404 });
    }
    console.error("[admin/submissions/review]", err);
    return NextResponse.json({ error: "Review transaction failed." }, { status: 500 });
  }
}
