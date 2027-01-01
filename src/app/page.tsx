"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import {
  ArrowUpRight,
  Award,
  Calendar,
  FileCheck2,
  HelpCircle,
  LayoutDashboard,
  Link2,
  Loader2,
  LogOut,
  Menu,
  MessageSquareMore,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
} from "firebase/firestore";
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import {
  getMissingClientKeys,
  getStudentSiteUrl,
  OWNER_EMAIL,
} from "@/lib/env";
import { createGoogleProvider, getFirebaseClient } from "@/lib/firebase-client";
import { DEFAULT_BUILDBOX_TEAM, DEFAULT_CORE_TEAM } from "@/lib/team";
import { parseTinkercadUrl } from "@/lib/tinkercad";
import type {
  ArenaLinkDoc,
  AuditLogEntry,
  ClubEvent,
  DoubtDoc,
  EventCategory,
  FaqDoc,
  LedgerEntry,
  StarNomination,
  SubmissionDoc,
  TeamMember,
  UserProfile,
} from "@/lib/types";
import { cn, deriveLevel, formatDate, safeHttpsUrl } from "@/lib/utils";

type TabId =
  | "overview"
  | "submissions"
  | "doubts"
  | "nominations"
  | "events"
  | "faqs"
  | "roster"
  | "members";

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }>; adminOnly?: boolean }> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "submissions", label: "Submissions", icon: FileCheck2 },
  { id: "doubts", label: "Doubts", icon: MessageSquareMore },
  { id: "nominations", label: "SynapStars", icon: Sparkles },
  { id: "events", label: "Events & Hackathons", icon: Calendar },
  { id: "faqs", label: "FAQs", icon: HelpCircle },
  { id: "roster", label: "Avengers Roster", icon: Award, adminOnly: true },
  { id: "members", label: "Members & Logs", icon: Users, adminOnly: true },
];

export default function AdminPortalPage() {
  const missingKeys = useMemo(() => getMissingClientKeys(), []);
  const studentUrl = getStudentSiteUrl();

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [tab, setTab] = useState<TabId>("overview");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<{ type: "ok" | "err"; msg: string } | null>(null);
  const [dbError, setDbError] = useState<string | null>(null);

  // Live Firestore collections
  const [submissions, setSubmissions] = useState<SubmissionDoc[]>([]);
  const [doubts, setDoubts] = useState<DoubtDoc[]>([]);
  const [nominations, setNominations] = useState<StarNomination[]>([]);
  const [events, setEvents] = useState<ClubEvent[]>([]);
  const [arenaLinks, setArenaLinks] = useState<ArenaLinkDoc[]>([]);
  const [faqs, setFaqs] = useState<FaqDoc[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [coreTeam, setCoreTeam] = useState<TeamMember[]>(DEFAULT_CORE_TEAM);
  const [buildboxTeam, setBuildboxTeam] = useState<TeamMember[]>(DEFAULT_BUILDBOX_TEAM);

  const notify = useCallback((type: "ok" | "err", msg: string) => {
    setToast({ type, msg });
    setTimeout(() => setToast((cur) => (cur?.msg === msg ? null : cur)), 3800);
  }, []);

  const apiCall = useCallback(
    async (path: string, body: Record<string, unknown>) => {
      if (!user) throw new Error("Not signed in.");
      const token = await user.getIdToken();
      const res = await fetch(path, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
      return data;
    },
    [user]
  );

  // Sync Firebase Auth + server staff role check
  useEffect(() => {
    const services = getFirebaseClient();
    if (!services) {
      setAuthReady(true);
      return;
    }

    const unsub = onAuthStateChanged(services.auth, async (fbUser) => {
      setUser(fbUser);
      setAuthError(null);
      if (!fbUser) {
        setProfile(null);
        setAuthReady(true);
        return;
      }

      try {
        const token = await fbUser.getIdToken();
        const res = await fetch("/api/auth/sync", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setProfile(null);
          setAuthError(data.error || "Only Synaptron Mentors, Admins, and the Owner can access this portal.");
        } else {
          setProfile(data.profile as UserProfile);
        }
      } catch {
        setAuthError("Could not reach the server to verify staff access.");
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, []);

  const isStaff = profile && (profile.role === "mentor" || profile.role === "admin" || profile.role === "owner");
  const isAdmin = profile && (profile.role === "admin" || profile.role === "owner");

  // Live Firestore subscriptions once verified as staff
  useEffect(() => {
    if (!isStaff) return;
    const services = getFirebaseClient();
    if (!services) return;
    const db = services.db;

    const onErr = (label: string) => (err: Error) => {
      console.error(`[admin-portal] Failed reading ${label}:`, err);
      setDbError(`Could not read "${label}": ${err.message}. Check published Firestore rules.`);
    };

    const unsubs = [
      onSnapshot(query(collection(db, "submissions"), orderBy("createdAt", "desc")), (s) => {
        setSubmissions(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SubmissionDoc, "id">) })));
        setDbError(null);
      }, onErr("submissions")),
      onSnapshot(query(collection(db, "doubts"), orderBy("createdAt", "desc")), (s) =>
        setDoubts(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DoubtDoc, "id">) }))),
        onErr("doubts")
      ),
      onSnapshot(query(collection(db, "starNominations"), orderBy("createdAt", "desc")), (s) =>
        setNominations(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StarNomination, "id">) }))),
        onErr("starNominations")
      ),
      onSnapshot(query(collection(db, "events"), orderBy("createdAt", "desc")), (s) =>
        setEvents(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ClubEvent, "id">) }))),
        onErr("events")
      ),
      onSnapshot(collection(db, "arena_links"), (s) =>
        setArenaLinks(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ArenaLinkDoc, "id">) }))),
        onErr("arena_links")
      ),
      onSnapshot(collection(db, "faqs"), (s) =>
        setFaqs(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FaqDoc, "id">) }))),
        onErr("faqs")
      ),
      onSnapshot(collection(db, "users"), (s) =>
        setUsers(
          s.docs
            .map((d) => ({ ...(d.data() as UserProfile), uid: d.id, level: deriveLevel(Number(d.data()?.synapStars || 0)) }))
            .sort((a, b) => (b.synapStars || 0) - (a.synapStars || 0))
        ),
        onErr("users")
      ),
      onSnapshot(doc(db, "roster", "main"), (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        if (Array.isArray(d.coreTeam)) setCoreTeam(d.coreTeam);
        if (Array.isArray(d.buildboxTeam)) setBuildboxTeam(d.buildboxTeam);
      }, onErr("roster")),
    ];

    if (isAdmin) {
      unsubs.push(
        onSnapshot(query(collection(db, "synapstars_ledger"), orderBy("createdAt", "desc")), (s) =>
          setLedger(s.docs.slice(0, 50).map((d) => ({ id: d.id, ...(d.data() as Omit<LedgerEntry, "id">) }))),
          onErr("synapstars_ledger")
        ),
        onSnapshot(query(collection(db, "audit_logs"), orderBy("createdAt", "desc")), (s) =>
          setAuditLogs(s.docs.slice(0, 50).map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogEntry, "id">) }))),
          onErr("audit_logs")
        )
      );
    }

    return () => unsubs.forEach((u) => u());
  }, [isStaff, isAdmin]);

  const handleSignIn = async () => {
    const services = getFirebaseClient();
    if (!services) return;
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(services.auth, createGoogleProvider());
    } catch (err) {
      console.error(err);
      setAuthError("Sign-in popup was cancelled or blocked. Please try again.");
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    const services = getFirebaseClient();
    if (services) await signOut(services.auth);
    setProfile(null);
    setUser(null);
    setAuthError(null);
  };

  // Setup screen if .env.local missing
  if (missingKeys.length > 0) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6">
        <div className="panel-card max-w-xl w-full p-8 space-y-5">
          <Image
            src="/images/synaptron-logo-transparent.png"
            alt="Synaptron"
            width={220}
            height={126}
            priority
            className="h-14 w-auto object-contain"
          />
          <div className="space-y-1.5">
            <h1 className="font-display text-2xl font-bold text-[#F4F6FC]">
              Connect Shared Firebase Project
            </h1>
            <p className="text-sm text-[#A8B0C8]">
              Copy <code className="text-[#00F2FE]">.env.example</code> to{" "}
              <code className="text-[#00F2FE]">.env.local</code> using the same Firebase project as the student site, then restart the server.
            </p>
          </div>
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-[#A8B0C8]">Missing keys:</p>
            <div className="flex flex-wrap gap-2">
              {missingKeys.map((k) => (
                <code
                  key={k}
                  className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 text-xs text-amber-200"
                >
                  {k}
                </code>
              ))}
            </div>
          </div>
          <p className="text-xs text-[#7D85A0]">
            Protected primary owner: <span className="text-[#00F2FE]">{OWNER_EMAIL}</span>. See <code className="text-[#F4F6FC]">SETUP.md</code> for Spark free-tier &amp; dual Vercel deployment steps.
          </p>
        </div>
      </main>
    );
  }

  // Loading auth state
  if (!authReady) {
    return (
      <main className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-[#00F2FE]" />
      </main>
    );
  }

  // Sign-In Gate / 403 Restricted Gate
  if (!user || !isStaff) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0"
          style={{
            background:
              "radial-gradient(circle at 25% 25%, rgba(0,242,254,0.12), transparent 45%), radial-gradient(circle at 75% 75%, rgba(232,28,255,0.11), transparent 48%)",
          }}
        />
        <div className="relative z-10 panel-card max-w-md w-full p-8 text-center space-y-6">
          <Image
            src="/images/synaptron-logo-transparent.png"
            alt="Synaptron"
            width={260}
            height={148}
            priority
            className="h-20 w-auto mx-auto object-contain"
          />
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#00F2FE]/30 bg-[#00F2FE]/10 px-3 py-1 text-[11px] font-medium text-[#00F2FE]">
              Admin &amp; Mentor Portal
            </span>
            <h1 className="font-display text-2xl font-bold text-[#F4F6FC] pt-1">
              {user && authError ? "Access Restricted" : "Staff Sign-In"}
            </h1>
            <p className="text-sm text-[#A8B0C8]">
              {user && authError
                ? authError
                : "Sign in with your verified Google account assigned as Mentor, Admin, or Owner."}
            </p>
          </div>

          {user && authError ? (
            <div className="space-y-3">
              <div className="flex items-center justify-center gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>Signed in as {user.email} (HTTP 403)</span>
              </div>
              <button type="button" onClick={handleSignOut} className="btn-ghost w-full">
                <LogOut className="h-4 w-4" />
                Sign out &amp; switch account
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleSignIn}
              disabled={signingIn}
              className="btn-grad w-full py-3"
            >
              {signingIn && <Loader2 className="h-4 w-4 animate-spin" />}
              {signingIn ? "Opening Google..." : "Sign in with Google"}
            </button>
          )}

          <a
            href={studentUrl}
            className="inline-flex items-center gap-1 text-xs text-[#7D85A0] hover:text-[#F4F6FC] transition"
          >
            ← Back to Club Site
          </a>
        </div>
      </main>
    );
  }

  const pendingSubs = submissions.filter((s) => s.status === "pending").length;
  const openDoubts = doubts.filter((d) => d.status !== "answered").length;
  const pendingNoms = nominations.filter((n) => n.status === "pending").length;

  const visibleNav = NAV_ITEMS.filter((n) => !n.adminOnly || isAdmin);

  return (
    <div className="min-h-screen flex bg-[#060711] text-[#F4F6FC]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-white/[0.08] bg-[#080A18]/85 p-5 gap-6 sticky top-0 h-screen">
        <div className="flex items-center gap-2.5">
          <Image
            src="/images/synaptron-logo-transparent.png"
            alt="Synaptron"
            width={110}
            height={63}
            priority
            className="h-9 w-auto object-contain"
          />
          <div className="min-w-0">
            <p className="font-display text-sm font-bold leading-tight">Synaptron</p>
            <p className="text-[10px] uppercase tracking-wider text-[#00F2FE]">
              {profile.role} portal
            </p>
          </div>
        </div>

        <nav className="flex-1 space-y-1">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const badge =
              item.id === "submissions"
                ? pendingSubs
                : item.id === "doubts"
                  ? openDoubts
                  : item.id === "nominations"
                    ? pendingNoms
                    : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={cn(
                  "w-full flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-sm font-medium transition",
                  tab === item.id
                    ? "bg-[#7C3AED]/20 text-[#F4F6FC] border border-[#00F2FE]/35"
                    : "text-[#A8B0C8] hover:bg-white/[0.04] hover:text-[#F4F6FC] border border-transparent"
                )}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {item.label}
                </span>
                {badge > 0 && (
                  <span className="rounded-full bg-[#E81CFF]/20 border border-[#E81CFF]/40 px-2 py-0.5 text-[11px] font-semibold text-[#F4F6FC] tabular-nums">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="space-y-3 border-t border-white/[0.08] pt-4">
          <div className="text-xs space-y-0.5">
            <p className="font-medium text-[#F4F6FC] truncate">{profile.displayName}</p>
            <p className="text-[#7D85A0] truncate">{profile.email}</p>
          </div>
          <a href={studentUrl} className="btn-ghost w-full text-xs py-2">
            ← Back to Club Site
          </a>
          <button type="button" onClick={handleSignOut} className="btn-ghost w-full text-xs py-2 text-rose-300 hover:border-rose-400/40">
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile Header */}
        <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between border-b border-white/[0.08] bg-[#080A18]/90 backdrop-blur-xl px-4 py-3">
          <div className="flex items-center gap-2">
            <Image
              src="/images/synaptron-logo-transparent.png"
              alt="Synaptron"
              width={90}
              height={51}
              className="h-8 w-auto object-contain"
            />
            <span className="text-xs uppercase tracking-wider text-[#00F2FE] font-semibold">
              {profile.role}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="btn-ghost p-2"
            aria-label="Toggle menu"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </header>

        {mobileMenuOpen && (
          <div className="lg:hidden border-b border-white/[0.08] bg-[#080A18] p-3 space-y-1">
            {visibleNav.map((item) => {
              const badge =
                item.id === "submissions"
                  ? pendingSubs
                  : item.id === "doubts"
                    ? openDoubts
                    : item.id === "nominations"
                      ? pendingNoms
                      : 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={cn(
                    "w-full flex items-center justify-between rounded-lg px-3 py-2 text-sm",
                    tab === item.id ? "bg-[#7C3AED]/20 text-white" : "text-[#A8B0C8]"
                  )}
                >
                  <span>{item.label}</span>
                  {badge > 0 && (
                    <span className="rounded-full bg-[#E81CFF]/20 border border-[#E81CFF]/40 px-2 py-0.5 text-[11px] font-semibold text-[#F4F6FC] tabular-nums">
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
            <button type="button" onClick={handleSignOut} className="w-full text-left rounded-lg px-3 py-2 text-sm text-rose-300">
              Sign Out
            </button>
          </div>
        )}

        <main className="flex-1 p-5 sm:p-8 max-w-6xl w-full mx-auto space-y-6">
          {dbError && (
            <div
              role="alert"
              className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
            >
              {dbError}
            </div>
          )}
          {tab === "overview" && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold">
                  Welcome back, {profile.displayName.split(" ")[0]}
                </h1>
                <p className="text-sm text-[#A8B0C8]">
                  Live shared Firebase workspace for Synaptron (IIIT Raichur).
                </p>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: "Pending Submissions", value: pendingSubs, accent: "text-[#00F2FE]", go: "submissions" as TabId },
                  { label: "Open Doubts", value: openDoubts, accent: "text-[#E81CFF]", go: "doubts" as TabId },
                  { label: "Pending Nominations", value: pendingNoms, accent: "text-amber-300", go: "nominations" as TabId },
                  { label: "Registered Members", value: users.length, accent: "text-emerald-300", go: (isAdmin ? "members" : "overview") as TabId },
                ].map((k) => (
                  <button
                    key={k.label}
                    type="button"
                    onClick={() => setTab(k.go)}
                    className="panel-card p-5 text-left hover:border-white/[0.2] transition space-y-1"
                  >
                    <p className="text-xs text-[#A8B0C8]">{k.label}</p>
                    <p className={cn("font-display text-3xl font-bold tabular-nums", k.accent)}>
                      {k.value}
                    </p>
                  </button>
                ))}
              </div>

              {isAdmin && (
                <div className="panel-card p-6 space-y-3">
                  <h2 className="font-display text-lg font-bold">Recent Audit Logs</h2>
                  {auditLogs.length === 0 ? (
                    <p className="text-sm text-[#7D85A0]">No activity logged yet.</p>
                  ) : (
                    <div className="divide-y divide-white/[0.06]">
                      {auditLogs.slice(0, 10).map((log) => (
                        <div key={log.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div>
                            <span className="text-[#00F2FE] font-mono mr-2">{log.action}</span>
                            <span className="text-[#F4F6FC]">{log.summary}</span>
                          </div>
                          <span className="text-[#7D85A0]">
                            {log.actorEmail} · {formatDate(log.createdAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {tab === "submissions" && (
            <SubmissionsTab
              submissions={submissions}
              isAdmin={Boolean(isAdmin)}
              apiCall={apiCall}
              notify={notify}
            />
          )}

          {tab === "doubts" && (
            <DoubtsTab doubts={doubts} isAdmin={Boolean(isAdmin)} apiCall={apiCall} notify={notify} />
          )}

          {tab === "nominations" && (
            <NominationsTab
              nominations={nominations}
              users={users}
              isAdmin={Boolean(isAdmin)}
              apiCall={apiCall}
              notify={notify}
            />
          )}

          {tab === "events" && (
            <EventsTab
              events={events}
              arenaLinks={arenaLinks}
              isAdmin={Boolean(isAdmin)}
              apiCall={apiCall}
              notify={notify}
            />
          )}

          {tab === "faqs" && (
            <FaqsTab faqs={faqs} isAdmin={Boolean(isAdmin)} apiCall={apiCall} notify={notify} />
          )}

          {tab === "roster" && isAdmin && (
            <RosterTab
              coreTeam={coreTeam}
              buildboxTeam={buildboxTeam}
              apiCall={apiCall}
              notify={notify}
            />
          )}

          {tab === "members" && isAdmin && (
            <MembersTab users={users} ledger={ledger} apiCall={apiCall} notify={notify} />
          )}
        </main>
      </div>

      {toast && (
        <div
          role="status"
          className={cn(
            "fixed bottom-5 right-5 z-50 rounded-xl border px-4 py-3 text-xs font-medium shadow-2xl",
            toast.type === "ok"
              ? "border-emerald-400/40 bg-[#0B1F1B] text-emerald-200"
              : "border-rose-400/40 bg-[#210D14] text-rose-200"
          )}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}

/* ========================================================================== */
/* Sub-views (all live-synced + server-verified)                              */
/* ========================================================================== */

function SubmissionsTab({
  submissions,
  isAdmin,
  apiCall,
  notify,
}: {
  submissions: SubmissionDoc[];
  isAdmin: boolean;
  apiCall: (p: string, b: Record<string, unknown>) => Promise<unknown>;
  notify: (t: "ok" | "err", m: string) => void;
}) {
  const [filter, setFilter] = useState<"all" | "pending" | "approved" | "needs_revision">("pending");
  const list = submissions.filter((s) => filter === "all" || s.status === filter);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold">Submissions Queue</h1>
        <div className="flex flex-wrap gap-2">
          {(["pending", "approved", "needs_revision", "all"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-xs font-medium border transition capitalize",
                filter === f
                  ? "border-[#00F2FE]/50 bg-[#00F2FE]/12 text-[#F4F6FC]"
                  : "border-white/[0.1] text-[#A8B0C8]"
              )}
            >
              {f.replace("_", " ")}
            </button>
          ))}
        </div>
      </div>

      {list.length === 0 ? (
        <div className="panel-card p-10 text-center text-sm text-[#A8B0C8]">
          No submissions matching this filter.
        </div>
      ) : (
        <div className="space-y-4">
          {list.map((sub) => (
            <SubmissionReviewCard
              key={sub.id}
              sub={sub}
              isAdmin={isAdmin}
              apiCall={apiCall}
              notify={notify}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function SubmissionReviewCard({
  sub,
  isAdmin,
  apiCall,
  notify,
}: {
  sub: SubmissionDoc;
  isAdmin: boolean;
  apiCall: (p: string, b: Record<string, unknown>) => Promise<unknown>;
  notify: (t: "ok" | "err", m: string) => void;
}) {
  const [stars, setStars] = useState(sub.starsAwarded > 0 ? sub.starsAwarded : 10);
  const [published, setPublished] = useState(Boolean(sub.published));
  const [feedback, setFeedback] = useState(sub.feedback || "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const p = sub.payload || {};
  const title = String(p.title || p.ideaPitch || "Untitled Submission");
  const link = safeHttpsUrl(typeof p.link === "string" ? p.link : undefined);
  const tc = typeof p.tinkercadUrl === "string" ? parseTinkercadUrl(p.tinkercadUrl) : null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      notify("err", e instanceof Error ? e.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="panel-card p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs text-[#00F2FE] font-medium uppercase tracking-wider">
            {sub.type === "uncharted" ? "Research" : "Robotics Lab"} · {sub.status.replace("_", " ")} {sub.flaggedForAdmin ? "· Flagged" : ""}
          </p>
          <h3 className="font-display text-lg font-bold">{title}</h3>
          <p className="text-xs text-[#A8B0C8]">
            {sub.userName} ({sub.userEmail}) · {formatDate(sub.createdAt)}
          </p>
        </div>
        <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 text-xs font-semibold text-amber-300 tabular-nums">
          {sub.starsAwarded} stars awarded
        </span>
      </div>

      <div className="text-sm text-[#C8CEE0] space-y-1.5">
        {typeof p.summary === "string" && <p>{p.summary}</p>}
        {typeof p.problemStatement === "string" && (
          <p><strong className="text-[#F4F6FC]">Problem:</strong> {p.problemStatement}</p>
        )}
        {typeof p.howItWorks === "string" && (
          <p><strong className="text-[#F4F6FC]">How it works:</strong> {p.howItWorks}</p>
        )}
        {typeof p.roughHardware === "string" && (
          <p><strong className="text-[#F4F6FC]">Hardware:</strong> {p.roughHardware}</p>
        )}
        {link && (
          <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-[#00F2FE] hover:underline">
            Open attached link <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        )}
        {tc?.isValid && tc.openUrl && (
          <div className="pt-2 space-y-2">
            {tc.embedUrl && (
              <iframe
                src={tc.embedUrl}
                title={`Tinkercad preview — ${title}`}
                className="w-full h-56 rounded-xl border border-white/[0.1] bg-[#0A0C1B]"
                loading="lazy"
                sandbox="allow-scripts allow-same-origin allow-popups"
              />
            )}
            <a href={tc.openUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-[#E81CFF] hover:underline">
              Open on Tinkercad <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
        )}
      </div>

      {/* Mentor comments */}
      <div className="border-t border-white/[0.08] pt-3 space-y-2">
        {(sub.mentorComments || []).map((c) => (
          <p key={c.id} className="text-xs text-[#A8B0C8]">
            <span className="font-semibold text-[#F4F6FC]">{c.authorName} ({c.authorRole}):</span>{" "}
            {c.text}
          </p>
        ))}
        <div className="flex flex-wrap gap-2">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Add helpful Mentor feedback..."
            className="panel-input flex-1 min-w-[200px]"
          />
          <button
            type="button"
            disabled={busy || note.trim().length < 2}
            onClick={() =>
              run(async () => {
                await apiCall("/api/submissions/review", {
                  mode: "mentor",
                  submissionId: sub.id,
                  comment: note.trim(),
                  flaggedForAdmin: true,
                });
                setNote("");
                notify("ok", "Feedback saved & flagged for Admin.");
              })
            }
            className="btn-ghost text-xs"
          >
            Add note &amp; flag
          </button>
        </div>
      </div>

      {/* Admin approval controls */}
      {isAdmin && (
        <div className="border-t border-white/[0.08] pt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {[5, 10, 20, 50].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setStars(v)}
                className={cn(
                  "rounded-lg px-2.5 py-1 text-xs border",
                  stars === v ? "border-[#00F2FE] bg-[#00F2FE]/15 text-white" : "border-white/[0.1] text-[#A8B0C8]"
                )}
              >
                {v} ★
              </button>
            ))}
            <input
              type="number"
              min={0}
              max={500}
              value={stars}
              onChange={(e) => setStars(Number(e.target.value) || 0)}
              className="panel-input w-24 text-center"
            />
            <label className="inline-flex items-center gap-2 text-xs text-[#A8B0C8] ml-2">
              <input
                type="checkbox"
                checked={published}
                onChange={(e) => setPublished(e.target.checked)}
              />
              Publish to showcase
            </label>
          </div>
          <input
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="Optional feedback note shown to the student"
            className="panel-input"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await apiCall("/api/submissions/review", {
                    mode: "admin",
                    submissionId: sub.id,
                    action: "approve",
                    starsAwarded: stars,
                    published,
                    feedback,
                  });
                  notify("ok", `Approved with ${stars} SynapStars.`);
                })
              }
              className="btn-grad text-xs"
            >
              Approve &amp; Award Stars
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await apiCall("/api/submissions/review", {
                    mode: "admin",
                    submissionId: sub.id,
                    action: "needs_revision",
                    starsAwarded: 0,
                    published: false,
                    feedback,
                  });
                  notify("ok", "Marked as Needs Revision.");
                })
              }
              className="btn-ghost text-xs"
            >
              Request Revision
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  if (!confirm("Permanently delete this submission?")) return;
                  await apiCall("/api/submissions/review", { mode: "delete", submissionId: sub.id });
                  notify("ok", "Submission deleted.");
                })
              }
              className="btn-ghost text-xs text-rose-300 ml-auto"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

function DoubtsTab({
  doubts,
  isAdmin,
  apiCall,
  notify,
}: {
  doubts: DoubtDoc[];
  isAdmin: boolean;
  apiCall: (p: string, b: Record<string, unknown>) => Promise<unknown>;
  notify: (t: "ok" | "err", m: string) => void;
}) {
  const [filter, setFilter] = useState<"all" | "open" | "workshop_suggestion" | "answered">("all");
  const filtered = doubts.filter((d) => {
    if (filter === "open") return d.status !== "answered";
    if (filter === "workshop_suggestion") return d.category === "workshop_suggestion";
    if (filter === "answered") return d.status === "answered";
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Doubts &amp; Workshop Suggestions</h1>
          <p className="text-xs text-[#A8B0C8]">Live Firestore inbox — replies appear instantly in the student&apos;s dashboard.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {([
            ["all", "All"],
            ["open", "Open / In Progress"],
            ["workshop_suggestion", "💡 Workshops"],
            ["answered", "Answered"],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={cn(
                "rounded-full px-3 py-1.5 text-xs font-medium border transition",
                filter === key
                  ? "border-[#E81CFF]/55 bg-[#E81CFF]/15 text-[#F4F6FC]"
                  : "border-white/[0.1] text-[#A8B0C8]"
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="panel-card p-10 text-center text-sm text-[#A8B0C8]">
          No items matching this filter.
        </div>
      ) : (
        filtered.map((d) => (
          <DoubtCard key={d.id} doubt={d} isAdmin={isAdmin} apiCall={apiCall} notify={notify} />
        ))
      )}
    </div>
  );
}

function DoubtCard({
  doubt,
  isAdmin,
  apiCall,
  notify,
}: {
  doubt: DoubtDoc;
  isAdmin: boolean;
  apiCall: (p: string, b: Record<string, unknown>) => Promise<unknown>;
  notify: (t: "ok" | "err", m: string) => void;
}) {
  const [answer, setAnswer] = useState(doubt.answer || "");
  const [publishAsFaq, setPublishAsFaq] = useState(false);
  const [busy, setBusy] = useState(false);

  return (
    <article className="panel-card p-5 space-y-3">
      <div className="flex flex-wrap justify-between gap-2">
        <div>
          <p className="text-xs font-medium uppercase flex flex-wrap items-center gap-2">
            <span className={doubt.category === "workshop_suggestion" ? "text-amber-300" : "text-[#E81CFF]"}>
              {doubt.category === "workshop_suggestion" ? "💡 Workshop Idea" : "💬 Doubt"}
            </span>
            <span className="text-[#7D85A0]">·</span>
            <span className={doubt.status === "answered" ? "text-emerald-300" : doubt.status === "in_progress" ? "text-[#00F2FE]" : "text-amber-300"}>
              {doubt.status.replace("_", " ")}
            </span>
            <span className="text-[#7D85A0]">·</span>
            <span className="normal-case text-[#A8B0C8]">{doubt.userName} ({doubt.userEmail})</span>
          </p>
          <p className="text-sm font-semibold pt-1">{doubt.question}</p>
        </div>
        <span className="text-xs text-[#7D85A0]">{formatDate(doubt.createdAt)}</span>
      </div>
      <textarea
        rows={3}
        value={answer}
        onChange={(e) => setAnswer(e.target.value)}
        placeholder="Write a simple, beginner-friendly reply (shows live inside student dashboard)..."
        className="panel-input resize-y"
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="inline-flex items-center gap-2 text-xs text-[#A8B0C8]">
          <input
            type="checkbox"
            checked={publishAsFaq}
            onChange={(e) => setPublishAsFaq(e.target.checked)}
          />
          Also publish to Ask Synaptron FAQs
        </label>
        <div className="flex flex-wrap gap-2">
          {doubt.status === "pending" && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await apiCall("/api/doubts", { action: "status", doubtId: doubt.id, status: "in_progress" });
                  notify("ok", "Marked as In Progress.");
                } catch (e) {
                  notify("err", e instanceof Error ? e.message : "Failed.");
                } finally {
                  setBusy(false);
                }
              }}
              className="btn-ghost text-xs"
            >
              Mark In Progress
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await apiCall("/api/doubts", { action: "delete", doubtId: doubt.id });
                  notify("ok", "Deleted.");
                } catch (e) {
                  notify("err", e instanceof Error ? e.message : "Failed.");
                } finally {
                  setBusy(false);
                }
              }}
              className="btn-ghost text-xs text-rose-300"
            >
              Delete
            </button>
          )}
          <button
            type="button"
            disabled={busy || answer.trim().length < 2}
            onClick={async () => {
              setBusy(true);
              try {
                await apiCall("/api/doubts", {
                  action: "reply",
                  doubtId: doubt.id,
                  answer: answer.trim(),
                  publishAsFaq,
                });
                notify("ok", publishAsFaq ? "Reply saved & published as FAQ!" : "Reply saved inside student dashboard!");
              } catch (e) {
                notify("err", e instanceof Error ? e.message : "Failed.");
              } finally {
                setBusy(false);
              }
            }}
            className="btn-grad text-xs"
          >
            Send Reply
          </button>
        </div>
      </div>
    </article>
  );
}

function NominationsTab({
  nominations,
  users,
  isAdmin,
  apiCall,
  notify,
}: {
  nominations: StarNomination[];
  users: UserProfile[];
  isAdmin: boolean;
  apiCall: (p: string, b: Record<string, unknown>) => Promise<unknown>;
  notify: (t: "ok" | "err", m: string) => void;
}) {
  const [targetUserId, setTargetUserId] = useState("");
  const [points, setPoints] = useState(10);
  const [reason, setReason] = useState("");

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold">SynapStar Nominations</h1>
      <div className="panel-card p-5 space-y-3">
        <h2 className="text-sm font-semibold">Nominate a student (Mentor → Admin queue)</h2>
        <div className="grid sm:grid-cols-4 gap-3">
          <select
            value={targetUserId}
            onChange={(e) => setTargetUserId(e.target.value)}
            className="panel-input sm:col-span-2"
          >
            <option value="">Select student...</option>
            {users.map((u) => (
              <option key={u.uid} value={u.uid}>
                {u.displayName} ({u.email})
              </option>
            ))}
          </select>
          <input
            type="number"
            min={1}
            max={200}
            value={points}
            onChange={(e) => setPoints(Number(e.target.value) || 1)}
            className="panel-input"
          />
          <button
            type="button"
            disabled={!targetUserId || reason.trim().length < 4}
            onClick={async () => {
              try {
                await apiCall("/api/nominations", {
                  mode: "create",
                  targetUserId,
                  suggestedStars: points,
                  reason: reason.trim(),
                });
                setReason("");
                notify("ok", "Nomination sent to Admins.");
              } catch (e) {
                notify("err", e instanceof Error ? e.message : "Failed.");
              }
            }}
            className="btn-grad text-xs"
          >
            Submit Nomination
          </button>
        </div>
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Short reason for nominating..."
          className="panel-input"
        />
      </div>

      <div className="space-y-3">
        {nominations.map((n) => (
          <div key={n.id} className="panel-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">
                {n.targetUserName}{" "}
                <span className="text-amber-300 tabular-nums">+{n.suggestedStars} stars</span>
              </p>
              <p className="text-xs text-[#A8B0C8]">
                {n.reason} · by {n.nominatedByName} · <strong className="uppercase">{n.status}</strong>
              </p>
            </div>
            {isAdmin && n.status === "pending" && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await apiCall("/api/nominations", { mode: "resolve", nominationId: n.id, decision: "approve" });
                      notify("ok", "Nomination approved & stars credited!");
                    } catch (e) {
                      notify("err", e instanceof Error ? e.message : "Failed.");
                    }
                  }}
                  className="btn-grad text-xs"
                >
                  Approve
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await apiCall("/api/nominations", { mode: "resolve", nominationId: n.id, decision: "reject" });
                      notify("ok", "Nomination rejected.");
                    } catch (e) {
                      notify("err", e instanceof Error ? e.message : "Failed.");
                    }
                  }}
                  className="btn-ghost text-xs"
                >
                  Reject
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function EventsTab({
  events,
  arenaLinks,
  isAdmin,
  apiCall,
  notify,
}: {
  events: ClubEvent[];
  arenaLinks: ArenaLinkDoc[];
  isAdmin: boolean;
  apiCall: (p: string, b: Record<string, unknown>) => Promise<unknown>;
  notify: (t: "ok" | "err", m: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<EventCategory>("club_event");
  const [dateRange, setDateRange] = useState("");
  const [locationMode, setLocationMode] = useState("IIIT Raichur Campus");
  const [description, setDescription] = useState("");
  const [url, setUrl] = useState("");

  const [linkTitle, setLinkTitle] = useState("");
  const [linkDesc, setLinkDesc] = useState("");
  const [linkUrl, setLinkUrl] = useState("");

  return (
    <div className="space-y-8">
      <h1 className="font-display text-2xl font-bold">Events &amp; Hackathon Links</h1>

      {isAdmin && (
        <div className="panel-card p-5 space-y-3">
          <h2 className="text-sm font-semibold">Publish new event</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Event title" className="panel-input" />
            <select value={category} onChange={(e) => setCategory(e.target.value as EventCategory)} className="panel-input">
              <option value="club_event">Events — Club Event / Workshop</option>
              <option value="college_hackathon">Hackathons — College Hackathon</option>
              <option value="national_hackathon">Hackathons — National Hackathon</option>
            </select>
            <input value={dateRange} onChange={(e) => setDateRange(e.target.value)} placeholder="Date / Time" className="panel-input" />
            <input value={locationMode} onChange={(e) => setLocationMode(e.target.value)} placeholder="Venue / Mode" className="panel-input" />
          </div>
          <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short description" className="panel-input" />
          <div className="flex flex-wrap gap-3">
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Optional registration URL (https://...)" className="panel-input flex-1" />
            <button
              type="button"
              onClick={async () => {
                try {
                  await apiCall("/api/events", { mode: "create", title, category, dateRange, locationMode, description, url });
                  setTitle(""); setDateRange(""); setDescription(""); setUrl("");
                  notify("ok", "Event published!");
                } catch (e) {
                  notify("err", e instanceof Error ? e.message : "Failed.");
                }
              }}
              className="btn-grad text-xs"
            >
              <Plus className="h-4 w-4" /> Publish Event
            </button>
          </div>
        </div>
      )}

      <div className="space-y-3">
        {events.length === 0 ? (
          <div className="panel-card p-6 text-sm text-[#A8B0C8]">No events published yet.</div>
        ) : (
          events.map((ev) => (
            <div key={ev.id} className="panel-card p-4 flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs text-[#00F2FE]">{ev.category} · {ev.dateRange} · {ev.locationMode}</p>
                <p className="font-semibold">{ev.title}</p>
                <p className="text-xs text-[#A8B0C8]">{ev.description}</p>
              </div>
              {isAdmin && (
                <button
                  type="button"
                  onClick={async () => {
                    await apiCall("/api/events", { mode: "delete", id: ev.id });
                    notify("ok", "Event deleted.");
                  }}
                  className="btn-ghost text-xs text-rose-300"
                >
                  Delete
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {/* Arena Links */}
      <div className="space-y-4">
        <h2 className="font-display text-xl font-bold flex items-center gap-2">
          <Link2 className="h-5 w-5 text-amber-300" />
          Hackathon Links
        </h2>
        {isAdmin && (
          <div className="panel-card p-4 grid sm:grid-cols-4 gap-3">
            <input value={linkTitle} onChange={(e) => setLinkTitle(e.target.value)} placeholder="Title" className="panel-input" />
            <input value={linkDesc} onChange={(e) => setLinkDesc(e.target.value)} placeholder="Short description" className="panel-input" />
            <input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://..." className="panel-input" />
            <button
              type="button"
              onClick={async () => {
                try {
                  await apiCall("/api/arena-links", { mode: "create", title: linkTitle, description: linkDesc, url: linkUrl, category: "hackathon", pinned: false });
                  setLinkTitle(""); setLinkDesc(""); setLinkUrl("");
                  notify("ok", "Arena link added!");
                } catch (e) {
                  notify("err", e instanceof Error ? e.message : "Failed.");
                }
              }}
              className="btn-grad text-xs"
            >
              Add Link
            </button>
          </div>
        )}
        <div className="grid sm:grid-cols-2 gap-3">
          {arenaLinks.map((l) => (
            <div key={l.id} className="panel-card p-4 flex items-center justify-between gap-3">
              <div>
                <p className="font-semibold text-sm">{l.title}</p>
                <p className="text-xs text-[#A8B0C8]">{l.description}</p>
              </div>
              {isAdmin && (
                <button
                  type="button"
                  onClick={async () => {
                    await apiCall("/api/arena-links", { mode: "delete", id: l.id });
                    notify("ok", "Link removed.");
                  }}
                  className="btn-ghost text-xs text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function FaqsTab({
  faqs,
  isAdmin,
  apiCall,
  notify,
}: {
  faqs: FaqDoc[];
  isAdmin: boolean;
  apiCall: (p: string, b: Record<string, unknown>) => Promise<unknown>;
  notify: (t: "ok" | "err", m: string) => void;
}) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [category, setCategory] = useState("General");

  return (
    <div className="space-y-5">
      <h1 className="font-display text-2xl font-bold">Ask Synaptron FAQs</h1>
      <div className="panel-card p-5 space-y-3">
        <div className="grid sm:grid-cols-3 gap-3">
          <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Question" className="panel-input sm:col-span-2" />
          <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Category" className="panel-input" />
        </div>
        <textarea rows={2} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Plain-English beginner answer..." className="panel-input" />
        <button
          type="button"
          onClick={async () => {
            try {
              await apiCall("/api/faqs", { mode: "create", question, answer, category, keywords: [], published: true });
              setQuestion(""); setAnswer("");
              notify("ok", "FAQ published live!");
            } catch (e) {
              notify("err", e instanceof Error ? e.message : "Failed.");
            }
          }}
          className="btn-grad text-xs"
        >
          Publish FAQ
        </button>
      </div>

      <div className="space-y-3">
        {faqs.map((f) => (
          <div key={f.id} className="panel-card p-4 flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-[#00F2FE]">{f.category || "General"}</p>
              <p className="font-semibold text-sm">{f.question}</p>
              <p className="text-xs text-[#A8B0C8] whitespace-pre-line">{f.answer}</p>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={async () => {
                  await apiCall("/api/faqs", { mode: "delete", id: f.id });
                  notify("ok", "FAQ deleted.");
                }}
                className="btn-ghost text-xs text-rose-300"
              >
                Delete
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function RosterTab({
  coreTeam,
  buildboxTeam,
  apiCall,
  notify,
}: {
  coreTeam: TeamMember[];
  buildboxTeam: TeamMember[];
  apiCall: (p: string, b: Record<string, unknown>) => Promise<unknown>;
  notify: (t: "ok" | "err", m: string) => void;
}) {
  const [coreText, setCoreText] = useState(
    coreTeam.map((m) => (m.badges?.length ? `${m.name} | ${m.badges.join(", ")}` : m.name)).join("\n")
  );
  const [bbText, setBbText] = useState(
    buildboxTeam.map((m) => (m.badges?.length ? `${m.name} | ${m.badges.join(", ")}` : m.name)).join("\n")
  );

  const parse = (raw: string): TeamMember[] =>
    raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [namePart, badgePart] = l.split("|");
        const badges = badgePart
          ? badgePart.split(",").map((b) => b.trim()).filter(Boolean)
          : undefined;
        return badges && badges.length > 0 ? { name: namePart.trim(), badges } : { name: namePart.trim() };
      });

  return (
    <div className="space-y-5">
      <h1 className="font-display text-2xl font-bold">Avengers Roster (23 Members)</h1>
      <p className="text-xs text-[#A8B0C8]">
        One member per line. Optional badges after <code className="text-[#00F2FE]">|</code> separated by commas. Syncs to both <code className="text-[#00F2FE]">team</code> and <code className="text-[#00F2FE]">roster/main</code>.
      </p>
      <div className="grid md:grid-cols-2 gap-4">
        <div className="panel-card p-4 space-y-2">
          <label className="text-sm font-semibold">Core Team</label>
          <textarea rows={13} value={coreText} onChange={(e) => setCoreText(e.target.value)} className="panel-input font-mono text-xs" />
        </div>
        <div className="panel-card p-4 space-y-2">
          <label className="text-sm font-semibold">BUILDBOX Team</label>
          <textarea rows={13} value={bbText} onChange={(e) => setBbText(e.target.value)} className="panel-input font-mono text-xs" />
        </div>
      </div>
      <button
        type="button"
        onClick={async () => {
          try {
            await apiCall("/api/roster", { coreTeam: parse(coreText), buildboxTeam: parse(bbText) });
            notify("ok", "Roster updated live!");
          } catch (e) {
            notify("err", e instanceof Error ? e.message : "Failed.");
          }
        }}
        className="btn-grad"
      >
        Save Roster
      </button>
    </div>
  );
}

function MembersTab({
  users,
  ledger,
  apiCall,
  notify,
}: {
  users: UserProfile[];
  ledger: LedgerEntry[];
  apiCall: (p: string, b: Record<string, unknown>) => Promise<unknown>;
  notify: (t: "ok" | "err", m: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [delta, setDelta] = useState<Record<string, number>>({});
  const [reason, setReason] = useState<Record<string, string>>({});

  const filtered = users.filter((u) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return u.displayName.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold">Members, Roles &amp; Star Ledger</h1>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search member..."
          className="panel-input w-64"
        />
      </div>

      <div className="panel-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-white/[0.08] text-xs text-[#A8B0C8]">
            <tr>
              <th className="text-left p-3">Member</th>
              <th className="text-left p-3">Role</th>
              <th className="text-left p-3">Stars / Level</th>
              <th className="text-left p-3">Manual Adjustment</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06]">
            {filtered.map((u) => {
              const lockedOwner = u.email.toLowerCase() === OWNER_EMAIL;
              return (
                <tr key={u.uid}>
                  <td className="p-3">
                    <p className="font-medium">{u.displayName}</p>
                    <p className="text-xs text-[#7D85A0]">{u.email}</p>
                  </td>
                  <td className="p-3">
                    {lockedOwner ? (
                      <span className="rounded-full border border-[#00F2FE]/40 bg-[#00F2FE]/12 px-2.5 py-0.5 text-xs text-[#00F2FE]">
                        owner (protected)
                      </span>
                    ) : (
                      <select
                        value={u.role}
                        onChange={async (e) => {
                          try {
                            await apiCall("/api/users", { mode: "role", userId: u.uid, role: e.target.value });
                            notify("ok", `Updated role to ${e.target.value}.`);
                          } catch (err) {
                            notify("err", err instanceof Error ? err.message : "Failed.");
                          }
                        }}
                        className="panel-input py-1 w-28 text-xs"
                      >
                        <option value="student">student</option>
                        <option value="mentor">mentor</option>
                        <option value="admin">admin</option>
                      </select>
                    )}
                  </td>
                  <td className="p-3 tabular-nums">
                    <span className="font-semibold text-amber-300">{u.synapStars}</span>{" "}
                    <span className="text-xs text-[#A8B0C8]">({deriveLevel(u.synapStars)})</span>
                  </td>
                  <td className="p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="number"
                        value={delta[u.uid] ?? 5}
                        onChange={(e) => setDelta((p) => ({ ...p, [u.uid]: Number(e.target.value) || 0 }))}
                        className="panel-input py-1 w-16 text-xs text-center"
                      />
                      <input
                        value={reason[u.uid] ?? ""}
                        onChange={(e) => setReason((p) => ({ ...p, [u.uid]: e.target.value }))}
                        placeholder="Reason"
                        className="panel-input py-1 w-36 text-xs"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiCall("/api/users", {
                              mode: "stars",
                              userId: u.uid,
                              delta: delta[u.uid] ?? 5,
                              reason: (reason[u.uid] || "").trim(),
                            });
                            setReason((p) => ({ ...p, [u.uid]: "" }));
                            notify("ok", "Stars adjusted!");
                          } catch (err) {
                            notify("err", err instanceof Error ? err.message : "Failed.");
                          }
                        }}
                        className="btn-ghost py-1 px-2.5 text-xs"
                      >
                        Apply
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="panel-card p-5 space-y-3">
        <h2 className="font-display text-lg font-bold">SynapStars Ledger</h2>
        {ledger.length === 0 ? (
          <p className="text-xs text-[#7D85A0]">No star transactions recorded yet.</p>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {ledger.slice(0, 20).map((entry) => (
              <div key={entry.id} className="py-2 flex flex-wrap justify-between gap-2 text-xs">
                <span>
                  <strong className={entry.pointsDelta >= 0 ? "text-emerald-300" : "text-rose-300"}>
                    {entry.pointsDelta >= 0 ? "+" : ""}{entry.pointsDelta}
                  </strong>{" "}
                  <strong>{entry.studentName}</strong> — {entry.reason}
                </span>
                <span className="text-[#7D85A0]">{entry.awardedByEmail} · {formatDate(entry.createdAt)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
