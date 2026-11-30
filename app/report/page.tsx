"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import AIInsightBadge from "@/components/AIInsightBadge";
import type { AIAnalysisResult } from "@/lib/gemini";

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

const CATEGORIES = [
  "Road Damage",
  "Garbage Accumulation",
  "Broken Streetlight",
  "Water Leakage",
  "Drainage Problem",
  "Other",
] as const;

export default function ReportPage() {
  const router = useRouter();

  // --- Existing state (unchanged) ---
  const [category, setCategory] = useState("Road Damage");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [error, setError] = useState("");
  const [reportId, setReportId] = useState("");

  // --- AI analysis state (new) ---
  const [aiResult, setAiResult] = useState<AIAnalysisResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");
  // Snapshot of the description + category that produced the current aiResult.
  // Used to detect staleness before saving.
  const [analyzedDescription, setAnalyzedDescription] = useState("");
  const [analyzedCategory, setAnalyzedCategory] = useState("");

  // --- Existing auth check (unchanged) ---
  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    async function checkUser() {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (cancelled) return;

      if (authError || !user) {
        router.replace("/login");
        return;
      }

      setCheckingAuth(false);
    }

    checkUser();

    return () => {
      cancelled = true;
    };
  }, [router]);

  // --- Existing photo preview (unchanged) ---
  useEffect(() => {
    if (!photo) {
      setPreviewUrl("");
      return;
    }

    const url = URL.createObjectURL(photo);
    setPreviewUrl(url);

    return () => URL.revokeObjectURL(url);
  }, [photo]);

  // --- Existing photo validation (unchanged) ---
  function handlePhotoChange(file: File | null) {
    setError("");

    if (!file) {
      setPhoto(null);
      return;
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      setError("Please select a JPG, PNG, or WEBP image.");
      setPhoto(null);
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      setError("Image size must be 5 MB or less.");
      setPhoto(null);
      return;
    }

    setPhoto(file);
  }

  // --- AI analysis (new) ---
  async function analyzeWithAI() {
    setAiLoading(true);
    setAiError("");
    setAiResult(null);

    try {
      const res = await fetch("/api/analyze-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description, category }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error ?? "AI analysis failed.");
      }

      setAiResult(data as AIAnalysisResult);
      // Snapshot the inputs that produced this result
      setAnalyzedDescription(description);
      setAnalyzedCategory(category);
      // Pre-fill category with AI suggestion — user can still override
      setCategory(data.suggested_category);
    } catch (err) {
      setAiError(
        err instanceof Error ? err.message : "AI analysis unavailable."
      );
    } finally {
      setAiLoading(false);
    }
  }

  // Clear stale AI result when description changes (Points 4 & 5)
  function handleDescriptionChange(value: string) {
    setDescription(value);
    setAiResult(null);
    setAiError("");
  }

  // Clear stale AI result when category changes (Points 4 & 5)
  function handleCategoryChange(value: string) {
    setCategory(value);
    setAiResult(null);
    setAiError("");
  }

  // --- Existing submit (additive only — AI fields appended, no existing logic changed) ---
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);

    const supabase = createClient();
    let uploadedPath: string | null = null;

    try {
      // 1. Verify logged-in user
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError || !user) {
        router.replace("/login");
        return;
      }

      // 2. Generate report ID
      const id = crypto.randomUUID();

      // 3. Upload evidence into user's private folder
      if (photo) {
        const extension = photo.name.split(".").pop()?.toLowerCase();

        if (!extension || !["jpg", "jpeg", "png", "webp"].includes(extension)) {
          throw new Error("Invalid image extension.");
        }

        uploadedPath = `${user.id}/${id}/evidence.${extension}`;

        const { error: uploadError } = await supabase.storage
          .from("civic-evidence")
          .upload(uploadedPath, photo, {
            contentType: photo.type,
            upsert: false,
          });

        if (uploadError) {
          throw new Error(`Photo upload failed: ${uploadError.message}`);
        }
      }

      // 4. Guard against saving a stale AI result.
      //    If the user edited description or category after analysis, the
      //    result no longer corresponds to the current form values.
      const aiResultIsStale =
        aiResult !== null &&
        (description !== analyzedDescription ||
          category !== analyzedCategory);

      // 5. Save report linked to authenticated user
      const { error: insertError } = await supabase
        .from("civic_reports")
        .insert({
          id,
          user_id: user.id,
          category,
          description: description.trim(),
          location: location.trim(),
          evidence_path: uploadedPath,
          status: "pending",
          // AI fields — only included when analysis was performed and is not stale
          ...(aiResult && !aiResultIsStale && {
            ai_category: aiResult.suggested_category,
            ai_severity: aiResult.severity,
            ai_priority: aiResult.priority,
            ai_summary: aiResult.summary,
            ai_analyzed_at: new Date().toISOString(),
          }),
        });

      if (insertError) {
        throw new Error(`Report save failed: ${insertError.message}`);
      }

      // 6. Show confirmation
      setReportId(id);
    } catch (err: unknown) {
      console.error("REPORT SUBMISSION FAILED:", err);

      // Remove uploaded photo if database insert failed
      if (uploadedPath) {
        const { error: cleanupError } = await supabase.storage
          .from("civic-evidence")
          .remove([uploadedPath]);

        if (cleanupError) {
          console.error("Evidence cleanup failed:", cleanupError.message);
        }
      }

      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  function resetForm() {
    setCategory("Road Damage");
    setDescription("");
    setLocation("");
    setPhoto(null);
    setError("");
    setReportId("");
    setAiResult(null);
    setAiError("");
    setAnalyzedDescription("");
    setAnalyzedCategory("");
  }

  if (checkingAuth) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-white">
        Checking your account...
      </main>
    );
  }

  if (reportId) {
    return (
      <main className="min-h-screen bg-slate-950 px-6 py-16 text-white">
        <div className="mx-auto max-w-3xl rounded-3xl border border-emerald-500/30 bg-emerald-950/40 p-8">
          <h1 className="mb-4 text-3xl font-bold text-emerald-400">
            Report submitted successfully!
          </h1>

          <p className="mb-8 text-lg text-slate-300">
            Your report is now linked to your CivicProof account.
          </p>

          <div className="mb-8 rounded-2xl bg-slate-900 p-6">
            <p className="mb-2 text-slate-400">
              Your CivicProof Report ID
            </p>

            <p className="break-all text-xl font-semibold text-emerald-400">
              {reportId}
            </p>

            <button
              type="button"
              onClick={() => navigator.clipboard.writeText(reportId)}
              className="mt-4 text-emerald-400 underline"
            >
              Copy Report ID
            </button>
          </div>

          <p className="mb-4 text-slate-300">
            Status: Pending verification
          </p>

          {photo && (
            <p className="mb-6 text-emerald-300">
              Evidence photo uploaded successfully.
            </p>
          )}

          <div className="flex flex-wrap gap-4">
            <Link
              href="/dashboard"
              className="rounded-full bg-emerald-500 px-8 py-4 font-semibold text-slate-950 hover:bg-emerald-400"
            >
              Go to Dashboard
            </Link>

            <button
              type="button"
              onClick={resetForm}
              className="rounded-full border border-slate-600 px-8 py-4 font-semibold hover:bg-slate-800"
            >
              Submit Another Report
            </button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-950 px-6 py-16 text-white">
      <div className="mx-auto max-w-3xl">
        <Link
          href="/dashboard"
          className="mb-8 inline-block text-emerald-400 hover:underline"
        >
          ← Back to Dashboard
        </Link>

        <h1 className="mb-4 text-4xl font-bold">
          Report a Civic Issue
        </h1>

        <p className="mb-10 text-lg text-slate-400">
          Help improve your community by reporting problems with
          accurate information and supporting evidence.
        </p>

        <form
          onSubmit={handleSubmit}
          className="space-y-6 rounded-3xl border border-slate-800 bg-slate-900/70 p-8"
        >
          {/* Category — clearing AI result on change */}
          <div>
            <label htmlFor="category" className="mb-2 block font-medium">
              Issue Category
            </label>

            <select
              id="category"
              value={category}
              onChange={(event) => handleCategoryChange(event.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-4"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat}>{cat}</option>
              ))}
            </select>
          </div>

          {/* Description — clearing AI result on change */}
          <div>
            <label htmlFor="description" className="mb-2 block font-medium">
              Description
            </label>

            <textarea
              id="description"
              required
              minLength={10}
              maxLength={1000}
              rows={5}
              value={description}
              onChange={(event) =>
                handleDescriptionChange(event.target.value)
              }
              placeholder="Describe the civic issue..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-4"
            />

            <p className="mt-1 text-sm text-slate-500">
              {description.length}/1000 characters
            </p>
          </div>

          {/* AI Analyze button — shown once description meets minimum length */}
          {description.length >= 10 && (
            <div className="space-y-3">
              <button
                type="button"
                onClick={analyzeWithAI}
                disabled={aiLoading}
                className="rounded-full border border-emerald-500/50 bg-emerald-500/10 px-5 py-2.5 text-sm font-semibold text-emerald-400 transition hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {aiLoading ? "Analyzing..." : "✦ Analyze with AI"}
              </button>

              {/* AI error — informational only, does not block submission */}
              {aiError && (
                <p className="rounded-xl border border-amber-500/30 bg-amber-950/40 px-4 py-3 text-sm text-amber-300">
                  {aiError}
                </p>
              )}

              {/* AI result badge */}
              {aiResult && (
                <AIInsightBadge
                  severity={aiResult.severity}
                  priority={aiResult.priority}
                  summary={aiResult.summary}
                />
              )}
            </div>
          )}

          {/* Location (unchanged) */}
          <div>
            <label htmlFor="location" className="mb-2 block font-medium">
              Issue Location
            </label>

            <input
              id="location"
              required
              minLength={3}
              maxLength={300}
              value={location}
              onChange={(event) => setLocation(event.target.value)}
              placeholder="Street, area, city"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-4"
            />
          </div>

          {/* Photo (unchanged) */}
          <div>
            <label htmlFor="photo" className="mb-2 block font-medium">
              Evidence Photo (Optional)
            </label>

            <input
              id="photo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) =>
                handlePhotoChange(event.target.files?.[0] ?? null)
              }
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-4"
            />

            <p className="mt-2 text-sm text-slate-500">
              JPG, PNG or WEBP. Maximum size: 5 MB.
            </p>

            {previewUrl && (
              <div className="mt-4">
                <img
                  src={previewUrl}
                  alt="Selected evidence preview"
                  className="max-h-72 rounded-xl border border-slate-700 object-contain"
                />

                <button
                  type="button"
                  onClick={() => setPhoto(null)}
                  className="mt-3 text-sm text-red-400 underline"
                >
                  Remove photo
                </button>
              </div>
            )}
          </div>

          {/* Form error (unchanged) */}
          {error && (
            <div
              role="alert"
              className="whitespace-pre-wrap rounded-xl border border-red-500/30 bg-red-950/40 p-4 text-red-300"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-full bg-emerald-500 px-8 py-4 font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? "Submitting Report..." : "Submit Report"}
          </button>
        </form>
      </div>
    </main>
  );
}
