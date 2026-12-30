import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Banknote,
  Check,
  CheckCircle2,
  Circle,
  Clock3,
  FileCheck2,
  PackageCheck,
  Printer,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Link } from "react-router-dom";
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

type ReviewSnapshot = {
  revenue?: number;
  expenses?: number;
  netProfit?: number;
  assets?: number;
  liabilities?: number;
  equity?: number;
  trialDebit?: number;
  trialCredit?: number;
  rawMaterialQuantityByUnit?: Record<string, number>;
  rawMaterialInventoryValue?: number;
  productionStoreQuantity?: number;
  productionStoreValue?: number;
  salesStoreQuantity?: number;
  salesStoreValue?: number;
  finishedGoodsInventoryValue?: number;
  finishedGoodsMissingCostCount?: number;
  finishedGoodsMissingCostItems?: MissingCostItem[];
  ledgerEntryCount?: number;
  draftJournalCount?: number;
  capturedAt?: string;
};

type MissingCostItem = {
  product: string;
  productName: string;
  productCode?: string;
  store: string;
  quantity: number;
  unit: string;
};

type Review = {
  year: number;
  status: "in_progress" | "reviewed";
  checklist: Checklist;
  notes?: string;
  reviewedAt?: string;
  reviewedBy?: { fullName?: string };
  history?: Array<{
    event: "review_completed" | "review_reopened";
    at: string;
    reason?: string;
    by?: { fullName?: string };
  }>;
  snapshot?: ReviewSnapshot | null;
};

type CloseWorkspace = {
  summary: {
    revenue: number;
    expenses: number;
    netProfit: number;
    assets: number;
    liabilities: number;
    equity: number;
  };
  trialBalance: Array<{ debitBalance: number; creditBalance: number }>;
  journals: Array<{ date: string; status: string }>;
};

type InventorySummary = { totalItems?: number; totalInventoryValue?: number };
type FinishedBalance = {
  store: string;
  quantity: number;
  product?: { _id?: string; name?: string; code?: string; baseUnit?: string; unit?: string } | null;
  valuation?: { inventoryValue?: number; status?: string };
};

const checklistGroups: Array<{
  title: string;
  items: Array<{ key: keyof Checklist; label: string; detail: string }>;
}> = [
  {
    title: "Cash and account balances",
    items: [
      {
        key: "treasuryReconciled",
        label: "Treasury reconciled",
        detail: "Match bank, cash and mobile money balances to statements and cash counts.",
      },
      {
        key: "customerBalancesReviewed",
        label: "Customer balances reviewed",
        detail: "Confirm open invoices, receipts, unapplied amounts and opening balances.",
      },
      {
        key: "supplierBalancesReviewed",
        label: "Supplier balances reviewed",
        detail: "Match supplier statements, received orders, payments and pending cheques.",
      },
    ],
  },
  {
    title: "Inventory and assets",
    items: [
      {
        key: "rawMaterialsCounted",
        label: "Raw materials counted",
        detail: "Count each material in its own unit and reconcile approved variances.",
      },
      {
        key: "finishedGoodsCounted",
        label: "Finished goods counted",
        detail: "Count product packs and other stock units in both finished-goods stores.",
      },
      {
        key: "assetsAndLoansReviewed",
        label: "Equipment and loans reviewed",
        detail: "Confirm equipment held, asset values, loan balances and repayments.",
      },
    ],
  },
  {
    title: "Tax and year-end cut-off",
    items: [
      {
        key: "taxReviewed",
        label: "VAT and tax reviewed",
        detail: "Check input and output VAT, obligations, invoices and supporting records.",
      },
      {
        key: "cutoffReviewed",
        label: "Year-end cut-off reviewed",
        detail: "Check deliveries, completed batches, sales, expenses and payments are in the right year.",
      },
    ],
  },
];

const checklistItems = checklistGroups.flatMap((group) => group.items);
const emptyChecklist = (): Checklist =>
  Object.fromEntries(checklistItems.map((item) => [item.key, false])) as Checklist;
const money = (value: number) =>
  `${Number(value || 0).toLocaleString("en-RW", { maximumFractionDigits: 0 })} RWF`;
const yearDate = (year: number, last = false) => `${year}-${last ? "12-31" : "01-01"}`;
const formatDate = (value?: string, includeTime = false) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-RW", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...(includeTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
};

export default function YearEndReviewPanel({
  canReopen,
  accountingStartDate,
}: {
  canReopen: boolean;
  accountingStartDate?: string;
}) {
  const { toast } = useToast();
  const { confirm } = useConfirmation();
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [review, setReview] = useState<Review | null>(null);
  const [draftChecklist, setDraftChecklist] = useState<Checklist>(emptyChecklist());
  const [notes, setNotes] = useState("");
  const [workspace, setWorkspace] = useState<CloseWorkspace | null>(null);
  const [stock, setStock] = useState<InventorySummary>({});
  const [finishedBalances, setFinishedBalances] = useState<FinishedBalance[]>([]);
  const [reopenReason, setReopenReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [snapshotWarning, setSnapshotWarning] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    setSnapshotWarning("");
    try {
      const [reviewResponse, workspaceResponse] = await Promise.all([
        api.get<{ data: Review }>(`/accounting/period-review/${year}`),
        api.get<{ data: CloseWorkspace }>(
          `/accounting/workspace?from=${yearDate(year)}&to=${yearDate(year, true)}`,
        ),
      ]);
      const saved = reviewResponse.data.data;
      setReview(saved);
      setDraftChecklist({ ...emptyChecklist(), ...(saved.checklist || {}) });
      setNotes(saved.notes || "");
      setWorkspace(workspaceResponse.data.data);

      const snapshotResponses = await Promise.allSettled([
        api.get<{ data: InventorySummary }>("/inventory/summary"),
        api.get<{ data: FinishedBalance[] }>("/finished-goods/balances"),
      ]);
      if (snapshotResponses[0].status === "fulfilled") {
        setStock(snapshotResponses[0].value.data.data || {});
      } else {
        setSnapshotWarning("Raw-material stock details are temporarily unavailable.");
        setStock({});
      }
      if (snapshotResponses[1].status === "fulfilled") {
        setFinishedBalances(snapshotResponses[1].value.data.data || []);
      } else {
        setSnapshotWarning((current) =>
          `${current}${current ? " " : ""}Finished-goods stock details are temporarily unavailable.`,
        );
        setFinishedBalances([]);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the year-end review.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setReview(null);
    setWorkspace(null);
    setDraftChecklist(emptyChecklist());
    setNotes("");
    void load();
  }, [year]);

  const trialDebit = useMemo(
    () =>
      Number(
        (workspace?.trialBalance || [])
          .reduce((sum, row) => sum + Number(row.debitBalance || 0), 0)
          .toFixed(2),
      ),
    [workspace],
  );
  const trialCredit = useMemo(
    () =>
      Number(
        (workspace?.trialBalance || [])
          .reduce((sum, row) => sum + Number(row.creditBalance || 0), 0)
          .toFixed(2),
      ),
    [workspace],
  );
  const trialDifference = Math.abs(trialDebit - trialCredit);
  const draftsInPeriod = (workspace?.journals || []).filter((journal) => {
    const date = String(journal.date).slice(0, 10);
    return journal.status === "draft" && date >= yearDate(year) && date <= yearDate(year, true);
  }).length;
  const checkedCount = checklistItems.filter((item) => draftChecklist[item.key]).length;
  const allChecklistDone = checkedCount === checklistItems.length;
  const isReviewed = review?.status === "reviewed";
  const coverageLimited = Boolean(
    accountingStartDate && String(accountingStartDate).slice(0, 10) > yearDate(year),
  );
  const summary = workspace?.summary;
  const financialPositionDifference = Math.abs(
    Number(summary?.assets || 0) - Number(summary?.liabilities || 0) - Number(summary?.equity || 0),
  );
  const checks = [
    { label: "Trial balance", detail: trialDifference <= 0.01 ? "Debits equal credits" : `Difference: ${money(trialDifference)}`, passed: trialDifference <= 0.01 },
    { label: "Draft journals", detail: draftsInPeriod ? `${draftsInPeriod} need posting or voiding` : "None in selected year", passed: draftsInPeriod === 0 },
    { label: "Financial position", detail: financialPositionDifference <= 0.01 ? "Assets balance with liabilities and equity" : `Difference: ${money(financialPositionDifference)}`, passed: financialPositionDifference <= 0.01 },
  ];
  const passedCheckCount = checks.filter((check) => check.passed).length;
  const canComplete = allChecklistDone && passedCheckCount === checks.length && !loading;

  const rawMaterialValue = isReviewed
    ? Number(review?.snapshot?.rawMaterialInventoryValue || 0)
    : Number(stock.totalInventoryValue || 0);
  const productionValue = isReviewed
    ? Number(review?.snapshot?.productionStoreValue || 0)
    : finishedBalances
        .filter((item) => item.store === "production")
        .reduce((sum, item) => sum + Number(item.valuation?.inventoryValue || 0), 0);
  const salesValue = isReviewed
    ? Number(review?.snapshot?.salesStoreValue || 0)
    : finishedBalances
        .filter((item) => item.store === "sales")
        .reduce((sum, item) => sum + Number(item.valuation?.inventoryValue || 0), 0);
  const liveMissingCostItems: MissingCostItem[] = finishedBalances
    .filter((item) => Number(item.quantity || 0) > 0 && item.valuation?.status === "missing_cost")
    .map((item) => ({
      product: String(item.product?._id || ""),
      productName: item.product?.name || "Unknown product",
      productCode: item.product?.code || "",
      store: item.store,
      quantity: Number(item.quantity || 0),
      unit: item.product?.baseUnit || item.product?.unit || "unit",
    }));
  const liveMissingProductIds = new Set(
    liveMissingCostItems.map((item) => item.product || item.productName),
  );
  const finishedLinesWithoutCost = isReviewed
    ? Number(review?.snapshot?.finishedGoodsMissingCostCount || 0)
    : liveMissingProductIds.size;
  const savedMissingCostItems = review?.snapshot?.finishedGoodsMissingCostItems || [];
  const missingCostItems = isReviewed && savedMissingCostItems.length
    ? savedMissingCostItems
    : liveMissingCostItems;
  const savedQuantityByUnit = review?.snapshot?.rawMaterialQuantityByUnit || {};
  const savedQuantityEntries = Object.entries(savedQuantityByUnit).filter(([, quantity]) => Number(quantity) > 0);
  const displaySummary = isReviewed && review?.snapshot
    ? { ...summary, ...review.snapshot }
    : summary;

  const saveChecklist = async (showToast = true) => {
    setSaving(true);
    setError("");
    try {
      const response = await api.put<{ data: Review }>(`/accounting/period-review/${year}`, {
        checklist: draftChecklist,
        notes,
      });
      setReview(response.data.data);
      if (showToast) toast("Year-end checklist saved.", "success");
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save the year-end checklist.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const completeReview = async () => {
    if (!canComplete) return;
    const accepted = await confirm({
      title: `Complete ${year} year-end review`,
      description:
        "Save the completed checklist, accounting balances and current stock position as a dated review snapshot. This records sign-off; it does not lock the year against later backdated entries.",
      confirmLabel: "Complete review",
      tone: "warning",
    });
    if (!accepted) return;
    setSaving(true);
    setError("");
    try {
      await api.put(`/accounting/period-review/${year}`, { checklist: draftChecklist, notes });
      const response = await api.post<{ data: Review }>(
        `/accounting/period-review/${year}/complete`,
      );
      setReview(response.data.data);
      toast(`${year} year-end review completed.`, "success");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to complete the year-end review.");
    } finally {
      setSaving(false);
    }
  };

  const reopen = async () => {
    if (!reopenReason.trim()) {
      setError("Enter a reason before reopening the review.");
      return;
    }
    const accepted = await confirm({
      title: `Reopen ${year} year-end review`,
      description: `Record this reason in the review history: ${reopenReason.trim()}`,
      confirmLabel: "Reopen review",
      tone: "warning",
    });
    if (!accepted) return;
    setSaving(true);
    setError("");
    try {
      const response = await api.post<{ data: Review }>(
        `/accounting/period-review/${year}/reopen`,
        { reason: reopenReason.trim() },
      );
      setReview(response.data.data);
      setDraftChecklist({ ...emptyChecklist(), ...(response.data.data.checklist || {}) });
      setNotes(response.data.data.notes || notes);
      setReopenReason("");
      toast("Year-end review reopened and recorded.", "success");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to reopen this review.");
    } finally {
      setSaving(false);
    }
  };

  const printReview = () => {
    const printSummary = displaySummary;
    const printMissingCostItems = isReviewed ? savedMissingCostItems : liveMissingCostItems;
    const stockRows: string[][] = [
      ...(isReviewed && savedQuantityEntries.length
        ? savedQuantityEntries.map(([unit, quantity]) => [
            `Raw materials (${unit})`,
            Number(quantity).toLocaleString("en-RW", { maximumFractionDigits: 3 }),
          ])
        : [["Active raw-material records", String(stock.totalItems || 0)]]),
      ["Raw-material inventory value", money(rawMaterialValue)],
      ["Production Store value", money(productionValue)],
      ["Sales Store value", money(salesValue)],
      ["Finished-goods lines without a batch cost", String(finishedLinesWithoutCost)],
      ...(isReviewed && finishedLinesWithoutCost > 0 && savedMissingCostItems.length === 0
        ? [["Product details", "Not captured in this saved snapshot"]]
        : []),
      ...printMissingCostItems.map((item) => [
        `${item.productName}${item.productCode ? ` · ${item.productCode}` : ""} — ${item.store} store`,
        `${Number(item.quantity).toLocaleString("en-RW", { maximumFractionDigits: 3 })} ${item.unit}`,
      ]),
    ];
    printCanaDocument({
      title: `${year} Year-end Review`,
      reference: `YEAR-END-${year}`,
      status: isReviewed ? "Review complete" : "In progress",
      company: "CANAN Business Group Ltd",
      details: [
        { label: "Review period", value: `${yearDate(year)} to ${yearDate(year, true)}` },
        ...(accountingStartDate
          ? [{ label: "Accounting data from", value: String(accountingStartDate).slice(0, 10) }]
          : []),
        { label: "Checklist", value: `${checkedCount} of ${checklistItems.length} complete` },
        { label: "Trial balance", value: trialDifference <= 0.01 ? "Balanced" : `Difference ${money(trialDifference)}` },
        { label: "Draft journals", value: String(draftsInPeriod) },
        {
          label: "Review status",
          value: isReviewed
            ? `Completed ${formatDate(review?.reviewedAt)}${review?.reviewedBy?.fullName ? ` by ${review.reviewedBy.fullName}` : ""}`
            : "In progress",
        },
      ],
      tables: [
        {
          title: "Financial summary",
          table: {
            headers: ["Measure", "Amount (RWF)"],
            rows: [
              ["Turnover", money(printSummary?.revenue || 0)],
              ["Operating costs", money(printSummary?.expenses || 0)],
              ["Net result", money(printSummary?.netProfit || 0)],
              ["Assets", money(printSummary?.assets || 0)],
              ["Liabilities", money(printSummary?.liabilities || 0)],
              ["Equity", money(printSummary?.equity || 0)],
            ],
          },
        },
        {
          title: "Review checklist",
          table: {
            headers: ["Review area", "Status"],
            rows: checklistItems.map((item) => [item.label, draftChecklist[item.key] ? "Reviewed" : "Outstanding"]),
          },
        },
        {
          title: isReviewed ? "Saved stock snapshot" : "Current stock overview",
          table: { headers: ["Measure", "Value"], rows: stockRows },
        },
      ],
      notes: `${notes || "No review notes."} ${isReviewed ? `Snapshot captured ${formatDate(review?.snapshot?.capturedAt || review?.reviewedAt)}.` : "Stock figures are current balances at print time."} Finished-goods values use the latest completed batch cost available per product. Current inventory figures are not historical balances for a past year. Completing this review records sign-off but does not lock the accounting period.`,
    });
  };

  return (
    <section className="space-y-4">
      <header className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <span className="absolute inset-y-0 left-0 w-1 bg-red-700" />
        <div className="flex flex-col gap-4 pl-1 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[10px] font-extrabold uppercase tracking-[.18em] text-red-700">
              Financial close
            </p>
            <h2 className="mt-1 text-xl font-black tracking-tight text-slate-950 sm:text-2xl">
              Year-end review
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Review annual results, reconcile balances and keep a dated sign-off record.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600">
              Review year
              <select
                value={year}
                onChange={(event) => setYear(Number(event.target.value))}
                className="bg-transparent text-sm font-extrabold text-slate-950 outline-none"
              >
                {Array.from({ length: Math.max(8, currentYear - 2018 + 1) }, (_, index) => currentYear - index).map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={printReview}
              disabled={loading || !workspace}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:border-slate-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Printer size={15} /> Print review
            </button>
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              aria-label="Refresh year-end review"
              className="grid h-10 w-10 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-slate-400 disabled:opacity-50"
            >
              <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </div>
      </header>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-semibold text-red-800">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {coverageLimited && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <p>
            Accounting began on <b>{formatDate(accountingStartDate)}</b>. The selected year only includes records from that date onward.
          </p>
        </div>
      )}

      <section className={`flex flex-col gap-3 rounded-2xl border px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${isReviewed ? "border-emerald-200 bg-emerald-50/70" : "border-slate-200 bg-white"}`}>
        <div className="flex min-w-0 items-start gap-3">
          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${isReviewed ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
            {isReviewed ? <ShieldCheck size={19} /> : <Clock3 size={18} />}
          </span>
          <div className="min-w-0">
            <p className={`text-sm font-extrabold ${isReviewed ? "text-emerald-950" : "text-slate-950"}`}>
              {isReviewed ? "Year-end review signed off" : "Review in progress"}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-600">
              {isReviewed
                ? `Snapshot saved ${formatDate(review?.reviewedAt, true)}${review?.reviewedBy?.fullName ? ` · ${review.reviewedBy.fullName}` : ""}`
                : `${checkedCount} of ${checklistItems.length} review items confirmed`}
            </p>
          </div>
        </div>
        {isReviewed && canReopen ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              value={reopenReason}
              onChange={(event) => setReopenReason(event.target.value)}
              placeholder="Reason for reopening"
              aria-label="Reason for reopening review"
              className="h-9 min-w-0 rounded-lg border border-emerald-200 bg-white px-3 text-xs sm:w-56"
            />
            <button
              type="button"
              disabled={saving || !reopenReason.trim()}
              onClick={() => void reopen()}
              className="h-9 rounded-lg border border-emerald-300 bg-white px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Reopen review
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-[11px] font-bold text-slate-500">
            <span className="tabular-nums">{checkedCount}/{checklistItems.length}</span>
            <span className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-200">
              <span className="block h-full rounded-full bg-red-700 transition-all" style={{ width: `${(checkedCount / checklistItems.length) * 100}%` }} />
            </span>
          </div>
        )}
      </section>

      <section aria-label={`${year} financial summary`} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Turnover" value={money(displaySummary?.revenue || 0)} loading={loading} icon={<Banknote size={16} />} />
        <SummaryCard label="Operating costs" value={money(displaySummary?.expenses || 0)} loading={loading} />
        <SummaryCard label="Net result" value={money(displaySummary?.netProfit || 0)} loading={loading} strong />
        <SummaryCard label="Assets" value={money(displaySummary?.assets || 0)} loading={loading} />
      </section>
      {isReviewed && review?.snapshot?.capturedAt && (
        <p className="-mt-2 text-[10px] font-medium text-slate-500">
          Financial figures above are from the signed snapshot captured {formatDate(review.snapshot.capturedAt, true)}.
        </p>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.18fr)_minmax(330px,.82fr)]">
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="border-b border-slate-100 px-4 py-3.5 sm:px-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-[.14em] text-slate-500">Manual review</p>
                <h3 className="mt-0.5 text-base font-extrabold text-slate-950">Year-end checklist</h3>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold ${allChecklistDone ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>
                {checkedCount} / {checklistItems.length} complete
              </span>
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-red-700 transition-all" style={{ width: `${(checkedCount / checklistItems.length) * 100}%` }} />
            </div>
          </div>

          <div className="px-4 py-1 sm:px-5">
            {checklistGroups.map((group) => (
              <div key={group.title} className="py-2">
                <p className="mb-1.5 text-[10px] font-extrabold uppercase tracking-[.12em] text-slate-400">{group.title}</p>
                <div className="divide-y divide-slate-100">
                  {group.items.map((item) => (
                    <label
                      key={item.key}
                      className={`flex gap-3 rounded-lg px-2 py-2.5 ${isReviewed ? "cursor-default" : "cursor-pointer hover:bg-slate-50"}`}
                    >
                      <input
                        type="checkbox"
                        checked={draftChecklist[item.key]}
                        disabled={isReviewed || loading || saving}
                        onChange={(event) => setDraftChecklist((current) => ({ ...current, [item.key]: event.target.checked }))}
                        className="peer sr-only"
                      />
                      <span className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded border ${draftChecklist[item.key] ? "border-red-700 bg-red-700 text-white" : "border-slate-300 bg-white text-transparent"}`}>
                        <Check size={11} strokeWidth={3} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-bold text-slate-900">{item.label}</span>
                        <span className="mt-0.5 block text-[10px] leading-4 text-slate-500">{item.detail}</span>
                      </span>
                      {draftChecklist[item.key] ? <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-600" /> : <Circle size={15} className="mt-0.5 shrink-0 text-slate-300" />}
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-slate-100 bg-slate-50/60 p-4 sm:px-5">
            <label className="block text-[10px] font-extrabold uppercase tracking-[.12em] text-slate-500">
              Reviewer notes
              <textarea
                disabled={isReviewed}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                rows={3}
                placeholder="Record exceptions, decisions or follow-up actions."
                className="mt-1.5 block w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium normal-case tracking-normal text-slate-800 outline-none focus:border-slate-400 disabled:bg-slate-100"
              />
            </label>
            <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[10px] leading-4 text-slate-500">
                Completing saves a snapshot and sign-off history. It does not lock later backdated entries.
              </p>
              {!isReviewed && (
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    disabled={saving || loading}
                    onClick={() => void saveChecklist()}
                    className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:border-slate-500 disabled:opacity-40"
                  >
                    {saving ? "Saving…" : "Save progress"}
                  </button>
                  <button
                    type="button"
                    disabled={saving || loading || !canComplete}
                    onClick={() => void completeReview()}
                    className="h-9 rounded-lg bg-slate-950 px-3.5 text-xs font-bold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {saving ? "Saving…" : "Complete review"}
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        <aside className="space-y-4">
          <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-[.14em] text-slate-500">System validation</p>
                <h3 className="mt-0.5 text-base font-extrabold text-slate-950">Accounting checks</h3>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold ${passedCheckCount === checks.length ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}>
                {loading ? "Checking" : `${passedCheckCount} / ${checks.length} passed`}
              </span>
            </div>
            <div className="mt-2 divide-y divide-slate-100">
              {checks.map((check) => (
                <CheckRow key={check.label} label={check.label} detail={check.detail} passed={check.passed} loading={loading} />
              ))}
            </div>
            {!isReviewed && !canComplete && !loading && (
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5">
                <p className="text-[11px] font-extrabold text-amber-950">Complete the remaining close requirements</p>
                <p className="mt-1 text-[10px] leading-4 text-amber-900">
                  {allChecklistDone
                    ? "Resolve the accounting checks above before signing off."
                    : `${checklistItems.length - checkedCount} manual review item${checklistItems.length - checkedCount === 1 ? "" : "s"} remain${checklistItems.length - checkedCount === 1 ? "s" : ""}.`}
                </p>
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-700">
                <PackageCheck size={18} />
              </span>
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-[.14em] text-slate-500">Inventory position</p>
                <h3 className="mt-0.5 text-base font-extrabold text-slate-950">Stock value snapshot</h3>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <StockMetric label="Raw materials" value={money(rawMaterialValue)} />
              <StockMetric label="Production Store" value={money(productionValue)} />
              <StockMetric label="Sales Store" value={money(salesValue)} />
              <StockMetric
                label="Products missing cost"
                value={String(finishedLinesWithoutCost)}
                warning={finishedLinesWithoutCost > 0}
              />
            </div>
            {finishedLinesWithoutCost > 0 && (
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[10px] font-extrabold uppercase tracking-wide text-amber-950">
                    {isReviewed && savedMissingCostItems.length
                      ? "Products in saved snapshot"
                      : isReviewed
                        ? "Current stock needing a cost"
                        : "Stocked products needing a cost"}
                  </p>
                  <Link to="/management/inventory/finished-goods" className="text-[10px] font-extrabold text-amber-950 underline underline-offset-2">
                    Open finished goods
                  </Link>
                </div>
                {missingCostItems.length > 0 ? (
                  <div className="mt-2 max-h-36 divide-y divide-amber-200/70 overflow-y-auto">
                    {missingCostItems.map((item, index) => (
                      <div key={`${item.product || item.productName}-${item.store}-${index}`} className="flex items-start justify-between gap-3 py-2 text-[10px]">
                        <div className="min-w-0">
                          <p className="truncate font-bold text-amber-950">
                            {item.productName}{item.productCode ? ` · ${item.productCode}` : ""}
                          </p>
                          <p className="mt-0.5 text-amber-900">
                            {item.store === "production" ? "Production Store" : item.store === "sales" ? "Sales Store" : item.store}
                          </p>
                        </div>
                        <span className="shrink-0 font-extrabold tabular-nums text-amber-950">
                          {Number(item.quantity).toLocaleString("en-RW", { maximumFractionDigits: 3 })} {item.unit}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-1 text-[10px] leading-4 text-amber-900">
                    This saved review recorded the count but did not save product names. The link opens today’s finished-goods valuation list.
                  </p>
                )}
                {isReviewed && savedMissingCostItems.length === 0 && missingCostItems.length > 0 && (
                  <p className="mt-1 text-[9px] text-amber-800">These are current stock details, not names stored in the completed snapshot.</p>
                )}
              </div>
            )}
            {isReviewed && savedQuantityEntries.length > 0 && (
              <div className="mt-3 border-t border-slate-100 pt-3">
                <p className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">Raw-material quantities by unit</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {savedQuantityEntries.map(([unit, quantity]) => (
                    <span key={unit} className="rounded-md bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-700">
                      {Number(quantity).toLocaleString("en-RW", { maximumFractionDigits: 3 })} {unit}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {!isReviewed && (
              <p className="mt-3 border-t border-slate-100 pt-2.5 text-[10px] text-slate-500">
                {Number(stock.totalItems || 0).toLocaleString("en-RW")} active raw-material records · quantities stay in their own units.
              </p>
            )}
            {snapshotWarning && <p className="mt-2 text-[10px] font-semibold text-amber-800">{snapshotWarning}</p>}
            <div className="mt-3 flex items-start gap-2 rounded-lg bg-slate-50 px-2.5 py-2 text-[10px] leading-4 text-slate-600">
              <AlertTriangle size={13} className="mt-0.5 shrink-0 text-slate-500" />
              <p>
                {isReviewed
                  ? `Saved at ${formatDate(review?.snapshot?.capturedAt || review?.reviewedAt, true)}. Finished-goods values use the latest completed batch cost per product.`
                  : "These are current balances, not historical balances for a past year. Finished-goods values use the latest completed batch cost per product."}
              </p>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
            <div className="flex items-start gap-2">
              <FileCheck2 size={14} className="mt-0.5 shrink-0 text-slate-500" />
              <p className="text-[10px] leading-4 text-slate-600">
                The review is a documented accounting sign-off. Backdated posting controls across sales, purchasing and production are separate from this review.
              </p>
            </div>
          </section>
        </aside>
      </div>

      {review?.history?.length ? (
        <section className="rounded-2xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-[.14em] text-slate-500">Audit trail</p>
              <h3 className="mt-0.5 text-sm font-extrabold text-slate-950">Review history</h3>
            </div>
            <span className="text-[10px] font-semibold text-slate-500">Latest 5 entries</span>
          </div>
          <div className="divide-y divide-slate-100 px-4">
            {[...review.history].reverse().slice(0, 5).map((entry, index) => (
              <div key={`${entry.event}-${entry.at}-${index}`} className="flex gap-3 py-3">
                <span className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg ${entry.event === "review_completed" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>
                  {entry.event === "review_completed" ? <ShieldCheck size={14} /> : <RefreshCw size={13} />}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900">
                    {entry.event === "review_completed" ? "Review completed" : "Review reopened"}
                    <span className="ml-2 font-medium text-slate-500">{formatDate(entry.at, true)}</span>
                  </p>
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    {[entry.by?.fullName, entry.reason].filter(Boolean).join(" · ") || "Recorded in year-end history"}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </section>
  );
}

function SummaryCard({
  label,
  value,
  loading,
  icon,
  strong = false,
}: {
  label: string;
  value: string;
  loading: boolean;
  icon?: ReactNode;
  strong?: boolean;
}) {
  return (
    <div className={`rounded-xl border px-3.5 py-3 ${strong ? "border-slate-950 bg-slate-950 text-white" : "border-slate-200 bg-white text-slate-950"}`}>
      <div className="flex items-center justify-between gap-2">
        <p className={`text-[10px] font-extrabold uppercase tracking-[.1em] ${strong ? "text-slate-300" : "text-slate-500"}`}>{label}</p>
        {icon && <span className={strong ? "text-red-300" : "text-red-700"}>{icon}</span>}
      </div>
      <p className="mt-1.5 truncate text-base font-black tabular-nums sm:text-lg">{loading ? "—" : value}</p>
    </div>
  );
}

function StockMetric({ label, value, warning = false }: { label: string; value: string; warning?: boolean }) {
  return (
    <div className={`min-w-0 rounded-lg border px-2.5 py-2 ${warning ? "border-amber-200 bg-amber-50" : "border-slate-200 bg-white"}`}>
      <p className={`truncate text-[9px] font-extrabold uppercase tracking-wide ${warning ? "text-amber-800" : "text-slate-500"}`}>{label}</p>
      <p className={`mt-1 truncate text-xs font-black tabular-nums ${warning ? "text-amber-950" : "text-slate-950"}`}>{value}</p>
    </div>
  );
}

function CheckRow({
  label,
  detail,
  passed,
  loading,
}: {
  label: string;
  detail: string;
  passed: boolean;
  loading: boolean;
}) {
  return (
    <div className="flex items-center gap-2.5 py-3">
      <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${passed ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>
        {passed ? <CheckCircle2 size={15} /> : <Circle size={14} />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold text-slate-900">{label}</p>
        <p className="mt-0.5 text-[10px] text-slate-500">{loading ? "Checking…" : detail}</p>
      </div>
      {!loading && <span className={`text-[9px] font-extrabold uppercase ${passed ? "text-emerald-700" : "text-amber-800"}`}>{passed ? "Clear" : "Review"}</span>}
    </div>
  );
}
