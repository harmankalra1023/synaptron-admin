# Synaptron — Shared Firebase + Dual Vercel Deployment Guide

Both websites share **one free-tier Firebase (Spark) project**:
1. **Student Website** (`../synaptron`) — e.g. `https://synaptron-iiitr.vercel.app` (local: `http://localhost:3000`)
2. **Admin & Mentor Portal** (`./synaptron-admin`) — e.g. `https://synaptron-admin.vercel.app` (local: `http://localhost:3001`)

---

## 1. Firebase Setup (Spark No-Cost Plan)
1. Go to [Firebase Console](https://console.firebase.google.com) and create one project (e.g. `synaptron-iiitr`).
2. **Authentication → Sign-in method → Google → Enable** (set support email to `harmankalra1.0.5@gmail.com`).
3. **Authentication → Settings → Authorized domains → Add**:
   - `localhost`
   - your Student Vercel domain (e.g. `synaptron-iiitr.vercel.app`)
   - your Admin Vercel domain (e.g. `synaptron-admin.vercel.app`)
4. **Firestore Database → Create database** (Production mode).
5. Deploy the shared rules & indexes from the student repo's `firebase/` folder:
   - Paste `../synaptron/firebase/firestore.rules` into **Firestore → Rules → Publish** (or run `firebase deploy --only firestore:rules,firestore:indexes`).
6. **Project Settings → General → Your apps → Web (`</>`)**: copy the 6 `NEXT_PUBLIC_FIREBASE_*` values into **both** projects' `.env.local` and Vercel env vars.
7. **Project Settings → Service accounts → Generate new private key**: copy `project_id`, `client_email`, and `private_key` (with `\n` preserved inside quotes) into `FIREBASE_ADMIN_*` in **both** projects' server environment variables. **Never commit the JSON file.**

---

## 2. Seed Initial Data (Idempotent)
From `../synaptron` (once `.env.local` is filled in):
```bash
npx tsx firebase/seed-data.ts
```
This seeds:
- All **23 Avengers members** verbatim (`team/{id}` + `roster/main`)
- Starter beginner-friendly **FAQs** (`faqs/{id}`)
- Official **HackathonFinder** link (`arena_links/{id}`)

No fake events, fake hackathons, or fake bios are created.

---

## 3. Deploy Both Websites on Vercel
1. **Vercel Project 1 (Student Site):** Import `synaptron` repo, add all `.env.example` vars, set `NEXT_PUBLIC_STUDENT_SITE_URL` and `NEXT_PUBLIC_ADMIN_SITE_URL`, and deploy.
2. **Vercel Project 2 (Admin & Mentor Portal):** Push `synaptron-admin` to a separate repo (e.g. `synaptron-admin`), import it as a second Vercel project, add the same Firebase client + admin env vars, set `NEXT_PUBLIC_STUDENT_SITE_URL` and `NEXT_PUBLIC_ADMIN_SITE_URL`, and deploy.
3. Sign in on the Admin portal with `harmankalra1.0.5@gmail.com` — you are automatically assigned `"owner"`.
4. To promote a student to **Mentor** or **Admin**, have them sign in once on the student site, then open **Members & Audit Logs** in this portal and switch their role!

---

## 4. Run Locally
```bash
npm install
cp .env.example .env.local
# Fill in your Firebase keys
npm run dev
```
Runs at `http://localhost:3001` (student site runs separately at `http://localhost:3000`).
