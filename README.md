# CivicProof

**A civic issue reporting platform built for transparency, accountability, and community impact.**

> Built for [Kiroween 2026](https://kiro.dev) · [Live Demo](https://civic-proof-5k01km7qo-ankitja678-sys-projects.vercel.app/) · [GitHub](https://github.com/ankitja678-sys/CivicProof)

---

## The Problem

Civic infrastructure problems — potholes, broken streetlights, overflowing garbage, water leaks — affect millions of people every day. Reporting them is fragmented, opaque, and frustrating. Citizens have no way to submit verified evidence, track what happens after they report, or know whether their complaint was ever seen.

## The Solution

CivicProof gives citizens a structured way to report civic issues with photo evidence, and gives administrators a dashboard to review, verify, and resolve those reports. Every status change is recorded in a transparent history. An AI layer, powered by Google Gemini, automatically classifies the issue, assesses its severity, and suggests a priority score — giving administrators better context at a glance, while keeping all final decisions in human hands.

---

## Features

### For citizens

- **Account management** — sign up, log in, reset password via email
- **Report submission** — describe a civic issue, choose a category, and attach a photo as evidence
- **AI-powered analysis** — optional one-click analysis using Google Gemini that suggests a category, severity level (low / medium / high / critical), priority score (1–5), and a plain-language summary before you submit
- **User dashboard** — view all your submitted reports, their current status, uploaded evidence, and a full timeline of every status change

### For administrators

- **Admin dashboard** — view every report submitted on the platform, with evidence photos and AI-generated insights
- **Status management** — update any report's status (pending → verified → resolved / rejected) directly from the dashboard
- **AI suggestions** — see the AI-suggested severity and priority per report as a reference; all decisions remain with the administrator

### Platform

- **Report status history** — every status change is recorded with a timestamp, displayed as a visual timeline on the user dashboard
- **Private evidence storage** — photos are stored in a private Supabase Storage bucket and accessed via short-lived signed URLs
- **Row Level Security** — users can only read and write their own reports; admins access all reports through Supabase RLS policies

---

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16.4.6 (App Router) |
| Language | TypeScript 5 |
| UI | React 19, Tailwind CSS v4 |
| Bundler | Turbopack |
| Auth | Supabase Auth (email + password) |
| Database | Supabase PostgreSQL |
| Storage | Supabase Storage (private bucket) |
| AI | Google Gemini (`gemini-3.8-flash`) via `@google/genai` |
| Deployment | Vercel |

---

## Architecture

```
Browser (client components)
│
│  Auth, report submission, dashboards
│  All Supabase calls use the browser client
│
├── app/report/page.tsx       — report form + optional AI analysis button
├── app/dashboard/page.tsx    — user's reports, history, evidence
└── app/admin/page.tsx        — all reports, status controls, AI badges
         │
         │  POST /api/analyze-report
         │  { description, category }   ← only public text, no PII
         ▼
app/api/analyze-report/route.ts   (Next.js Route Handler — server-side only)
         │
         │  1. Verify Supabase session
         │  2. Rate-limit by user ID (best-effort, in-process)
         │  3. Validate input
         │  4. Call lib/gemini.ts → Gemini API
         │  5. Validate and return JSON
         ▼
Supabase insert stores ai_category, ai_severity, ai_priority, ai_summary
```

The `GEMINI_API_KEY` lives only in `.env.local` and is read exclusively inside the Route Handler. It is never sent to the browser.

---

## Report Categories

```
Road Damage · Garbage Accumulation · Broken Streetlight
Water Leakage · Drainage Problem · Other
```

## Report Statuses

```
pending → verified → resolved
                   ↘ rejected
```

---

## Local Setup

### Prerequisites

- Node.js 22 or later
- A [Supabase](https://supabase.com) project with:
  - Email auth enabled
  - A `civic_reports` table and `report_status_history` table (see schema below)
  - A private storage bucket named `civic-evidence`
  - Row Level Security policies configured
- A [Google AI Studio](https://aistudio.google.com) API key

### 1. Clone the repository

```bash
git clone https://github.com/ankitja678-sys/CivicProof.git
cd CivicProof
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env.local` file at the project root:

```
NEXT_PUBLIC_SUPABASE_URL=your_supabase_project_url
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your_supabase_anon_key
GEMINI_API_KEY=your_google_ai_studio_api_key
```

`GEMINI_API_KEY` has no `NEXT_PUBLIC_` prefix — it stays server-side only and is never bundled into the browser.

### 4. Set up the database

Run the following SQL in your Supabase SQL Editor to add the AI analysis columns (the base tables are assumed to exist):

```sql
ALTER TABLE civic_reports
  ADD COLUMN IF NOT EXISTS ai_category    TEXT
    CHECK (ai_category IN (
      'Road Damage', 'Garbage Accumulation', 'Broken Streetlight',
      'Water Leakage', 'Drainage Problem', 'Other'
    )),
  ADD COLUMN IF NOT EXISTS ai_severity    TEXT
    CHECK (ai_severity IN ('low', 'medium', 'high', 'critical')),
  ADD COLUMN IF NOT EXISTS ai_priority    SMALLINT
    CHECK (ai_priority BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS ai_summary     TEXT,
  ADD COLUMN IF NOT EXISTS ai_analyzed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_civic_reports_ai_priority
  ON civic_reports (ai_priority DESC NULLS LAST);
```

### 5. Set admin role

To grant a user admin access, run the following in the Supabase SQL Editor, replacing the UUID with the target user's ID:

```sql
UPDATE auth.users
SET raw_app_meta_data = raw_app_meta_data || '{"role": "admin"}'
WHERE id = 'your-user-uuid-here';
```

### 6. Run the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### 7. Build for production

```bash
npm run build
npm start
```

---

## Project Structure

```
civicproof/
├── app/
│   ├── layout.tsx                    # Root layout
│   ├── page.tsx                      # Public landing page
│   ├── login/page.tsx
│   ├── signup/page.tsx
│   ├── forgot-password/page.tsx
│   ├── reset-password/page.tsx
│   ├── report/page.tsx               # Report submission form
│   ├── dashboard/page.tsx            # User dashboard
│   ├── admin/page.tsx                # Admin dashboard
│   └── api/analyze-report/route.ts   # AI analysis Route Handler
├── components/
│   └── AIInsightBadge.tsx            # Severity / priority display
├── lib/
│   ├── gemini.ts                     # Gemini client — server-only
│   └── supabase/
│       ├── client.ts                 # Browser Supabase client
│       └── server.ts                 # Server Supabase client
├── .env.local                        # Secrets — not committed
├── next.config.ts
├── tsconfig.json
└── package.json
```

---

## Live Demo

**[https://civic-proof-5k01km7qo-ankitja678-sys-projects.vercel.app/](https://civic-proof-5k01km7qo-ankitja678-sys-projects.vercel.app/)**

---

## License

This project is licensed under the [MIT License](https://opensource.org/licenses/MIT).

```
MIT License

Copyright (c) 2026 CivicProof

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
