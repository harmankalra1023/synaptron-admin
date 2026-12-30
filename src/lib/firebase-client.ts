"use client";

import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";
import { getClientFirebaseConfig, getMissingClientKeys } from "@/lib/env";

let cached: { app: FirebaseApp; auth: Auth; db: Firestore } | null = null;

export function getFirebaseClient() {
  if (typeof window === "undefined") return null;
  if (cached) return cached;
  if (getMissingClientKeys().length > 0) return null;

  const cfg = getClientFirebaseConfig();
  const app = getApps().length > 0 ? getApp() : initializeApp(cfg);
  cached = { app, auth: getAuth(app), db: getFirestore(app) };
  return cached;
}

export function createGoogleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return provider;
}
