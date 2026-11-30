"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import AIInsightBadge from "@/components/AIInsightBadge";
import type { AIAnalysisResult } from "@/lib/gemini";

type HistoryItem = {
  id: string;
  report_id: string;
  old_status: string | null;
  new_status: string;
  changed_by: string | null;
  changed_at: string;
};

type Report = {
  id: string;
  category: string;
  description: string;
  location: string;
  status: string;
  created_at: string;
  evidence_path: string | null;
  evidence_url: string | null;
  history: HistoryItem[];
  // AI fields — nullable; present only when analysis was performed at submission
  ai_severity: AIAnalysisResult["severity"] | null;
  ai_priority: AIAnalysisResult["priority"] | null;
};

export default function DashboardPage() {
  const router = useRouter();

  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadReports() {
      const supabase = createClient();

      try {
        const { data: authData, error: authError } =
          await supabase.auth.getUser();

        if (authError || !authData.user) {
          router.replace("/login");
          return;
        }

        const { data, error: reportsError } = await supabase
          .from("civic_reports")
          .select(
            "id, category, description, location, status, created_at, evidence_path, ai_severity, ai_priority"
          )
          .eq("user_id", authData.user.id)
          .order("created_at", { ascending: false });

        if (reportsError) throw reportsError;

        const rows = data ?? [];

        const reportIds = rows.map((report) => report.id);

        let historyRows: HistoryItem[] = [];

        if (reportIds.length > 0) {
          const { data: historyData, error: historyError } =
            await supabase
              .from("report_status_history")
              .select(
                "id, report_id, old_status, new_status, changed_by, changed_at"
              )
              .in("report_id", reportIds)
              .order("changed_at", { ascending: true });

          if (historyError) throw historyError;

          historyRows = (historyData ?? []) as HistoryItem[];
        }

        const reportsWithDetails: Report[] = await Promise.all(
          rows.map(async (report) => {
            let evidenceUrl: string | null = null;

            if (report.evidence_path) {
              const { data: signedData, error: signedError } =
                await supabase.storage
                  .from("civic-evidence")
                  .createSignedUrl(report.evidence_path, 60 * 60);

              if (signedError) {
                console.error(
                  "Evidence preview error:",
                  signedError.message
                );
              } else {
                evidenceUrl = signedData?.signedUrl ?? null;
              }
            }

            const history = historyRows.filter(
              (item) => item.report_id === report.id
            );

            return {
              ...report,
              evidence_url: evidenceUrl,
              history,
            };
          })
        );

        if (active) {
          setReports(reportsWithDetails);
        }
      } catch (err) {
        console.error("Dashboard error:", err);

        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Reports load nahi ho paaye."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadReports();

    return () => {
      active = false;
    };
  }, [router]);

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.replace("/login");
  }

  const pendingReports = reports.filter(
    (report) => report.status === "pending"
  ).length;

  const verifiedReports = reports.filter(
    (report) => report.status === "verified"
  ).length;

  const resolvedReports = reports.filter(
    (report) => report.status === "resolved"
  ).length;

  function formatStatus(status: string) {
    return status.replaceAll("_", " ");
  }

  function getStatusStyle(status: string) {
    switch (status) {
      case "verified":
        return "bg-cyan-950 text-cyan-400";
      case "resolved":
        return "bg-green-950 text-green-400";
      case "rejected":
        return "bg-red-950 text-red-400";
      default:
        return "bg-amber-950 text-amber-400";
    }
  }

  function getHistoryStyle(status: string) {
    switch (status) {
      case "verified":
        return "border-cyan-400 bg-cyan-400";
      case "resolved":
        return "border-green-400 bg-green-400";
      case "rejected":
        return "border-red-400 bg-red-400";
      default:
        return "border-amber-400 bg-amber-400";
    }
  }

  function getHistoryMessage(item: HistoryItem) {
    if (!item.old_status) {
      return "Your civic report was submitted.";
    }

    switch (item.new_status) {
      case "verified":
        return "Your report has been verified by the admin.";
      case "resolved":
        return "Your reported civic issue has been marked as resolved.";
      case "rejected":
        return "Your report has been rejected.";
      case "pending":
        return "Your report status was changed to pending.";
      default:
        return `Report status changed to ${formatStatus(item.new_status)}.`;
    }
  }

  return (
    <main className="min-h-screen bg-[#020617] px-4 py-10 text-white">
      <div className="mx-auto max-w-6xl">

        <header className="mb-10 flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link
              href="/dashboard"
              className="text-2xl font-bold text-cyan-400"
            >
              CivicProof
            </Link>

            <h1 className="mt-5 text-3xl font-bold">My Dashboard</h1>

            <p className="mt-2 text-sm text-slate-400">
              Track your civic issue reports and their progress.
            </p>
          </div>

          <button
            onClick={handleLogout}
            className="rounded-xl border border-slate-700 px-5 py-3 text-sm font-semibold hover:bg-slate-800"
          >
            Logout
          </button>
        </header>

        <section className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
            <p className="text-sm text-slate-400">Total Reports</p>
            <p className="mt-3 text-4xl font-bold">{reports.length}</p>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
            <p className="text-sm text-slate-400">Pending</p>
            <p className="mt-3 text-4xl font-bold text-amber-400">
              {pendingReports}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
            <p className="text-sm text-slate-400">Verified</p>
            <p className="mt-3 text-4xl font-bold text-cyan-400">
              {verifiedReports}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
            <p className="text-sm text-slate-400">Resolved</p>
            <p className="mt-3 text-4xl font-bold text-green-400">
              {resolvedReports}
            </p>
          </div>
        </section>

        <Link
          href="/report"
          className="mb-10 inline-block rounded-xl bg-cyan-500 px-6 py-4 font-semibold text-slate-950 hover:bg-cyan-400"
        >
          + Report New Issue
        </Link>

        <section>
          <div className="mb-5 flex items-center justify-between">
            <h2 className="text-2xl font-bold">My Reports</h2>

            <span className="text-sm text-slate-400">
              {reports.length} total
            </span>
          </div>

          {loading && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-8 text-slate-400">
              Loading your reports...
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-800 bg-red-950 p-4 text-red-300">
              {error}
            </div>
          )}

          {!loading && !error && reports.length === 0 && (
            <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-900/50 p-10 text-center">
              <h3 className="text-xl font-semibold">No reports yet</h3>

              <p className="mt-2 text-slate-400">
                Submit a civic issue and track it here.
              </p>

              <Link
                href="/report"
                className="mt-6 inline-block rounded-xl border border-cyan-500 px-5 py-3 font-semibold text-cyan-400 hover:bg-cyan-950"
              >
                Submit Your First Report
              </Link>
            </div>
          )}

          <div className="space-y-6">
            {reports.map((report) => (
              <article
                key={report.id}
                className="rounded-2xl border border-slate-800 bg-slate-900 p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <h3 className="text-xl font-bold">
                    {report.category}
                  </h3>

                  <span
                    className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${getStatusStyle(
                      report.status
                    )}`}
                  >
                    {formatStatus(report.status)}
                  </span>
                </div>

                <p className="mt-4 leading-7 text-slate-300">
                  {report.description}
                </p>

                {/* AI severity + priority badges — compact, shown when available.
                    summary is intentionally omitted here for a cleaner user view. */}
                {report.ai_severity && report.ai_priority && (
                  <div className="mt-4">
                    <AIInsightBadge
                      severity={report.ai_severity}
                      priority={report.ai_priority}
                    />
                  </div>
                )}

                <p className="mt-3 text-sm text-slate-400">
                  Location: {report.location}
                </p>

                <p className="mt-3 text-sm text-slate-400">
                  Submitted:{" "}
                  {new Date(report.created_at).toLocaleString("en-IN")}
                </p>

                <p className="mt-3 break-all text-xs text-slate-500">
                  Report ID: {report.id}
                </p>

                {report.evidence_url && (
                  <div className="mt-5">
                    <p className="mb-3 text-sm font-semibold text-slate-300">
                      Uploaded Evidence
                    </p>

                    <a
                      href={report.evidence_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <img
                        src={report.evidence_url}
                        alt="Evidence uploaded with this civic report"
                        className="max-h-72 w-full rounded-xl border border-slate-700 object-contain object-left"
                      />
                    </a>

                    <p className="mt-2 text-xs text-slate-500">
                      Secure temporary link · Expires in 1 hour
                    </p>
                  </div>
                )}

                {report.evidence_path && !report.evidence_url && (
                  <p className="mt-4 text-sm text-amber-400">
                    Evidence photo preview is temporarily unavailable.
                  </p>
                )}

                <div className="mt-7 border-t border-slate-800 pt-6">
                  <h4 className="mb-5 text-lg font-semibold">
                    Report Status History
                  </h4>

                  {report.history.length === 0 ? (
                    <p className="text-sm text-slate-400">
                      No status history available yet.
                    </p>
                  ) : (
                    <div className="relative ml-2 space-y-6 border-l border-slate-700 pl-6">
                      {report.history.map((item) => (
                        <div key={item.id} className="relative">
                          <span
                            className={`absolute -left-[31px] top-1.5 h-3 w-3 rounded-full border-2 ${getHistoryStyle(
                              item.new_status
                            )}`}
                          />

                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${getStatusStyle(
                                item.new_status
                              )}`}
                            >
                              {formatStatus(item.new_status)}
                            </span>

                            <span className="text-xs text-slate-500">
                              {new Date(item.changed_at).toLocaleString(
                                "en-IN"
                              )}
                            </span>
                          </div>

                          <p className="mt-2 text-sm leading-6 text-slate-300">
                            {getHistoryMessage(item)}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
