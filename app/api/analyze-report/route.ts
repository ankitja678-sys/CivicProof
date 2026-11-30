import { type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { analyzeReport, VALID_CATEGORIES } from "@/lib/gemini";

// ---------------------------------------------------------------------------
// RATE LIMITER — in-process token bucket, best-effort only.
// This state is local to one server process. It resets on restart and is NOT
// shared across multiple instances (e.g. serverless functions, multiple
// workers, or clustered deployments). Do not treat this as production-grade
// rate limiting. For a production deployment, replace with a distributed
// store such as Redis (e.g. Upstash).
// ---------------------------------------------------------------------------
const RATE_LIMIT_MAX = 10;
const RATE_LIMIT_WINDOW_MS = 60_000;
const rateLimitStore = new Map<string, { count: number; windowStart: number }>();

function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const record = rateLimitStore.get(userId);

  if (!record || now - record.windowStart > RATE_LIMIT_WINDOW_MS) {
    rateLimitStore.set(userId, { count: 1, windowStart: now });
    return true;
  }
  if (record.count >= RATE_LIMIT_MAX) return false;
  record.count += 1;
  return true;
}

export async function POST(request: NextRequest) {
  // 1. Authenticate — verify the caller has a valid Supabase session.
  //    GEMINI_API_KEY is never sent to the browser; it only lives here on
  //    the server and in .env.local.
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }

  // 2. Rate limit (best-effort, see comment above)
  if (!checkRateLimit(user.id)) {
    return Response.json(
      { error: "Too many requests. Please wait before analyzing again." },
      { status: 429 }
    );
  }

  // 3. Parse request body — reject malformed JSON with 400
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (typeof body !== "object" || body === null) {
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }

  const { description, category } = body as Record<string, unknown>;

  // 4. Validate description — string, 10–2000 characters
  if (
    typeof description !== "string" ||
    description.length < 10 ||
    description.length > 2000
  ) {
    return Response.json(
      { error: "Description must be between 10 and 2000 characters." },
      { status: 400 }
    );
  }

  // 5. Validate category — must be one of the six existing values
  if (
    typeof category !== "string" ||
    !VALID_CATEGORIES.includes(category as (typeof VALID_CATEGORIES)[number])
  ) {
    return Response.json({ error: "Invalid category value." }, { status: 400 });
  }

  // 6. Call Gemini — only description and category are forwarded.
  //    No user ID, email, location, photo, or report ID is sent.
  try {
    const result = await analyzeReport(description, category);
    return Response.json(result);
  } catch (err) {
    // Log server-side for debugging; return a safe generic message to the client.
    console.error("[analyze-report] Gemini error:", err);
    return Response.json(
      { error: "AI analysis unavailable. You can still submit your report." },
      { status: 500 }
    );
  }
}
