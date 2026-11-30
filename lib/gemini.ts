import { GoogleGenAI, Type } from "@google/genai";

// SDK reads GEMINI_API_KEY from process.env automatically.
// This module must only be imported in server-side code (Route Handlers,
// Server Components, Server Actions). Never import it in client components.
const ai = new GoogleGenAI({});

export const VALID_CATEGORIES = [
  "Road Damage",
  "Garbage Accumulation",
  "Broken Streetlight",
  "Water Leakage",
  "Drainage Problem",
  "Other",
] as const;

export type ValidCategory = (typeof VALID_CATEGORIES)[number];

export type AIAnalysisResult = {
  suggested_category: ValidCategory;
  severity: "low" | "medium" | "high" | "critical";
  priority: 1 | 2 | 3 | 4 | 5;
  summary: string;
};

const SYSTEM_INSTRUCTION = `
You are a civic issue classification assistant for a government reporting platform.
Classify the reported issue using ONLY the information provided.
Do not infer personal details, user identity, or location specifics.

Severity rubric:
- critical: immediate public safety risk (open manhole, exposed wires, flooding road)
- high: significant daily-life impact (major pothole, complete streetlight failure, burst pipe)
- medium: noticeable but non-dangerous (garbage accumulation, partial road crack, dim light)
- low: cosmetic or minor inconvenience

Priority is an integer 1 to 5. 5 is most urgent. Align it with severity:
critical→5, high→4, medium→3, low→1 or 2.

Summary must be one or two plain sentences, under 80 words, with no personal details.
`.trim();

export async function analyzeReport(
  description: string,
  category: string
): Promise<AIAnalysisResult> {
  const response = await ai.models.generateContent({
    model: "gemini-3.8-flash",
    contents: `Category: ${category}\n\nDescription: ${description}`,
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
      responseMimeType: "application/json",
      responseJsonSchema: {
        type: Type.OBJECT,
        properties: {
          suggested_category: {
            type: Type.STRING,
            enum: [...VALID_CATEGORIES],
            description: "Best matching category from the allowed list.",
          },
          severity: {
            type: Type.STRING,
            enum: ["low", "medium", "high", "critical"],
          },
          priority: {
            type: Type.INTEGER,
            description: "Integer from 1 (lowest) to 5 (highest urgency).",
          },
          summary: {
            type: Type.STRING,
            description: "One or two plain sentences, under 80 words.",
          },
        },
        required: ["suggested_category", "severity", "priority", "summary"],
        propertyOrdering: [
          "suggested_category",
          "severity",
          "priority",
          "summary",
        ],
      },
      temperature: 0.1,
    },
  });

  // Parse JSON — Gemini guarantees valid JSON when responseMimeType is set,
  // but we guard anyway in case of unexpected model behaviour.
  let raw: unknown;
  try {
    raw = JSON.parse(response.text ?? "{}");
  } catch {
    throw new Error("Gemini returned a non-JSON response.");
  }

  if (typeof raw !== "object" || raw === null) {
    throw new Error("Gemini response is not an object.");
  }

  const { suggested_category, severity, priority, summary } =
    raw as Record<string, unknown>;

  // --- Field validation ---

  // suggested_category: fall back to "Other" for any unrecognised value
  // rather than throwing, so a minor model deviation does not block the user.
  const safeCategory: ValidCategory = VALID_CATEGORIES.includes(
    suggested_category as ValidCategory
  )
    ? (suggested_category as ValidCategory)
    : "Other";

  // severity: must be exactly one of the four allowed strings
  const validSeverities = ["low", "medium", "high", "critical"] as const;
  if (!validSeverities.includes(severity as (typeof validSeverities)[number])) {
    throw new Error(`Invalid severity value: ${String(severity)}`);
  }

  // priority: must be a true integer 1–5; no string coercion (Number.isInteger
  // returns false for strings, floats, NaN, and Infinity)
  if (
    !Number.isInteger(priority) ||
    (priority as number) < 1 ||
    (priority as number) > 5
  ) {
    throw new Error(`Invalid priority value: ${String(priority)}`);
  }

  // summary: must be a non-empty string; reject (not truncate) if over 500 chars
  if (typeof summary !== "string" || summary.trim().length === 0) {
    throw new Error("Missing or empty summary.");
  }
  if (summary.trim().length > 500) {
    throw new Error("AI summary exceeds maximum length.");
  }

  return {
    suggested_category: safeCategory,
    severity: severity as AIAnalysisResult["severity"],
    priority: priority as AIAnalysisResult["priority"],
    summary: summary.trim(),
  };
}
