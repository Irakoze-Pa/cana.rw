import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Circle, Printer, RefreshCw, ShieldCheck } from "lucide-react";
import api from "@/services/api";
import { useToast } from "@/context/toastContext";
import { useConfirmation } from "@/context/confirmationContext";
import { printCanaDocument } from "@/modules/management/utils/printCanaDocument";

type Checklist = {
  treasuryReconciled: boolean;
  customerBalancesReviewed: boolean;
  supplierBalancesReviewed: boolean;
  rawMaterialsCounted: boolean;
  finishedGoodsCounted: boolean;
  taxReviewed: boolean;
  assetsAndLoansReviewed: boolean;
  cutoffReviewed: boolean;
};
type Review = { year: number; status: "in_progress" | "reviewed"; checklist: Checklist; notes?: string; reviewedAt?: string; reviewedBy?: { fullName?: string }; history?: Array<{ event: "review_completed" | "review_reopened"; at: string; reason?: string; by?: { fullName?: string } }>; snapshot?: Record<string, number | string | undefined> | null };
type CloseWorkspace = {
  summary: { revenue: number; expenses: number; netProfit: number; assets: number; liabilities: number; equity: number };
  trialBalance: Array<{ debitBalance: number; creditBalance: number }>;
  journals: Array<{ date: string; status: string }>;
};
type InventorySnapshot = { totalQuantity?: number; totalInventoryValue?: number };
type FinishedBalance = { store: string; quantity: number; valuation?: { inventoryValue?: number; status?: string; sourceBatch?: string } };

const checklistItems: Array<{ key: keyof Checklist; label: string; detail: string }> = [
  { key: "treasuryReconciled", label: "Treasury reconciled", detail: "Match bank, cash and mobile money balances to statements and cash counts." },
  { key: "customerBalancesReviewed", label: "Customer balances reviewed", detail: "Confirm open invoices, receipts, unapplied amounts and customer opening balances." },
  { key: "supplierBalancesReviewed", label: "Supplier balances reviewed", detail: "Match supplier statements, purchase receipts, payments and pending cheques." },
  { key: "rawMaterialsCounted", label: "Raw materials counted", detail: "Count stock in kg and packs, then reconcile lot balances and approved variances." },
  { key: "finishedGoodsCounted", label: "Finished goods counted", detail: "Count packs and kg separately in the Production Store and Sales Store." },
  { key: "taxReviewed", label: "VAT and tax reviewed", detail: "Check input/output VAT, tax obligations, invoices and supporting documents." },
  { key: "assetsAndLoansReviewed", label: "Equipment and loans reviewed", detail: "Confirm equipment still held, asset values, loan balances and repayments." },
  { key: "cutoffReviewed", label: "Year-end cut-off reviewed", detail: "Check deliveries, completed batches, sales, expenses and payments are in the right period." },
];
const emptyChecklist = (): Checklist => Object.fromEntries(checklistItems.map((item) => [item.key, false])) as Checklist;
const money = (value: number) => `${Number(value || 0).toLocaleString("en-RW", { maximumFractionDigits: 0 })} RWF`;
const yearDate = (year: number, last = false) => `${year}-${last ? "12-31" : "01-01"}`;

export default function YearEndReviewPanel({ canReopen, accountingStartDate }: { canReopen: boolean; accountingStartDate?: string }) {
  const { toast } = useToast();
  const { confirm } = useConfirmation();
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [review, setReview] = useState<Review | null>(null);
  const [draftChecklist, setDraftChecklist] = useState<Checklist>(emptyChecklist());
  const [notes, setNotes] = useState("");
  const [workspace, setWorkspace] = useState<CloseWorkspace | null>(null);
  const [stock, setStock] = useState<InventorySnapshot>({});
  const [finishedBalances, setFinishedBalances] = useState<FinishedBalance[]>([]);
  const [reopenReason, setReopenReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const [reviewResponse, workspaceResponse, stockResponse, finishedResponse] = await Promise.all([
        api.get<{ data: Review }>(`/accounting/period-review/${year}`),
        api.get<{ data: CloseWorkspace }>(`/accounting/workspace?from=${yearDate(year)}&to=${yearDate(year, true)}`),
        api.get<{ data: InventorySnapshot }>("/inventory/summary"),
        api.get<{ data: FinishedBalance[] }>("/finished-goods/balances"),
      ]);
      const saved = reviewResponse.data.data;
      setReview(saved);
      setDraftChecklist({ ...emptyChecklist(), ...(saved.checklist || {}) });
      setNotes(saved.notes || "");
      setWorkspace(workspaceResponse.data.data);
      setStock(stockResponse.data.data || {});
      setFinishedBalances(finishedResponse.data.data || []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the year-end review.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load(); }, [year]);

  const trialDebit = useMemo(() => Number((workspace?.trialBalance || []).reduce((sum, row) => sum + Number(row.debitBalance || 0), 0).toFixed(2)), [workspace]);
  const trialCredit = useMemo(() => Number((workspace?.trialBalance || []).reduce((sum, row) => sum + Number(row.creditBalance || 0), 0).toFixed(2)), [workspace]);
  const trialDifference = Math.abs(trialDebit - trialCredit);
  const draftsInPeriod = (workspace?.journals || []).filter((journal) => journal.status === "draft" && String(journal.date).slice(0, 10) >= yearDate(year) && String(journal.date).slice(0, 10) <= yearDate(year, true)).length;
  const checkedCount = checklistItems.filter((item) => draftChecklist[item.key]).length;
  const allChecklistDone = checkedCount === checklistItems.length;
  const isReviewed = review?.status === "reviewed";
  const coverageLimited = Boolean(accountingStartDate && String(accountingStartDate).slice(0, 10) > yearDate(year));
  const canComplete = allChecklistDone && trialDifference <= 0.01 && draftsInPeriod === 0;
  const productionKg = finishedBalances.filter((item) => item.store === "production").reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const salesKg = finishedBalances.filter((item) => item.store === "sales").reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const productionValue = finishedBalances.filter((item) => item.store === "production").reduce((sum, item) => sum + Number(item.valuation?.inventoryValue || 0), 0);
  const salesValue = finishedBalances.filter((item) => item.store === "sales").reduce((sum, item) => sum + Number(item.valuation?.inventoryValue || 0), 0);
  const uncostedFinishedGoods = finishedBalances.filter((item) => Number(item.quantity || 0) > 0 && item.valuation?.status === "missing_cost").length;
  const summary = workspace?.summary;

  const saveChecklist = async (showToast = true) => {
    setSaving(true);
    try {
      const response = await api.put<{ data: Review }>(`/accounting/period-review/${year}`, { checklist: draftChecklist, notes });
      setReview(response.data.data);
      if (showToast) toast("Year-end checklist saved.", "success");
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save the year-end checklist.");
      return false;
    } finally { setSaving(false); }
  };
  const completeReview = async () => {
    if (!canComplete) return;
    const accepted = await confirm({ title: `Complete ${year} year-end review`, description: "Save the checklist and a dated snapshot of the accounting balances and current stock position? This records review sign-off; it does not lock the period against later backdated entries.", confirmLabel: "Complete review", tone: "warning" });
    if (!accepted) return;
    setSaving(true);
    setError("");
    try {
      await api.put(`/accounting/period-review/${year}`, { checklist: draftChecklist, notes });
      const response = await api.post<{ data: Review }>(`/accounting/period-review/${year}/complete`);
      setReview(response.data.data);
      toast(`${year} year-end review completed.`, "success");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to complete the year-end review.");
    } finally { setSaving(false); }
  };
  const reopen = async () => {
    if (!reopenReason.trim()) return setError("Enter a reason before reopening the review.");
    const accepted = await confirm({ title: `Reopen ${year} year-end review`, description: `Record this reason in the review history: ${reopenReason.trim()}`, confirmLabel: "Reopen review", tone: "warning" });
    if (!accepted) return;
    setSaving(true);
    setError("");
    try {
      const response = await api.post<{ data: Review }>(`/accounting/period-review/${year}/reopen`, { reason: reopenReason.trim() });
      setReview(response.data.data);
      setDraftChecklist({ ...emptyChecklist(), ...(response.data.data.checklist || {}) });
      setReopenReason("");
      toast("Year-end review reopened and recorded.", "success");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to reopen this review.");
    } finally { setSaving(false); }
  };
  const printReview = () => printCanaDocument({
    title: `${year} Year-end Review`, reference: `YEAR-END-${year}`, status: isReviewed ? "Review complete" : "In progress", company: "CANAN Business Group Ltd",
    details: [
      { label: "Review period", value: `${yearDate(year)} to ${yearDate(year, true)}` },
      ...(accountingStartDate ? [{ label: "Accounting data from", value: String(accountingStartDate).slice(0, 10) }] : []),
      { label: "Checklist", value: `${checkedCount} of ${checklistItems.length} complete` },
      { label: "Trial balance", value: trialDifference <= 0.01 ? "Balanced" : `Difference ${money(trialDifference)}` },
      { label: "Draft journals", value: String(draftsInPeriod) },
      { label: "Review status", value: isReviewed ? `Completed ${review?.reviewedAt ? new Date(review.reviewedAt).toLocaleDateString("en-RW") : ""}` : "In progress" },
    ],
    tables: [
      { title: "Financial summary", table: { headers: ["Measure", "Amount (RWF)"], rows: [["Turnover", money(summary?.revenue || 0)], ["Costs", money(summary?.expenses || 0)], ["Net result", money(summary?.netProfit || 0)], ["Assets", money(summary?.assets || 0)], ["Liabilities", money(summary?.liabilities || 0)], ["Equity", money(summary?.equity || 0)]] } },
      { title: "Review checklist", table: { headers: ["Review item", "Status"], rows: checklistItems.map((item) => [item.label, draftChecklist[item.key] ? "Reviewed" : "Outstanding"]) } },
      { title: "Stock snapshot at review time", table: { headers: ["Measure", "Value"], rows: [["Raw material quantity", `${Number(stock.totalQuantity || 0).toLocaleString("en-RW")} stock units`], ["Raw material inventory value", money(stock.totalInventoryValue || 0)], ["Production Store quantity / estimated value", `${productionKg.toLocaleString("en-RW")} stock units · ${money(productionValue)}`], ["Sales Store quantity / estimated value", `${salesKg.toLocaleString("en-RW")} stock units · ${money(salesValue)}`], ["Finished goods without a batch cost", String(uncostedFinishedGoods)]] } },
    ],
    notes: `${notes || "No review notes."} This report is a review snapshot. Finished-goods values use the latest completed batch cost available per product; raw-material and finished-goods quantities reflect current balances at review time, not historical balances for a past year. Completing this review does not lock the accounting period.`,
  });

  return <section className="space-y-4">
    <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
      <div><p className="text-[10px] font-extrabold uppercase tracking-[.16em] text-red-700">Period control</p><h2 className="mt-1 text-lg font-black text-slate-950">Year-end review</h2><p className="mt-1 text-xs text-slate-500">Review close balances, inventory checks and supporting records.</p></div>
      <div className="flex flex-wrap items-center gap-2"><label className="text-xs font-bold text-slate-600">Year <select value={year} onChange={(event) => setYear(Number(event.target.value))} className="ml-1 h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm font-bold text-slate-900">{Array.from({ length: Math.max(8, thisYear - 2018 + 1) }, (_, index) => thisYear - index).map((item) => <option key={item} value={item}>{item}</option>)}</select></label><button type="button" onClick={printReview} disabled={loading || !workspace} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-bold text-slate-700 disabled:opacity-40"><Printer size={14}/>Print review</button><button type="button" onClick={() => void load()} disabled={loading} aria-label="Refresh year-end review" className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 text-slate-600"><RefreshCw size={15} className={loading ? "animate-spin" : ""}/></button></div>
    </div>
    {error && <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}
    {coverageLimited && <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">Accounting started on {new Date(accountingStartDate!).toLocaleDateString("en-RW")}. This year’s accounting report covers records from that date, not the full year.</p>}
    <div className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 ${isReviewed ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"}`}><div className="flex items-center gap-2"><ShieldCheck size={17} className={isReviewed ? "text-emerald-700" : "text-amber-700"}/><div><p className={`text-xs font-extrabold ${isReviewed ? "text-emerald-900" : "text-amber-900"}`}>{isReviewed ? "Review complete" : "Review in progress"}</p><p className="mt-0.5 text-[10px] text-slate-600">{isReviewed ? `Saved ${review?.reviewedAt ? new Date(review.reviewedAt).toLocaleString("en-RW") : ""}${review?.reviewedBy?.fullName ? ` · ${review.reviewedBy.fullName}` : ""}` : `${checkedCount}/${checklistItems.length} checklist items confirmed`}</p></div></div>{isReviewed && canReopen && <div className="flex gap-2"><input value={reopenReason} onChange={(event) => setReopenReason(event.target.value)} placeholder="Reason to reopen" className="h-8 w-40 rounded-lg border border-slate-300 bg-white px-2 text-xs"/><button type="button" disabled={saving || !reopenReason.trim()} onClick={() => void reopen()} className="h-8 rounded-lg border border-emerald-300 bg-white px-2.5 text-xs font-bold text-emerald-800 disabled:opacity-40">Reopen</button></div>}</div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Metric label="Turnover" value={money(summary?.revenue || 0)} loading={loading}/><Metric label="Net result" value={money(summary?.netProfit || 0)} loading={loading}/><Metric label="Assets" value={money(summary?.assets || 0)} loading={loading}/><Metric label="Liabilities" value={money(summary?.liabilities || 0)} loading={loading}/>
    </div>
    <div className="grid gap-3 lg:grid-cols-[1.15fr_.85fr]">
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><div className="flex items-center justify-between border-b border-slate-100 px-4 py-3"><div><h3 className="text-sm font-extrabold text-slate-950">Close checklist</h3><p className="mt-0.5 text-[10px] text-slate-500">Confirm each item after checking its supporting records.</p></div><span className="text-xs font-extrabold text-slate-700">{checkedCount}/{checklistItems.length}</span></div><div className="divide-y divide-slate-100">{checklistItems.map((item) => <label key={item.key} className={`flex gap-3 px-4 py-3 ${isReviewed ? "cursor-default" : "cursor-pointer hover:bg-slate-50"}`}><input type="checkbox" checked={draftChecklist[item.key]} disabled={isReviewed || loading} onChange={(event) => setDraftChecklist((current) => ({ ...current, [item.key]: event.target.checked }))} className="mt-0.5 h-4 w-4 accent-red-700"/><span className="min-w-0"><b className="block text-xs text-slate-900">{item.label}</b><span className="mt-0.5 block text-[10px] leading-4 text-slate-500">{item.detail}</span></span>{draftChecklist[item.key] ? <CheckCircle2 size={15} className="ml-auto mt-0.5 shrink-0 text-emerald-600"/> : <Circle size={15} className="ml-auto mt-0.5 shrink-0 text-slate-300"/>}</label>)}</div><div className="border-t border-slate-100 p-3"><label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Review notes<textarea disabled={isReviewed} value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} placeholder="Record exceptions or follow-up items" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal normal-case text-slate-800 disabled:bg-slate-50"/></label><div className="mt-3 flex flex-wrap justify-end gap-2"><button type="button" disabled={saving || loading || isReviewed} onClick={() => void saveChecklist()} className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 disabled:opacity-40">{saving ? "Saving…" : "Save checklist"}</button><button type="button" disabled={saving || loading || isReviewed || !canComplete} onClick={() => void completeReview()} className="h-9 rounded-lg bg-slate-950 px-3 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">Complete year-end review</button></div></div></section>
      <div className="space-y-3"><section className="rounded-2xl border border-slate-200 bg-white p-4"><h3 className="text-sm font-extrabold text-slate-950">Automatic checks</h3><CheckLine label="Trial balance" detail={trialDifference <= 0.01 ? "Debits equal credits" : `Difference: ${money(trialDifference)}`} good={trialDifference <= 0.01} loading={loading}/><CheckLine label="Draft journals" detail={draftsInPeriod ? `${draftsInPeriod} need posting or voiding` : "None in selected year"} good={draftsInPeriod === 0} loading={loading}/><CheckLine label="Financial position" detail={Math.abs((summary?.assets || 0) - (summary?.liabilities || 0) - (summary?.equity || 0)) <= 0.01 ? "Assets balance with liabilities and equity" : "Statement difference needs review"} good={Math.abs((summary?.assets || 0) - (summary?.liabilities || 0) - (summary?.equity || 0)) <= 0.01} loading={loading}/></section>
        <section className="rounded-2xl border border-slate-200 bg-white p-4"><h3 className="text-sm font-extrabold text-slate-950">Stock snapshot</h3><p className="mt-1 text-[10px] leading-4 text-slate-500">Current quantities; finished-goods values use the latest completed batch cost. For a past year, these are not historical year-end balances.</p><div className="mt-3 grid grid-cols-2 gap-2"><Metric label="Raw material value" value={money(stock.totalInventoryValue || 0)} loading={loading}/><Metric label="Raw material quantity" value={`${Number(stock.totalQuantity || 0).toLocaleString("en-RW")} stock units`} loading={loading}/><Metric label="Production Store value" value={money(productionValue)} loading={loading}/><Metric label="Sales Store value" value={money(salesValue)} loading={loading}/></div>{uncostedFinishedGoods > 0 && <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-2 text-[10px] font-semibold text-amber-900">{uncostedFinishedGoods} stocked product balance(s) have no completed-batch cost.</p>}</section>
        <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[10px] leading-4 text-slate-600">Completing this review saves an accounting snapshot and sign-off history. It does not lock the period; later backdated posting controls still need to be applied across operational modules.</p>
      </div>
    </div>
    {review?.history?.length ? <section className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"><h3 className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">Review history</h3><div className="mt-2 space-y-1.5">{[...review.history].reverse().slice(0, 5).map((entry, index) => <p key={`${entry.event}-${entry.at}-${index}`} className="text-[10px] text-slate-600"><b className="text-slate-800">{entry.event === "review_completed" ? "Review completed" : "Review reopened"}</b> · {new Date(entry.at).toLocaleString("en-RW")}{entry.by?.fullName ? ` · ${entry.by.fullName}` : ""}{entry.reason ? ` · ${entry.reason}` : ""}</p>)}</div></section> : null}
  </section>;
}

function Metric({ label, value, loading }: { label: string; value: string; loading: boolean }) {
  return <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"><p className="text-[9px] font-extrabold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-1 truncate text-sm font-black tabular-nums text-slate-950">{loading ? "—" : value}</p></div>;
}
function CheckLine({ label, detail, good, loading }: { label: string; detail: string; good: boolean; loading: boolean }) {
  return <div className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3"><span className={`grid h-6 w-6 place-items-center rounded-full ${good ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{good ? <CheckCircle2 size={14}/> : <Circle size={13}/>}</span><div><p className="text-xs font-bold text-slate-800">{label}</p><p className="text-[10px] text-slate-500">{loading ? "Checking…" : detail}</p></div></div>;
}
