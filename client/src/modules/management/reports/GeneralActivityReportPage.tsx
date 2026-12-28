import { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  CalendarDays,
  CalendarRange,
  Printer,
  RefreshCw,
} from "lucide-react";
import api from "@/services/api";
import { printCanaDocument } from "@/modules/management/utils/printCanaDocument";

type StatusEvent = { status: string; at?: string };
type SupplierRef = { name?: string } | string | null;
type MaterialRef = { name?: string } | string | null;
type Lot = {
  _id: string;
  receivedAt?: string;
  grnNumber?: string;
  lotNumber?: string;
  rawMaterial?: MaterialRef;
  supplier?: SupplierRef;
  purchaseOrder?: { poNumber?: string } | string;
  receivedQuantity?: number;
  unit?: string;
  unitCost?: number;
  supplierPayableAmount?: number;
};
type OrderItem = { productName?: string };
type Order = {
  _id: string;
  orderNumber?: string;
  createdAt: string;
  deliveredAt?: string;
  updatedAt?: string;
  status: string;
  statusHistory?: StatusEvent[];
  total?: number;
  customer?: { fullName?: string; businessName?: string };
  items?: OrderItem[];
};
type CustomerPayment = {
  receiptNumber?: string;
  receivedAt?: string;
  clearedAt?: string;
  status?: string;
  chequeStatus?: string;
  statusHistory?: StatusEvent[];
  method?: string;
  amount?: number;
  customer?: { fullName?: string; businessName?: string };
  invoice?: { invoiceNumber?: string } | string;
};
type SupplierPayment = {
  paymentNumber?: string;
  paidAt?: string;
  clearedAt?: string;
  issuedAt?: string;
  statusHistory?: StatusEvent[];
  chequeStatus?: string;
  method?: string;
  amount?: number;
  supplier?: SupplierRef;
  purchaseOrder?: { poNumber?: string } | string;
};
type Expense = {
  expenseNumber?: string;
  date?: string;
  clearedAt?: string;
  statusHistory?: StatusEvent[];
  chequeStatus?: string;
  method?: string;
  amount?: number;
  category?: string;
  description?: string;
  payee?: string;
};
type BatchOutput = {
  productName?: string;
  actualQuantity?: number;
  actualPacks?: number;
  allocatedCost?: number;
};
type Batch = {
  batchNo?: string;
  batchNumber?: string;
  productName?: string;
  status: string;
  unit?: string;
  actualQuantity?: number;
  totalActualCost?: number;
  endDate?: string;
  finishedGoodsPostedAt?: string;
  updatedAt?: string;
  outputs?: BatchOutput[];
};
type ActivityRow = {
  date: string;
  area: "Sales" | "Procurement" | "Production" | "Finance";
  activity: string;
  reference: string;
  details: string;
  amount?: number;
  quantity?: string;
  quantityKg?: number;
  cashMovement?: number;
};
type ReportMode = "daily" | "range";

const localDate = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const money = (value: number) =>
  Number(value || 0).toLocaleString("en-RW", { maximumFractionDigits: 0 });
const quantity = (value: number) =>
  Number(value || 0).toLocaleString("en-RW", { maximumFractionDigits: 2 });
const dateKey = (value?: string) => {
  if (!value) return "";
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Kigali",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(parsed);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
};
const displayDate = (value: string) =>
  new Date(value).toLocaleDateString("en-RW", { timeZone: "Africa/Kigali" });
const getName = (value: { name?: string } | string | null | undefined) =>
  typeof value === "string" ? value : value?.name || "—";
const relatedNumber = (value: { poNumber?: string } | string | null | undefined) =>
  typeof value === "string" ? value : value?.poNumber || "";
const invoiceNumber = (value: { invoiceNumber?: string } | string | null | undefined) =>
  typeof value === "string" ? value : value?.invoiceNumber || "";
const latestEventAt = (events: StatusEvent[] | undefined, status: string) =>
  [...(events || [])].reverse().find((event) => event.status === status)?.at;
const clearedDate = (
  storedDate: string | undefined,
  events: StatusEvent[] | undefined,
  fallback?: string,
) => storedDate || latestEventAt(events, "cleared") || fallback || "";
const isCleared = (status?: string) => !status || status === "cleared";
const human = (value: string) =>
  value.replaceAll("_", " ").replaceAll("-", " ").replace(/^./, (letter) => letter.toUpperCase());

function Metric({ label, value, detail, tone = "text-slate-950" }: {
  label: string;
  value: string;
  detail?: string;
  tone?: string;
}) {
  return (
    <article className="border border-slate-200 bg-white px-3 py-3">
      <p className="text-[10px] font-extrabold uppercase tracking-[.12em] text-slate-500">{label}</p>
      <p className={`mt-1 truncate text-base font-black tracking-tight sm:text-lg ${tone}`} title={value}>{value}</p>
      {detail && <p className="mt-0.5 truncate text-[10px] text-slate-500">{detail}</p>}
    </article>
  );
}

function CashMovement({ value }: { value?: number }) {
  if (!value) return <span className="text-slate-400">—</span>;
  const incoming = value > 0;
  return (
    <span className={`whitespace-nowrap font-extrabold tabular-nums ${incoming ? "text-emerald-700" : "text-red-700"}`}>
      {incoming ? "+" : "−"}{money(Math.abs(value))} RWF
    </span>
  );
}

export default function GeneralActivityReportPage() {
  const today = localDate(new Date());
  const [mode, setMode] = useState<ReportMode>("daily");
  const [day, setDay] = useState(today);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [rows, setRows] = useState<ActivityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    try {
      setLoading(true);
      setError("");
      const response = await api.get<{ data: {
        lots: Lot[];
        orders: Order[];
        customerPayments: CustomerPayment[];
        supplierPayments: SupplierPayment[];
        expenses: Expense[];
        batches: Batch[];
      } }>("/reports/activity");
      const reportData = response.data.data;
      const receivedLots = reportData.lots || [];
      const salesOrders = reportData.orders || [];
      const receipts = reportData.customerPayments || [];
      const settlements = reportData.supplierPayments || [];
      const operatingExpenses = reportData.expenses || [];
      const productionBatches = reportData.batches || [];

      const nextRows: ActivityRow[] = [
        ...receivedLots.map((lot) => ({
          date: lot.receivedAt || "",
          area: "Procurement" as const,
          activity: "Goods received",
          reference: lot.grnNumber || lot.lotNumber || "—",
          details: `${getName(lot.rawMaterial)} · ${getName(lot.supplier)}${relatedNumber(lot.purchaseOrder) ? ` · ${relatedNumber(lot.purchaseOrder)}` : ""}`,
          quantity: `${quantity(Number(lot.receivedQuantity || 0))} ${lot.unit || "kg"}`,
          amount: Number(lot.supplierPayableAmount ?? Number(lot.receivedQuantity || 0) * Number(lot.unitCost || 0)),
        })),
        ...salesOrders.flatMap((order) => {
          const customer = order.customer?.businessName || order.customer?.fullName || "Customer";
          const items = order.items || [];
          const created: ActivityRow = {
            date: order.createdAt,
            area: "Sales",
            activity: "Order placed",
            reference: order.orderNumber || "—",
            details: `${customer} · ${human(order.status)} · ${items.length} line${items.length === 1 ? "" : "s"}`,
            amount: Number(order.total || 0),
          };
          if (order.status !== "delivered") return [created];
          return [
            created,
            {
              date: order.deliveredAt || latestEventAt(order.statusHistory, "delivered") || order.updatedAt || order.createdAt,
              area: "Sales" as const,
              activity: "Order delivered",
              reference: order.orderNumber || "—",
              details: `${customer} · ${items.length} line${items.length === 1 ? "" : "s"}`,
              amount: Number(order.total || 0),
            },
          ];
        }),
        ...receipts.filter((payment) => payment.status !== "void").map((payment) => {
          const cleared = payment.status !== "pending" && isCleared(payment.chequeStatus);
          const status = payment.chequeStatus || payment.status || "received";
          const date = cleared && payment.method === "bank_cheque"
            ? clearedDate(payment.clearedAt, payment.statusHistory, payment.receivedAt)
            : latestEventAt(payment.statusHistory, status) || payment.receivedAt || "";
          const activity = cleared
            ? "Customer payment cleared"
            : `Customer cheque ${human(status)}`;
          const invoice = invoiceNumber(payment.invoice);
          return {
            date,
            area: "Finance" as const,
            activity,
            reference: payment.receiptNumber || "—",
            details: `${payment.customer?.businessName || payment.customer?.fullName || "Customer"}${invoice ? ` · ${invoice}` : ""}`,
            amount: Number(payment.amount || 0),
            cashMovement: cleared ? Number(payment.amount || 0) : undefined,
          };
        }),
        ...settlements.map((payment) => {
          const cleared = isCleared(payment.chequeStatus);
          const status = payment.chequeStatus || "cleared";
          const date = cleared && payment.method === "bank_cheque"
            ? clearedDate(payment.clearedAt, payment.statusHistory, payment.paidAt)
            : payment.chequeStatus && payment.chequeStatus !== "cleared"
              ? latestEventAt(payment.statusHistory, payment.chequeStatus) || payment.issuedAt || payment.paidAt || ""
              : payment.paidAt || "";
          return {
            date,
            area: "Finance" as const,
            activity: cleared ? "Supplier payment cleared" : `Supplier cheque ${human(status)}`,
            reference: payment.paymentNumber || "—",
            details: `${getName(payment.supplier)}${relatedNumber(payment.purchaseOrder) ? ` · ${relatedNumber(payment.purchaseOrder)}` : ""}${payment.method ? ` · ${human(payment.method)}` : ""}`,
            amount: Number(payment.amount || 0),
            cashMovement: cleared ? -Number(payment.amount || 0) : undefined,
          };
        }),
        ...operatingExpenses.map((expense) => {
          const cheque = expense.method === "bank_cheque";
          const cleared = !cheque || isCleared(expense.chequeStatus);
          const status = expense.chequeStatus || "cleared";
          const date = cheque && cleared
            ? clearedDate(expense.clearedAt, expense.statusHistory, expense.date)
            : cheque && !cleared
              ? latestEventAt(expense.statusHistory, status) || expense.date || ""
              : expense.date || "";
          return {
            date,
            area: "Finance" as const,
            activity: cleared ? `Expense paid · ${human(expense.category || "other")}` : `Expense cheque ${human(status)}`,
            reference: expense.expenseNumber || "—",
            details: `${expense.description || "Expense"}${expense.payee ? ` · ${expense.payee}` : ""}`,
            amount: Number(expense.amount || 0),
            cashMovement: cleared ? -Number(expense.amount || 0) : undefined,
          };
        }),
        ...productionBatches.filter((batch) => batch.status === "Completed").flatMap((batch) => {
          const batchReference = batch.batchNo || batch.batchNumber || "Production batch";
          const date = batch.endDate || batch.finishedGoodsPostedAt || batch.updatedAt || "";
          const outputs = batch.outputs?.length ? batch.outputs : [{ productName: batch.productName, actualQuantity: batch.actualQuantity }];
          return outputs.map((output) => {
            const outputQuantity = Number(output.actualQuantity || 0);
            const outputPacks = Number(output.actualPacks || 0);
            const outputCost = Number(output.allocatedCost || (outputs.length === 1 ? batch.totalActualCost || 0 : 0));
            return {
              date,
              area: "Production" as const,
              activity: "Batch completed",
              reference: batchReference,
              details: output.productName || batch.productName || "Finished product",
              quantity: `${quantity(outputQuantity)} ${batch.unit || "kg"}${outputPacks > 0 ? ` · ${quantity(outputPacks)} packs` : ""}`,
              quantityKg: (batch.unit || "kg").toLowerCase() === "kg" ? outputQuantity : 0,
              amount: outputCost,
            };
          });
        }),
      ].filter((row) => dateKey(row.date));

      setRows(nextRows);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the period report.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const start = mode === "daily" ? day : from;
  const end = mode === "daily" ? day : to;
  const invalidRange = mode === "range" && from > to;
  const filtered = useMemo(() => rows
    .filter((row) => {
      const dayKey = dateKey(row.date);
      return !invalidRange && dayKey >= start && dayKey <= end;
    })
    .sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime()),
  [rows, start, end, invalidRange]);

  const totals = useMemo(() => {
    const delivered = filtered.filter((row) => row.activity === "Order delivered");
    const goodsReceived = filtered.filter((row) => row.activity === "Goods received");
    const batches = filtered.filter((row) => row.activity === "Batch completed");
    const incoming = filtered.reduce((sum, row) => sum + Math.max(0, row.cashMovement || 0), 0);
    const outgoing = filtered.reduce((sum, row) => sum + Math.max(0, -(row.cashMovement || 0)), 0);
    return {
      deliveredCount: delivered.length,
      deliveredValue: delivered.reduce((sum, row) => sum + Number(row.amount || 0), 0),
      cashReceived: incoming,
      cashPaid: outgoing,
      netCash: incoming - outgoing,
      receiptCount: new Set(goodsReceived.map((row) => row.reference)).size,
      receiptValue: goodsReceived.reduce((sum, row) => sum + Number(row.amount || 0), 0),
      batchCount: new Set(batches.map((row) => row.reference)).size,
      productionKg: batches.reduce((sum, row) => sum + Number(row.quantityKg || 0), 0),
    };
  }, [filtered]);

  const setPreset = (preset: "7days" | "30days" | "thisMonth" | "lastMonth" | "thisQuarter") => {
    const current = new Date();
    const firstDay = (year: number, month: number) => new Date(year, month, 1);
    let startDate: Date;
    let endDate: Date = current;
    if (preset === "7days" || preset === "30days") {
      startDate = new Date(current);
      startDate.setDate(current.getDate() - (preset === "7days" ? 6 : 29));
    } else if (preset === "lastMonth") {
      startDate = firstDay(current.getFullYear(), current.getMonth() - 1);
      endDate = new Date(current.getFullYear(), current.getMonth(), 0);
    } else if (preset === "thisQuarter") {
      startDate = firstDay(current.getFullYear(), Math.floor(current.getMonth() / 3) * 3);
    } else {
      startDate = firstDay(current.getFullYear(), current.getMonth());
    }
    setMode("range");
    setFrom(localDate(startDate));
    setTo(localDate(endDate));
  };

  const print = () => printCanaDocument({
    title: mode === "daily" ? "Daily activity and cash report" : "Period activity and cash report",
    reference: `${mode === "daily" ? "DAR" : "GAR"}-${start.replaceAll("-", "")}-${end.replaceAll("-", "")}`,
    status: "Management report",
    details: [
      { label: "Period", value: mode === "daily" ? `Daily · ${start}` : `${start} to ${end}` },
      { label: "Activities", value: filtered.length },
      { label: "Delivered order value", value: `${money(totals.deliveredValue)} RWF` },
      { label: "Customer cash received", value: `${money(totals.cashReceived)} RWF` },
      { label: "Cash paid", value: `${money(totals.cashPaid)} RWF` },
      { label: "Net cash movement", value: `${money(totals.netCash)} RWF` },
    ],
    table: {
      headers: ["Date", "Area", "Activity", "Reference", "Details", "Record value / output", "Cash movement"],
      rows: filtered.map((row) => [
        dateKey(row.date),
        row.area,
        row.activity,
        row.reference,
        row.details,
        row.quantity || (row.amount ? `${money(row.amount)} RWF` : "—"),
        row.cashMovement ? `${row.cashMovement > 0 ? "+" : "−"}${money(Math.abs(row.cashMovement))} RWF` : "—",
      ]),
    },
    notes: "Cash received includes customer payments recorded as cleared. Cash paid includes cleared supplier payments and paid expenses. Pending or uncleared cheques are listed as activities but do not count as cash. Sales order values, goods receipt values and production costs are operational values, not cash movements.",
  });

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 pb-6">
      <header className="flex flex-col justify-between gap-3 border-b border-slate-200 pb-3 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center bg-slate-950 text-white"><BarChart3 size={19} /></span>
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[.16em] text-slate-500">Management reporting</p>
            <h1 className="text-xl font-black tracking-tight text-slate-950 sm:text-2xl">Activity & cash flow</h1>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-50">
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
          <button onClick={print} disabled={!filtered.length || invalidRange || loading} className="inline-flex items-center gap-2 rounded-md bg-slate-950 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
            <Printer size={14} /> Print report
          </button>
        </div>
      </header>

      {error && <p role="alert" className="border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</p>}

      <section className="border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Report period">
          <button onClick={() => { setMode("daily"); setDay(today); }} aria-pressed={mode === "daily"} className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-bold ${mode === "daily" ? "bg-slate-950 text-white" : "border border-slate-200 text-slate-700 hover:bg-slate-50"}`}>
            <CalendarDays size={14} /> Daily
          </button>
          <button onClick={() => setMode("range")} aria-pressed={mode === "range"} className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-bold ${mode === "range" ? "bg-slate-950 text-white" : "border border-slate-200 text-slate-700 hover:bg-slate-50"}`}>
            <CalendarRange size={14} /> Period
          </button>
          {mode === "range" && <div className="flex flex-wrap gap-1.5 sm:ml-1">
            {([["7days", "7 days"], ["30days", "30 days"], ["thisMonth", "This month"], ["lastMonth", "Last month"], ["thisQuarter", "This quarter"]] as const).map(([preset, label]) => (
              <button key={preset} onClick={() => setPreset(preset)} className="h-8 rounded-md border border-slate-200 px-2.5 text-[10px] font-bold text-slate-600 hover:bg-slate-50">{label}</button>
            ))}
          </div>}
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-slate-100 pt-3">
          {mode === "daily" ? (
            <label className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">Date<input aria-label="Report date" type="date" value={day} max={today} onChange={(event) => setDay(event.target.value)} className="mt-1 block h-8 rounded-md border border-slate-200 px-2 text-xs text-slate-900" /></label>
          ) : <>
            <label className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">From<input aria-label="From date" type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} className="mt-1 block h-8 rounded-md border border-slate-200 px-2 text-xs text-slate-900" /></label>
            <label className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">To<input aria-label="To date" type="date" value={to} min={from || undefined} max={today} onChange={(event) => setTo(event.target.value)} className="mt-1 block h-8 rounded-md border border-slate-200 px-2 text-xs text-slate-900" /></label>
          </>}
          <p className="ml-auto pb-1 text-[11px] font-semibold text-slate-500">{loading ? "Loading…" : `${filtered.length} activities`}</p>
        </div>
        {invalidRange && <p role="alert" className="mt-2 text-xs font-bold text-red-700">The end date must be on or after the start date.</p>}
      </section>

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        <Metric label="Delivered order value" value={`${money(totals.deliveredValue)} RWF`} detail={`${totals.deliveredCount} delivered orders`} />
        <Metric label="Customer cash received" value={`${money(totals.cashReceived)} RWF`} detail="Cleared receipts only" tone="text-emerald-700" />
        <Metric label="Cash paid out" value={`${money(totals.cashPaid)} RWF`} detail="Supplier payments + expenses" />
        <Metric label="Net cash movement" value={`${money(totals.netCash)} RWF`} detail="Received minus paid" tone={totals.netCash >= 0 ? "text-emerald-700" : "text-red-700"} />
        <Metric label="Goods received" value={String(totals.receiptCount)} detail={`${money(totals.receiptValue)} RWF received value`} />
        <Metric label="Production completed" value={`${quantity(totals.productionKg)} kg`} detail={`${totals.batchCount} completed batches`} />
      </section>

      <section className="overflow-hidden border border-slate-200 bg-white">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-3 py-2.5">
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[.13em] text-slate-500">Selected period</p>
            <h2 className="text-sm font-extrabold text-slate-950">Activity register</h2>
          </div>
          <span className="text-[10px] font-semibold text-slate-500">Operational values are separate from cash movement</span>
        </div>
        <div className="hidden max-h-[560px] overflow-y-auto md:block">
          <table className="w-full table-fixed text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-950 text-[9px] uppercase tracking-wide text-white">
              <tr>
                <th className="w-[10%] px-3 py-2">Date</th>
                <th className="w-[11%] px-3 py-2">Area</th>
                <th className="w-[17%] px-3 py-2">Activity</th>
                <th className="w-[32%] px-3 py-2">Reference & details</th>
                <th className="w-[15%] px-3 py-2 text-right">Value / output</th>
                <th className="w-[15%] px-3 py-2 text-right">Cash movement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((row, index) => (
                <tr key={`${row.reference}-${row.activity}-${row.date}-${index}`} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-3 py-2 text-slate-600">{displayDate(row.date)}</td>
                  <td className="px-3 py-2 font-semibold text-slate-600">{row.area}</td>
                  <td className="px-3 py-2 font-bold text-slate-900">{row.activity}</td>
                  <td className="px-3 py-2">
                    <span className="block truncate font-extrabold text-slate-900" title={row.reference}>{row.reference}</span>
                    <span className="block truncate text-[10px] text-slate-500" title={row.details}>{row.details}</span>
                  </td>
                  <td className="px-3 py-2 text-right font-semibold text-slate-800">{row.quantity || (row.amount ? `${money(row.amount)} RWF` : "—")}</td>
                  <td className="px-3 py-2 text-right"><CashMovement value={row.cashMovement} /></td>
                </tr>
              ))}
              {!loading && !filtered.length && <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-500">No activity was recorded for this period.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="divide-y divide-slate-100 md:hidden">
          {filtered.map((row, index) => (
            <article key={`${row.reference}-${row.activity}-${row.date}-${index}`} className="space-y-1.5 px-3 py-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-xs font-extrabold text-slate-950">{row.activity}</p>
                  <p className="truncate text-[10px] text-slate-500">{row.area} · {row.reference}</p>
                </div>
                <time className="shrink-0 text-[10px] font-semibold text-slate-500">{displayDate(row.date)}</time>
              </div>
              <p className="truncate text-[10px] text-slate-600">{row.details}</p>
              <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-1.5 text-[10px]">
                <span className="text-slate-600">{row.quantity || (row.amount ? `${money(row.amount)} RWF value` : "—")}</span>
                <CashMovement value={row.cashMovement} />
              </div>
            </article>
          ))}
          {!loading && !filtered.length && <p className="px-4 py-10 text-center text-xs text-slate-500">No activity was recorded for this period.</p>}
        </div>
        <p className="border-t border-slate-100 px-3 py-2 text-[10px] leading-4 text-slate-500">
          Cash received counts cleared customer payments. Cash paid counts cleared supplier payments and paid expenses. Uncleared cheques remain visible in the register but do not affect cash totals. Order, receipt and production values are operational values, not cash.
        </p>
      </section>
    </div>
  );
}
