import type { AIAnalysisResult } from "@/lib/gemini";

type Props = {
  severity: AIAnalysisResult["severity"];
  priority: AIAnalysisResult["priority"];
  // summary is optional — omit it for the compact dashboard view
  summary?: string;
};

const severityStyles: Record<AIAnalysisResult["severity"], string> = {
  low: "bg-green-950 text-green-400 border-green-800",
  medium: "bg-yellow-950 text-yellow-400 border-yellow-800",
  high: "bg-orange-950 text-orange-400 border-orange-800",
  critical: "bg-red-950 text-red-400 border-red-800",
};

const severityLabels: Record<AIAnalysisResult["severity"], string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  critical: "Critical",
};

export default function AIInsightBadge({ severity, priority, summary }: Props) {
  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900/60 p-4 space-y-3">
      <p className="text-xs font-semibold uppercase tracking-widest text-slate-400">
        AI Suggestion · For reference only
      </p>
      <div className="flex flex-wrap gap-3">
        <span
          className={`rounded-full border px-3 py-1 text-xs font-semibold ${severityStyles[severity]}`}
        >
          Severity: {severityLabels[severity]}
        </span>
        <span className="rounded-full border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-300">
          Priority: {priority} / 5
        </span>
      </div>
      {/* Only render summary when provided — omitted in compact dashboard view */}
      {summary && (
        <p className="text-sm leading-6 text-slate-300">{summary}</p>
      )}
    </div>
  );
}
