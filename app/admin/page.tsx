"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import AIInsightBadge from "@/components/AIInsightBadge";
import type { AIAnalysisResult } from "@/lib/gemini";

type Report = {
  id: string;
  user_id: string | null;
  category: string;
  description: string;
  location: string;
  status: string;
  created_at: string;
  evidence_path: string | null;
  evidence_url: string | null;
  // AI fields — nullable; present only when analysis was performed at submission
  ai_category: string | null;
  ai_severity: AIAnalysisResult["severity"] | null;
  ai_priority: AIAnalysisResult["priority"] | null;
  ai_summary: string | null;
};

const STATUSES = ["pending", "verified", "resolved", "rejected"];

export default function AdminPage() {
  const router = useRouter();
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updatingId, setUpdatingId] = useState("");

  useEffect(() => {
    let active = true;

    async function loadAdminReports() {
      const supabase = createClient();

      try {
        const { data: authData, error: authError } =
          await supabase.auth.getUser();

        if (authError || !authData.user) {
          router.replace("/login");
          return;
        }

        if (authData.user.app_metadata?.role !== "admin") {
          router.replace("/dashboard");
          return;
        }

        const { data, error: queryError } = await supabase
          .from("civic_reports")
          .select(
            "id, user_id, category, description, location, status, created_at, evidence_path, ai_category, ai_severity, ai_priority, ai_summary"
          )
          .order("created_at", { ascending: false });

        if (queryError) throw queryError;

        const rows = data ?? [];

        const reportsWithPhotos = await Promise.all(
          rows.map(async (report) => {
            let evidenceUrl: string | null = null;

            if (report.evidence_path) {
              const { data: signedData, error: signedError } =
                await supabase.storage
                  .from("civic-evidence")
                  .createSignedUrl(report.evidence_path, 3600);

              if (signedError) {
                console.error("Admin evidence error:", signedError.message);
              } else {
                evidenceUrl = signedData.signedUrl;
              }
            }

            return {
              ...report,
              evidence_url: evidenceUrl,
            };
          })
        );

        if (active) setReports(reportsWithPhotos);
      } catch (err) {
        console.error("Admin dashboard error:", err);
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Reports load nahi ho paayi."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadAdminReports();

    return () => {
      active = false;
    };
  }, [router]);

  // Status update — unchanged; AI fields have no effect on this logic
  async function updateStatus(reportId: string, newStatus: string) {
    setUpdatingId(reportId);
    setError("");

    const supabase = createClient();

    const { error: updateError } = await supabase
      .from("civic_reports")
      .update({ status: newStatus })
      .eq("id", reportId);

    if (updateError) {
      setError(updateError.message);
    } else {
      setReports((current) =>
        current.map((report) =>
          report.id === reportId
            ? { ...report, status: newStatus }
            : report
        )
      );
    }

    setUpdatingId("");
  }

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.replace("/login");
  }

  const pending = reports.filter((r) => r.status === "pending").length;
  const verified = reports.filter((r) => r.status === "verified").length;
  const resolved = reports.filter((r) => r.status === "resolved").length;
  const rejected = reports.filter((r) => r.status === "rejected").length;

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-10 text-white">
      <div className="mx-auto max-w-6xl">
        <header className="mb-10 flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link href="/dashboard" className="text-2xl font-bold text-cyan-400">
              CivicProof
            </Link>
            <h1 className="mt-5 text-3xl font-bold">Admin Dashboard</h1>
            <p className="mt-2 text-slate-400">
              Review and manage submitted civic issues.
            </p>
          </div>

          <button
            onClick={handleLogout}
            className="rounded-xl border border-slate-700 px-5 py-3 hover:bg-slate-800"
          >
            Logout
          </button>
        </header>

        <section className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[
            ["Total Reports", reports.length, "text-white"],
            ["Pending", pending, "text-amber-400"],
            ["Verified", verified, "text-cyan-400"],
            ["Resolved", resolved, "text-green-400"],
          ].map(([label, value, color]) => (
            <div
              key={String(label)}
              className="rounded-2xl border border-slate-800 bg-slate-900 p-5"
            >
              <p className="text-sm text-slate-400">{label}</p>
              <p className={`mt-3 text-3xl font-bold ${color}`}>
                {value}
              </p>
            </div>
          ))}
        </section>

        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl font-bold">All Civic Reports</h2>
          <span className="text-sm text-slate-400">
            {rejected} rejected
          </span>
        </div>

        {error && (
          <div className="mb-5 rounded-xl border border-red-800 bg-red-950 p-4 text-red-300">
            {error}
          </div>
        )}

        {loading && (
          <p className="rounded-xl bg-slate-900 p-6 text-slate-300">
            Loading reports...
          </p>
        )}

        {!loading && !error && reports.length === 0 && (
          <p className="rounded-xl bg-slate-900 p-8 text-center text-slate-400">
            No reports submitted yet.
          </p>
        )}

        <div className="space-y-6">
          {reports.map((report) => (
            <article
              key={report.id}
              className="rounded-2xl border border-slate-800 bg-slate-900 p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-xl font-bold">{report.category}</h3>
                  <p className="mt-2 text-sm text-slate-400">
                    {report.location}
                  </p>
                </div>

                <span className="rounded-full bg-slate-800 px-3 py-1 text-sm capitalize text-cyan-300">
                  {report.status.replaceAll("_", " ")}
                </span>
              </div>

              <p className="mt-5 leading-7 text-slate-300">
                {report.description}
              </p>

              {/* AI insight — shown when analysis was performed at submission.
                  Labelled as suggestion only; has no effect on admin controls. */}
              {report.ai_severity && report.ai_priority && report.ai_summary && (
                <div className="mt-5">
                  <AIInsightBadge
                    severity={report.ai_severity}
                    priority={report.ai_priority}
                    summary={report.ai_summary}
                  />
                </div>
              )}

              <p className="mt-4 break-all text-xs text-slate-500">
                Report ID: {report.id}
              </p>

              <p className="mt-2 break-all text-xs text-slate-500">
                User ID: {report.user_id ?? "Not available"}
              </p>

              <p className="mt-2 text-xs text-slate-500">
                Submitted: {new Date(report.created_at).toLocaleString("en-IN")}
              </p>

              {report.evidence_url && (
                <div className="mt-5">
                  <p className="mb-2 text-sm font-semibold text-slate-300">
                    Evidence Photo
                  </p>
                  <a
                    href={report.evidence_url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <img
                      src={report.evidence_url}
                      alt="Report evidence"
                      className="max-h-72 rounded-xl border border-slate-700 object-contain"
                    />
                  </a>
                </div>
              )}

              {report.evidence_path && !report.evidence_url && (
                <p className="mt-4 text-sm text-amber-400">
                  Evidence preview unavailable.
                </p>
              )}

              {/* Status update — unchanged; admin retains full control */}
              <div className="mt-6 border-t border-slate-800 pt-5">
                <label className="mb-2 block text-sm font-semibold text-slate-300">
                  Update Report Status
                </label>

                <select
                  value={report.status}
                  disabled={updatingId === report.id}
                  onChange={(e) =>
                    updateStatus(report.id, e.target.value)
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none focus:border-cyan-500 sm:max-w-xs"
                >
                  {STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status.replaceAll("_", " ").toUpperCase()}
                    </option>
                  ))}
                </select>

                {updatingId === report.id && (
                  <span className="ml-3 text-sm text-cyan-400">
                    Updating...
                  </span>
                )}
              </div>
            </article>
          ))}
        </div>
      </div>
    </main>
  );
}
