import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { SynapStarLevel } from "@/lib/types";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function deriveLevel(synapStars: number): SynapStarLevel {
  const s = Number.isFinite(synapStars) ? synapStars : 0;
  if (s >= 150) return "Luminary";
  if (s >= 75) return "Innovator";
  if (s >= 25) return "Builder";
  return "Explorer";
}

export function formatDate(value: unknown): string {
  if (!value) return "—";
  try {
    let d: Date;
    if (typeof value === "object" && value !== null) {
      const obj = value as { seconds?: number; _seconds?: number; toDate?: () => Date };
      if (typeof obj.toDate === "function") {
        d = obj.toDate();
      } else if (typeof obj.seconds === "number") {
        d = new Date(obj.seconds * 1000);
      } else if (typeof obj._seconds === "number") {
        d = new Date(obj._seconds * 1000);
      } else {
        return "—";
      }
    } else {
      d = new Date(String(value));
    }
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "—";
  }
}

export function safeHttpsUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
