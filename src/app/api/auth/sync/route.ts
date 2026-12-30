export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { verifyStaffRequest } from "@/lib/auth-server";
import { getFirebaseAdmin } from "@/lib/firebase-admin";
import { deriveLevel } from "@/lib/utils";

export async function POST(request: Request) {
  const auth = await verifyStaffRequest(request, "mentor");
  if (!auth.ok) return auth.response;

  const admin = getFirebaseAdmin();
  if (!admin) {
    return NextResponse.json({ error: "Firebase Admin is not configured." }, { status: 503 });
  }

  const ref = admin.db.collection("users").doc(auth.token.uid);
  const profile = await admin.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.data() || {};
    const stars = typeof existing.synapStars === "number" ? existing.synapStars : 0;
    const photoURL = typeof auth.token.picture === "string" ? auth.token.picture : null;

    tx.set(
      ref,
      {
        uid: auth.token.uid,
        email: auth.email,
        displayName: existing.displayName || auth.displayName,
        photoURL: photoURL ?? existing.photoURL ?? null,
        role: auth.role,
        synapStars: stars,
        level: deriveLevel(stars),
        updatedAt: FieldValue.serverTimestamp(),
        lastLoginAt: FieldValue.serverTimestamp(),
        ...(snap.exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
      },
      { merge: true }
    );

    return {
      uid: auth.token.uid,
      email: auth.email,
      displayName: String(existing.displayName || auth.displayName),
      photoURL: photoURL ?? (existing.photoURL as string | null) ?? null,
      role: auth.role,
      synapStars: stars,
      level: deriveLevel(stars),
      isPrimaryOwner: auth.isPrimaryOwner,
    };
  });

  return NextResponse.json({ ok: true, profile });
}
