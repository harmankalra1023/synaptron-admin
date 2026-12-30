export type UserRole = "student" | "mentor" | "admin" | "owner";
export type SynapStarLevel = "Explorer" | "Builder" | "Innovator" | "Luminary";

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
  role: UserRole;
  synapStars: number;
  level: SynapStarLevel;
  createdAt?: unknown;
  updatedAt?: unknown;
  lastLoginAt?: unknown;
}

export interface MentorComment {
  id: string;
  authorEmail: string;
  authorName: string;
  authorRole: "mentor" | "admin" | "owner";
  text: string;
  createdAt: string;
}

export interface SubmissionDoc {
  id: string;
  type: "uncharted" | "skunkworks";
  status: "pending" | "approved" | "needs_revision";
  starsAwarded: number;
  published: boolean;
  userId: string;
  userEmail: string;
  userName: string;
  payload: Record<string, unknown>;
  feedback?: string;
  mentorComments?: MentorComment[];
  flaggedForAdmin?: boolean;
  reviewedBy?: string;
  createdAt?: unknown;
  reviewedAt?: unknown;
}

export interface DoubtDoc {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  question: string;
  category?: string;
  status: "pending" | "in_progress" | "answered";
  answer?: string;
  answeredBy?: string | null;
  answeredByName?: string | null;
  publishedFaqId?: string | null;
  createdAt?: unknown;
  answeredAt?: unknown;
}

export interface StarNomination {
  id: string;
  targetUserId: string;
  targetUserEmail: string;
  targetUserName: string;
  suggestedStars: number;
  reason: string;
  nominatedByEmail: string;
  nominatedByName: string;
  status: "pending" | "approved" | "rejected";
  resolvedBy?: string | null;
  createdAt?: unknown;
  resolvedAt?: unknown;
}

export interface FaqDoc {
  id: string;
  question: string;
  answer: string;
  keywords?: string[];
  category?: string;
  published?: boolean;
  sourceDoubtId?: string | null;
  updatedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type EventCategory =
  | "college_hackathon"
  | "national_hackathon"
  | "club_event";

export interface EventResourceLink {
  label: string;
  url: string;
}

export interface ClubEvent {
  id: string;
  category: EventCategory;
  title: string;
  dateRange: string;
  locationMode: string;
  description: string;
  url?: string;
  mentorNotes?: string;
  resourceLinks?: EventResourceLink[];
  createdBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ArenaLinkDoc {
  id: string;
  title: string;
  description: string;
  url: string;
  category: "hackathon" | "practice" | "competition";
  pinned?: boolean;
  updatedAt?: unknown;
}

export interface TeamMember {
  name: string;
  badges?: string[];
}

export interface LedgerEntry {
  id: string;
  studentUid: string;
  studentName: string;
  pointsDelta: number;
  reason: string;
  submissionId?: string | null;
  nominationId?: string | null;
  awardedByEmail: string;
  createdAt?: unknown;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  targetType: string;
  targetId?: string | null;
  summary: string;
  createdAt?: unknown;
}
