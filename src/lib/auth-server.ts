import type { DecodedIdToken } from "firebase-admin/auth";
import { NextResponse } from "next/server";
import { getMissingAdminKeys, isOwnerEmailServer, isPrimaryOwnerEmail } from "@/lib/env";
import { getFirebaseAdmin } from "@/lib/firebase-admin";
import type { UserRole } from "@/lib/types";

const RANK: Record<UserRole, number> = {
  student: 1,
  mentor: 2,
  admin: 3,
  owner: 4,
};

export interface StaffAuthResult {
  ok: true;
  token: DecodedIdToken;
  email: string;
  displayName: string;
  role: UserRole;
  isPrimaryOwner: boolean;
  isAdmin: boolean;
}

export async function verifyStaffRequest(
  request: Request,
  minRole: "mentor" | "admin" = "mentor"
): Promise<StaffAuthResult | { ok: false; response: NextResponse }> {
  const admin = getFirebaseAdmin();
  if (!admin) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Firebase Admin is not configured.", missingKeys: getMissingAdminKeys() },
        { status: 503 }
      ),
    };
  }

  const header = request.headers.get("authorization") || "";
  if (!header.toLowerCase().startsWith("bearer ")) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Sign-in required." }, { status: 401 }),
    };
  }

  const idToken = header.slice(7).trim();
  let decoded: DecodedIdToken;
  try {
    decoded = await admin.auth.verifyIdToken(idToken, true);
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "Session expired. Please sign in again." }, { status: 401 }),
    };
  }

  const email = (decoded.email || "").trim().toLowerCase();
  if (!email || decoded.email_verified !== true) {
    return {
      ok: false,
      response: NextResponse.json({ error: "A verified Google email is required." }, { status: 403 }),
    };
  }

  const isPrimaryOwner = isPrimaryOwnerEmail(email);
  const isAllowlistedAdmin = !isPrimaryOwner && isOwnerEmailServer(email);
  let role: UserRole = isPrimaryOwner ? "owner" : isAllowlistedAdmin ? "admin" : "student";

  if (!isPrimaryOwner && !isAllowlistedAdmin) {
    const snap = await admin.db.collection("users").doc(decoded.uid).get();
    const stored = snap.data()?.role;
    if (stored === "owner" || stored === "admin" || stored === "mentor") {
      role = stored;
    }
  }

  if (RANK[role] < RANK[minRole]) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            minRole === "admin"
              ? "Admin or Owner access required."
              : "Mentor, Admin, or Owner access required.",
        },
        { status: 403 }
      ),
    };
  }

  return {
    ok: true,
    token: decoded,
    email,
    displayName:
      (typeof decoded.name === "string" && decoded.name.trim()) ||
      email.split("@")[0],
    role,
    isPrimaryOwner,
    isAdmin: role === "admin" || role === "owner",
  };
}
