# CivicProof — Project Steering Document

## What this project is

CivicProof is a civic issue reporting platform. Citizens report infrastructure problems in their area (broken roads, garbage, streetlights, water leaks, drainage issues), optionally upload photo evidence, and track the status of their reports. Administrators review all reports, view AI-generated severity suggestions, and update report statuses. No report decision is ever made automatically — admins have full control at all times.

---

## Core rule: do not break existing features

Before changing any file, understand what it does and what depends on it. Every feature listed in this document is working and must continue to work after any change. The existing authentication flow, evidence upload, status history, and admin controls are the foundation of the product.

---

## Technology stack

| Concern | Technology | Version |
|---|---|---|
| Framework | Next.js (App Router) | 16.4.6 |
| Language | TypeScript | ^5 |
| UI | React | 19.3.0 |
| Styling | Tailwind CSS (v4) | 4.3.3 |
| Bundler | Turbopack (via Next.js) | built-in |
| Backend / Auth | Supabase | `@supabase/supabase-js` ^2.119.2 |
| Supabase SSR client | `@supabase/ssr` | 0.12.7 |
| AI | Google Gemini via `@google/genai` | 3.6.1 |

Next.js 16 has breaking changes from earlier versions. Read `node_modules/next/dist/docs/` before writing any Next.js-specific code. The `cookies()` function from `next/headers` is **async** and must be awaited.

---

## Project structure

```
civicproof/
├── app/                          # Next.js App Router pages and API routes
│   ├── layout.tsx                # Root layout — Geist font, global CSS
│   ├── page.tsx                  # Public landing page
│   ├── login/page.tsx            # Email + password login
│   ├── signup/page.tsx           # Account creation
│   ├── forgot-password/page.tsx  # Password reset request
│   ├── reset-password/page.tsx   # Password reset confirmation
│   ├── report/page.tsx           # Authenticated report submission form
│   ├── dashboard/page.tsx        # Authenticated user dashboard
│   ├── admin/page.tsx            # Admin-only dashboard
│   └── api/
│       └── analyze-report/
│           └── route.ts          # POST — AI analysis Route Handler (server-only)
├── components/
│   └── AIInsightBadge.tsx        # Reusable severity/priority display component
├── lib/
│   ├── gemini.ts                 # Gemini client and analyzeReport() — server-only
│   └── supabase/
│       ├── client.ts             # Browser Supabase client (createBrowserClient)
│       └── server.ts             # Server Supabase client (createServerClient)
├── public/                       # Static assets
├── .env.local                    # Environment variables — never commit, never read values aloud
├── next.config.ts                # Next.js config (Turbopack, Cache Components, Partial Prefetching)
├── tsconfig.json                 # TypeScript config — strict mode, @/* path alias
└── package.json
```

The `@/*` path alias resolves to the project root. Use `@/lib/...`, `@/components/...` etc. for all internal imports.

---

## Environment variables

All secrets and service URLs live in `.env.local`. Never document their values, never log them, never expose them to the browser.

| Variable | Used by | Visibility |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Both browser and server Supabase clients | Public (bundled) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Both browser and server Supabase clients | Public (bundled) |
| `GEMINI_API_KEY` | `lib/gemini.ts` and `app/api/analyze-report/route.ts` only | Server-only — no `NEXT_PUBLIC_` prefix |

`GEMINI_API_KEY` must never appear in any client component, any file with `"use client"`, or any `NEXT_PUBLIC_` variable. The `@google/genai` SDK reads it from `process.env` automatically when `new GoogleGenAI({})` is called with no arguments — do not pass it explicitly in code.

---

## Supabase setup

### Authentication

Supabase Auth handles all user identity. Users sign up and log in with email and password. Password reset uses Supabase's built-in email flow with a redirect to `/reset-password`.

Admin access is determined by `user.app_metadata.role === "admin"`. This is set directly in the Supabase dashboard — there is no in-app admin promotion flow.

### Database tables

**`civic_reports`** — one row per submitted report.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | Primary key, generated client-side with `crypto.randomUUID()` |
| `user_id` | uuid | FK → `auth.users` |
| `category` | text | Must be one of the six valid categories (see below) |
| `description` | text | 10–1000 chars (form), 10–2000 chars (API validation) |
| `location` | text | Free-text, 3–300 chars |
| `evidence_path` | text | Supabase Storage path, nullable |
| `status` | text | One of the four valid statuses (see below) |
| `created_at` | timestamptz | Set by Supabase |
| `ai_category` | text | AI-suggested category, nullable, same six values enforced by CHECK |
| `ai_severity` | text | `low` / `medium` / `high` / `critical`, nullable |
| `ai_priority` | smallint | 1–5, nullable (5 = most urgent) |
| `ai_summary` | text | Plain-language AI explanation, nullable, ≤ 500 chars |
| `ai_analyzed_at` | timestamptz | When AI analysis was performed, nullable |

**`report_status_history`** — one row per status change, written by a database trigger.

| Column | Type |
|---|---|
| `id` | uuid |
| `report_id` | uuid |
| `old_status` | text, nullable |
| `new_status` | text |
| `changed_by` | uuid, nullable |
| `changed_at` | timestamptz |

### Valid categories (enforced in DB CHECK, form select, and API validation)

```
"Road Damage"
"Garbage Accumulation"
"Broken Streetlight"
"Water Leakage"
"Drainage Problem"
"Other"
```

These exact strings are used in `lib/gemini.ts` (`VALID_CATEGORIES`), the report form `<select>`, the AI route handler validation, and the `ai_category` database CHECK constraint. Never rename or remove them without updating all four locations.

### Valid report statuses

```
"pending"    — default on submission
"verified"   — confirmed by admin
"resolved"   — issue fixed
"rejected"   — report dismissed
```

Only admins can change status. Status changes are recorded in `report_status_history` automatically by a database trigger. Do not write to `report_status_history` directly from application code.

### Storage

Bucket name: `civic-evidence`  
Path pattern: `{user_id}/{report_id}/evidence.{ext}`  
Allowed extensions: `jpg`, `jpeg`, `png`, `webp`  
Maximum file size: 5 MB  
Access: private — URLs are generated as signed URLs with a 1-hour expiry.

Row Level Security is enabled. Do not use the service-role key anywhere in application code.

---

## Supabase clients

**Browser client** — `lib/supabase/client.ts`  
Uses `createBrowserClient` from `@supabase/ssr`. Import this in any `"use client"` component that needs to query Supabase or call auth methods.

**Server client** — `lib/supabase/server.ts`  
Uses `createServerClient` from `@supabase/ssr` with `getAll` and `setAll` cookie methods backed by the Next.js 16 async `cookies()` API. Import this only in Route Handlers and Server Components. Create a new instance per request — never share it across requests.

---

## AI analysis feature

### Overview

When submitting a report, users can optionally click "Analyze with AI" after entering a description. This calls the `/api/analyze-report` Route Handler, which forwards only the `description` and `category` to Gemini and returns a structured JSON result. AI analysis is entirely optional — users can submit reports without it at any time.

### Gemini integration — `lib/gemini.ts`

- SDK: `@google/genai` 3.6.1 (the current unified Google Gen AI SDK — not the deprecated `@google/generative-ai`)
- Model: `gemini-3.8-flash`
- Structured output: `responseMimeType: "application/json"` with `responseJsonSchema` using the `Type` enum
- Temperature: `0.1` for deterministic classification
- This file is **server-only**. Never import it in a client component.

The `analyzeReport(description, category)` function returns `AIAnalysisResult`:

```typescript
type AIAnalysisResult = {
  suggested_category: ValidCategory;   // one of the six categories
  severity: "low" | "medium" | "high" | "critical";
  priority: 1 | 2 | 3 | 4 | 5;        // 5 = most urgent
  summary: string;                      // ≤ 80 words, ≤ 500 chars
};
```

Server-side validation after parsing:
- `suggested_category`: unknown values fall back to `"Other"` — never throws for this field
- `severity`: must be one of the four strings — throws otherwise
- `priority`: validated with `Number.isInteger()` and range check 1–5 — no string coercion
- `summary`: must be non-empty; summaries over 500 characters are **rejected**, not truncated

### Route Handler — `app/api/analyze-report/route.ts`

POST endpoint. Runs server-side only.

1. Verifies the caller has a valid Supabase session (`supabase.auth.getUser()`) — returns 401 if not authenticated
2. Applies a best-effort in-process rate limit: 10 requests per user per 60 seconds — returns 429 if exceeded. **This limiter is not shared across server instances or restarts and is not production-grade.** Replace with a distributed store (e.g. Upstash Redis) for production.
3. Validates request body: `description` string 10–2000 chars, `category` one of the six valid values — returns 400 on failure
4. Sends only `description` and `category` to Gemini — no user ID, email, location, or photo
5. Returns the validated `AIAnalysisResult` JSON, or a safe generic error message on failure

### Staleness guard in the report form

The report form tracks `analyzedDescription` and `analyzedCategory` — the exact values that produced the current AI result. When the user edits either field after analysis, `aiResult` is immediately cleared. At submit time, a staleness check confirms `description === analyzedDescription && category === analyzedCategory` before including AI fields in the Supabase insert. Stale results are never saved to the database.

### AIInsightBadge component — `components/AIInsightBadge.tsx`

Accepts `severity`, `priority`, and optional `summary`. Used in three places:
- Report form: full badge with summary (shown after analysis, before submit)
- Admin dashboard: full badge with summary (read from DB on existing reports)
- User dashboard: compact badge without summary (summary prop omitted)

The component carries a visible label "AI Suggestion · For reference only" in all contexts.

### AI fields are advisory only

`ai_severity` and `ai_priority` are stored as informational fields. No code path reads them to make a decision. Admins set report status manually via the status dropdown — the AI suggestion has no effect on that logic.

---

## Page and route summary

| Route | Auth required | Notes |
|---|---|---|
| `/` | No | Public landing page |
| `/login` | No | Redirects to `/dashboard` on success |
| `/signup` | No | Redirects to `/dashboard` if session created immediately; otherwise shows email verification message |
| `/forgot-password` | No | Sends reset email via Supabase |
| `/reset-password` | Session from reset link | Updates password, signs out, redirects to `/login` |
| `/report` | Yes | Checks auth on mount, redirects to `/login` if not authenticated |
| `/dashboard` | Yes | Shows user's own reports, status history, evidence previews, AI badges |
| `/admin` | Yes + admin role | Checks `app_metadata.role === "admin"`, redirects to `/dashboard` if not admin |
| `/api/analyze-report` | Yes (server-side) | POST only; 401 if no session |

---

## Conventions

- All pages under `app/` that use browser APIs or React state have `"use client"` at the top.
- Server-only modules (`lib/gemini.ts`, `lib/supabase/server.ts`) have no `"use client"` directive and must never be imported by client components.
- Supabase queries always check for errors and throw or surface them to the UI.
- Evidence cleanup: if a photo uploads successfully but the database insert fails, the uploaded file is deleted from Storage before showing the error to the user.
- Form validation runs both client-side (HTML attributes + React state) and server-side (Route Handler). Never rely on client-side validation alone for security-relevant checks.
- TypeScript strict mode is enabled. All new code must pass `npm run build` with zero TypeScript errors.
