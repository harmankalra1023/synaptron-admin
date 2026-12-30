import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";
import { getMissingAdminKeys } from "@/lib/env";

let cached: { app: App; auth: Auth; db: Firestore } | null = null;

function formatKey(raw: string): string {
  return raw.replace(/^"|"$/g, "").replace(/\\n/g, "\n");
}

export function getFirebaseAdmin() {
  if (cached) return cached;
  if (getMissingAdminKeys().length > 0) return null;

  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID!.trim();
  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL!.trim();
  const privateKey = formatKey(process.env.FIREBASE_ADMIN_PRIVATE_KEY!.trim());

  const app =
    getApps().length > 0
      ? getApps()[0]
      : initializeApp({
          credential: cert({ projectId, clientEmail, privateKey }),
          projectId,
        });

  cached = { app, auth: getAuth(app), db: getFirestore(app) };
  return cached;
}

export async function writeAuditLog(
  db: Firestore,
  entry: {
    action: string;
    actorUid: string;
    actorEmail: string;
    actorRole: string;
    targetType: string;
    targetId?: string | null;
    summary: string;
    meta?: Record<string, unknown>;
  }
) {
  try {
    await db.collection("audit_logs").add({
      action: entry.action,
      actorUid: entry.actorUid,
      actorEmail: entry.actorEmail,
      actorRole: entry.actorRole,
      targetType: entry.targetType,
      targetId: entry.targetId || null,
      summary: entry.summary,
      meta: entry.meta || null,
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (err) {
    console.warn("[admin audit_logs] Write warning:", err);
  }
}
