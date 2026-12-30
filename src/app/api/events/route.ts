export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { verifyStaffRequest } from "@/lib/auth-server";
import { getFirebaseAdmin, writeAuditLog } from "@/lib/firebase-admin";

const eventSchema = z.object({
  mode: z.enum(["create", "update"]),
  id: z.string().optional(),
  category: z.enum(["college_hackathon", "national_hackathon", "club_event"]),
  title: z.string().trim().min(2).max(160),
  dateRange: z.string().trim().min(2).max(100),
  locationMode: z.string().trim().min(2).max(100),
  description: z.string().trim().min(4).max(1000),
  url: z.string().trim().url().optional().or(z.literal("")),
});

const mentorResourceSchema = z.object({
  mode: z.literal("mentor_resource"),
  id: z.string().min(1),
  mentorNotes: z.string().max(1000).default(""),
  resourceLinks: z
    .array(z.object({ label: z.string().trim().min(1).max(80), url: z.string().trim().url() }))
    .max(10)
    .default([]),
});

const deleteSchema = z.object({
  mode: z.literal("delete"),
  id: z.string().min(1),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const mode = (body as { mode?: string })?.mode;

  if (mode === "mentor_resource") {
    const auth = await verifyStaffRequest(request, "mentor");
    if (!auth.ok) return auth.response;
    const parsed = mentorResourceSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Invalid resource update." }, { status: 400 });
    const admin = getFirebaseAdmin()!;
    await admin.db.collection("events").doc(parsed.data.id).update({
      mentorNotes: parsed.data.mentorNotes,
      resourceLinks: parsed.data.resourceLinks,
      updatedAt: FieldValue.serverTimestamp(),
    });
    await writeAuditLog(admin.db, {
      action: "event.resources_updated",
      actorUid: auth.token.uid,
      actorEmail: auth.email,
      actorRole: auth.role,
      targetType: "event",
      targetId: parsed.data.id,
      summary: `Updated notes/links on event ${parsed.data.id}`,
    });
    return NextResponse.json({ ok: true });
  }

  const auth = await verifyStaffRequest(request, "admin");
  if (!auth.ok) return auth.response;
  const admin = getFirebaseAdmin()!;

  if (mode === "delete") {
    const parsed = deleteSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Invalid event ID." }, { status: 400 });
    await admin.db.collection("events").doc(parsed.data.id).delete();
    await writeAuditLog(admin.db, {
      action: "event.deleted",
      actorUid: auth.token.uid,
      actorEmail: auth.email,
      actorRole: auth.role,
      targetType: "event",
      targetId: parsed.data.id,
      summary: `Deleted event ${parsed.data.id}`,
    });
    return NextResponse.json({ ok: true });
  }

  const parsed = eventSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Please fill all required event fields." }, { status: 400 });
  const data = {
    category: parsed.data.category,
    title: parsed.data.title,
    dateRange: parsed.data.dateRange,
    locationMode: parsed.data.locationMode,
    description: parsed.data.description,
    url: parsed.data.url || "",
    updatedAt: FieldValue.serverTimestamp(),
  };

  if (parsed.data.mode === "update" && parsed.data.id) {
    await admin.db.collection("events").doc(parsed.data.id).update(data);
    await writeAuditLog(admin.db, {
      action: "event.updated",
      actorUid: auth.token.uid,
      actorEmail: auth.email,
      actorRole: auth.role,
      targetType: "event",
      targetId: parsed.data.id,
      summary: `Updated event: ${parsed.data.title}`,
    });
    return NextResponse.json({ ok: true, id: parsed.data.id });
  }

  const ref = await admin.db.collection("events").add({
    ...data,
    createdBy: auth.email,
    createdAt: FieldValue.serverTimestamp(),
  });
  await writeAuditLog(admin.db, {
    action: "event.created",
    actorUid: auth.token.uid,
    actorEmail: auth.email,
    actorRole: auth.role,
    targetType: "event",
    targetId: ref.id,
    summary: `Created event: ${parsed.data.title}`,
  });
  return NextResponse.json({ ok: true, id: ref.id });
}
