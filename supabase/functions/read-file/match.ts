// How a paper is matched to our own records. Kept apart so the trial page and the tests use the very same code.
export const norm = (s: string) => String(s || "").toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي")
  .replace(/\b(co|company|est|trading|general|w\.?l\.?l|llc|kscc|شركه|مؤسسه|للتجاره|العامه|ذات|مسؤوليه|محدوده)\b/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const digits = (s: string) => String(s || "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/\D/g, "");
// name similarity: share of words of the shorter name found in the other
export const nameScore = (a: string, b: string) => {
  const x = norm(a).split(" ").filter((w) => w.length > 1), y = norm(b).split(" ").filter((w) => w.length > 1);
  if (!x.length || !y.length) return 0;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  return s.filter((w) => l.includes(w)).length / s.length;
};

// Which supplier a proof of payment went to: the bank account on file, then the name a person confirmed on an earlier receipt, then the name.
// Two suppliers that fit equally well are left for the person to choose.
export async function payee(db: any, r: any) {
  const { data: sups } = await db.from("suppliers").select("id, name").eq("active", true);
  const byId = (id: string) => (sups ?? []).find((s: any) => s.id === id);
  const acc = String(r.payee_account || "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
  if (acc.length >= 8) {
    const { data: banks } = await db.from("supplier_bank").select("supplier_id, account_no, iban");
    const hits = (banks ?? []).filter((b: any) => [b.account_no, b.iban].some((x) => x && String(x).replace(/[^0-9A-Za-z]/g, "").toUpperCase() === acc));
    const s = hits.length === 1 ? byId(hits[0].supplier_id) : null;
    if (s) return { id: s.id, name: s.name, by: "account" };
  }
  const n = norm(r.payee_name);
  if (!n) return null;
  const { data: old } = await db.from("supplier_receipts").select("supplier_id, payee_name").is("voided_at", null).not("payee_name", "is", null);
  const seen = [...new Set((old ?? []).filter((x: any) => norm(x.payee_name) === n).map((x: any) => x.supplier_id))] as string[];
  if (seen.length === 1 && byId(seen[0])) return { id: seen[0], name: byId(seen[0]).name, by: "before" };
  const best = (sups ?? []).map((s: any) => [s, nameScore(r.payee_name, s.name)] as const).filter((x: any) => x[1] >= 0.6).sort((a: any, b: any) => b[1] - a[1]);
  if (!best.length || (best[1] && best[1][1] === best[0][1])) return null;
  return { id: best[0][0].id, name: best[0][0].name, by: "name" };
}
