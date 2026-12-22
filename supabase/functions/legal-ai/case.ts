// Pure helpers for the case details the reader returns (kept apart so they can be tested without the edge runtime).

// The reader answers the case details as flat top-level fields (case_title, case_area, …). Older answers had a nested
// "case" object, and the model sometimes sent that object as a broken string like '<parameter name="title">…'.
// This turns any of those shapes into one plain object.
const FIELDS = ["title", "area", "our_role", "case_number", "auto_number", "court", "circuit", "judge", "opponent",
  "opponent_lawyer", "law_office", "lawyer_name", "claimed_amount_kd", "employee_name", "box"] as const;
export const BOXES = ["municipality", "manpower", "labour", "misdemeanor", "commercial_misdemeanor", "traffic", "other"];

export function parseLoose(v: unknown): Record<string, unknown> {
  if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  if (typeof v !== "string" || !v.trim()) return {};
  try { const j = JSON.parse(v); if (j && typeof j === "object" && !Array.isArray(j)) return j; } catch { /* not JSON */ }
  const out: Record<string, unknown> = {};
  const re = /<parameter name="([a-z_]+)">([\s\S]*?)(?=<\/parameter>|<parameter name=|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(v))) { const val = m[2].trim(); if (val) out[m[1]] = val; }
  return out;
}

export function caseFields(r: any): Record<string, any> {
  const nested = parseLoose(r?.case);
  const c: Record<string, any> = {};
  for (const k of FIELDS) {
    const flat = r?.[k === "case_number" ? "case_number" : `case_${k}`];
    const v = flat ?? nested[k];
    if (v !== undefined && v !== null && String(v).trim() !== "") c[k] = typeof v === "string" ? v.trim() : v;
  }
  if (c.area && !["commercial", "labour", "health", "other"].includes(c.area)) delete c.area;
  if (c.box && !BOXES.includes(c.box)) delete c.box;
  if (c.our_role && !["plaintiff", "defendant", "other"].includes(c.our_role)) delete c.our_role;
  return c;
}

const KIND_AR: Record<string, string> = { pleading: "مذكرة / صحيفة دعوى", judgment: "حكم", hearing: "محضر جلسة", notice: "إعلان / إنذار",
  expert: "تقرير خبير", chat: "محادثة المحامي", contract: "عقد", invoice: "أتعاب", evidence: "مستند", other: "ورقة قانونية" };

// A full, readable title: the reader's own title when it gave one, else built from what is known. Never a cut sentence.
export function caseTitle(c: Record<string, any>, kind?: string): string {
  const t = String(c.title ?? "").replace(/\s+/g, " ").trim();
  if (t.length >= 8) return t.length <= 120 ? t : t.slice(0, t.lastIndexOf(" ", 117)) + "…";
  const parts = [KIND_AR[kind ?? ""] ?? "قضية", c.opponent && `ضد ${c.opponent}`, c.case_number && `رقم ${c.case_number}`].filter(Boolean);
  return parts.length > 1 ? parts.join(" — ") : "قضية جديدة (اكتب عنوانها)";
}

// The old reader named a case by cutting its summary at 80 characters. Such a title (or the generic one) may be
// replaced by a proper title from a later paper; a title an owner wrote is never touched.
export function isAutoTitle(title: string, summaries: string[]): boolean {
  const t = String(title ?? "").trim();
  if (!t || t === "قضية جديدة" || t === "قضية جديدة (اكتب عنوانها)") return true;
  if (Object.values(KIND_AR).concat("قضية").some((k) => t.startsWith(`${k} — `))) return true; // built by caseTitle from parts
  return summaries.some((s) => s && String(s).slice(0, 80) === t);
}
