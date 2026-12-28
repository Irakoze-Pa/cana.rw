import { useEffect, useMemo, useState } from "react";
import { CalendarRange, Printer, RefreshCw, Truck } from "lucide-react";
import api from "@/services/api";
import { printCanaDocument } from "@/modules/management/utils/printCanaDocument";

type SupplierRef = { name?: string } | string | null;
type MaterialRef = { name?: string } | string | null;
type StatusEvent = { status: string; at?: string };
type Lot = {
  _id: string;
  receivedAt: string;
  grnNumber?: string;
  lotNumber?: string;
  rawMaterial?: MaterialRef;
  supplier?: SupplierRef;
  purchaseOrder?: { poNumber?: string } | string;
  receivedQuantity: number;
  unit: string;
  unitCost?: number;
  supplierPayableAmount?: number;
  vatAmount?: number;
};
type Payment = {
  _id: string;
  paymentNumber: string;
  paidAt: string;
  clearedAt?: string;
  issuedAt?: string;
  amount: number;
  method: string;
  chequeStatus?: string;
  statusHistory?: StatusEvent[];
  supplier?: SupplierRef;
  purchaseOrder?: { poNumber?: string } | string;
  purchaseOrderAllocations?: Array<{
    amount: number;
    purchaseOrder?: { poNumber?: string } | string;
  }>;
};
type ReportRow = {
  date: string;
  activity: string;
  reference: string;
  supplier: string;
  description: string;
  quantity?: string;
  value: number;
  status: string;
  isPayment: boolean;
  isCleared: boolean;
};

const localDate = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const dateKey = (value?: string) => {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Kigali",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((row) => row.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
};
const displayDate = (value: string) =>
  new Date(value).toLocaleDateString("en-RW", { timeZone: "Africa/Kigali" });
const money = (value: number) =>
  Number(value || 0).toLocaleString("en-RW", { maximumFractionDigits: 0 });
const quantity = (value: number) =>
  Number(value || 0).toLocaleString("en-RW", { maximumFractionDigits: 2 });
const nameOf = (value: SupplierRef | MaterialRef | undefined) =>
  typeof value === "string" ? value : value?.name || "—";
const poNumberOf = (value: { poNumber?: string } | string | undefined) =>
  typeof value === "string" ? value : value?.poNumber || "";
const latestEventAt = (history: StatusEvent[] | undefined, status: string) =>
  [...(history || [])].reverse().find((event) => event.status === status)?.at;
const isCleared = (payment: Payment) =>
  !payment.chequeStatus || payment.chequeStatus === "cleared";
const paymentDate = (payment: Payment) => {
  if (isCleared(payment) && payment.method === "bank_cheque") {
    return payment.clearedAt || latestEventAt(payment.statusHistory, "cleared") || payment.paidAt;
  }
  if (payment.method === "bank_cheque" && payment.chequeStatus) {
    return latestEventAt(payment.statusHistory, payment.chequeStatus) || payment.issuedAt || payment.paidAt;
  }
  return payment.paidAt;
};
const paymentOrderLabel = (payment: Payment) => {
  const allocations = payment.purchaseOrderAllocations || [];
  if (allocations.length) {
    return allocations.map((row) => poNumberOf(row.purchaseOrder)).filter(Boolean).join(", ");
  }
  return poNumberOf(payment.purchaseOrder);
};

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

export default function ProcurementReportPage() {
  const now = new Date();
  const [from, setFrom] = useState(localDate(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [to, setTo] = useState(localDate(now));
  const [lots, setLots] = useState<Lot[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get<{ data: { lots: Lot[]; payments: Payment[] } }>("/reports/procurement");
      setLots(response.data.data.lots || []);
      setPayments(response.data.data.payments || []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load procurement report.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const invalidRange = from > to;
  const report = useMemo(() => {
    if (invalidRange) return { receipts: [] as Lot[], payments: [] as Payment[], rows: [] as ReportRow[] };
    const inPeriod = (date?: string) => {
      const key = dateKey(date);
      return Boolean(key) && key >= from && key <= to;
    };
    const receiptRows = lots.filter((lot) => inPeriod(lot.receivedAt));
    const paymentRows = payments.filter((payment) => inPeriod(paymentDate(payment)));
    const rows: ReportRow[] = [
      ...receiptRows.map((lot) => ({
        date: lot.receivedAt,
        activity: "Goods received",
        reference: lot.grnNumber || lot.lotNumber || "—",
        supplier: nameOf(lot.supplier),
        description: `${nameOf(lot.rawMaterial)}${poNumberOf(lot.purchaseOrder) ? ` · ${poNumberOf(lot.purchaseOrder)}` : ""}`,
        quantity: `${quantity(lot.receivedQuantity)} ${lot.unit || "kg"}`,
        value: Number(lot.supplierPayableAmount ?? Number(lot.receivedQuantity || 0) * Number(lot.unitCost || 0)),
        status: "Received",
        isPayment: false,
        isCleared: false,
      })),
      ...paymentRows.map((payment) => {
        const cleared = isCleared(payment);
        const status = payment.chequeStatus || "cleared";
        return {
          date: paymentDate(payment),
          activity: cleared ? "Supplier payment" : `Supplier cheque · ${status.replaceAll("_", " ")}`,
          reference: payment.paymentNumber,
          supplier: nameOf(payment.supplier),
          description: `${payment.method.replaceAll("_", " ")}${paymentOrderLabel(payment) ? ` · ${paymentOrderLabel(payment)}` : ""}`,
          value: Number(payment.amount || 0),
          status: cleared ? "Paid" : status.replaceAll("_", " "),
          isPayment: true,
          isCleared: cleared,
        };
      }),
    ].sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime());
    return { receipts: receiptRows, payments: paymentRows, rows };
  }, [lots, payments, from, to, invalidRange]);

  const receiptValue = report.receipts.reduce(
    (sum, lot) => sum + Number(lot.supplierPayableAmount ?? Number(lot.receivedQuantity || 0) * Number(lot.unitCost || 0)),
    0,
  );
  const clearedPayments = report.payments.filter(isCleared);
  const pendingCheques = report.payments.filter((payment) =>
    payment.method === "bank_cheque" && ["issued", "due", "deposited"].includes(payment.chequeStatus || ""),
  );
  const paidTotal = clearedPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const pendingTotal = pendingCheques.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const grnCount = new Set(report.receipts.map((lot) => lot.grnNumber || lot.lotNumber)).size;

  const setPreset = (preset: "last30" | "thisMonth" | "lastMonth" | "thisQuarter") => {
    const current = new Date();
    let start: Date;
    let end = current;
    if (preset === "last30") {
      start = new Date(current);
      start.setDate(current.getDate() - 29);
    } else if (preset === "lastMonth") {
      start = new Date(current.getFullYear(), current.getMonth() - 1, 1);
      end = new Date(current.getFullYear(), current.getMonth(), 0);
    } else if (preset === "thisQuarter") {
      start = new Date(current.getFullYear(), Math.floor(current.getMonth() / 3) * 3, 1);
    } else {
      start = new Date(current.getFullYear(), current.getMonth(), 1);
    }
    setFrom(localDate(start));
    setTo(localDate(end));
  };

  const print = () => {
    if (invalidRange) return;
    printCanaDocument({
      title: "Raw materials & supplier payment report",
      reference: `PR-${from.replaceAll("-", "")}-${to.replaceAll("-", "")}`,
      status: "Management report",
      details: [
        { label: "Period", value: `${from} to ${to}` },
        { label: "Goods received notes", value: grnCount },
        { label: "Received stock value", value: `${money(receiptValue)} RWF` },
        { label: "Cleared supplier payments", value: `${money(paidTotal)} RWF` },
        { label: "Pending supplier cheques", value: `${money(pendingTotal)} RWF` },
      ],
      table: {
        headers: ["Date", "Activity", "Reference", "Supplier", "Material / payment details", "Quantity", "Value (RWF)", "Status"],
        rows: report.rows.map((row) => [
          dateKey(row.date), row.activity, row.reference, row.supplier, row.description,
          row.quantity || "—", money(row.value), row.status,
        ]),
      },
      notes: "Received stock value is based on goods receipt quantities and their recorded unit costs. Supplier cash paid includes cleared payments only; pending cheques are shown separately and are not counted as paid.",
    });
  };

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 pb-6">
      <header className="flex flex-col justify-between gap-3 border-b border-slate-200 pb-3 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center bg-slate-950 text-white"><Truck size={18} /></span>
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[.16em] text-slate-500">Procurement reporting</p>
            <h1 className="text-xl font-black tracking-tight text-slate-950 sm:text-2xl">Materials & supplier payments</h1>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={() => void load()} disabled={loading} aria-label="Refresh procurement report" className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-50">
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
          <button onClick={print} disabled={loading || invalidRange || !report.rows.length} className="inline-flex items-center gap-2 rounded-md bg-slate-950 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
            <Printer size={14} /> Print report
          </button>
        </div>
      </header>

      {error && <p role="alert" className="border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</p>}

      <section className="flex flex-wrap items-end gap-2 border border-slate-200 bg-white p-3">
        <CalendarRange size={16} className="mb-2 text-slate-500" />
        <label className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">From<input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} className="mt-1 block h-8 rounded-md border border-slate-200 px-2 text-xs text-slate-900" /></label>
        <label className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">To<input type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} className="mt-1 block h-8 rounded-md border border-slate-200 px-2 text-xs text-slate-900" /></label>
        <div className="flex flex-wrap gap-1.5 pb-0.5 sm:ml-auto">
          {([["last30", "Last 30 days"], ["thisMonth", "This month"], ["lastMonth", "Last month"], ["thisQuarter", "This quarter"]] as const).map(([preset, label]) => (
            <button key={preset} type="button" onClick={() => setPreset(preset)} className="h-8 rounded-md border border-slate-200 px-2.5 text-[10px] font-bold text-slate-600 hover:bg-slate-50">{label}</button>
          ))}
        </div>
      </section>
      {invalidRange && <p role="alert" className="text-xs font-bold text-red-700">The end date must be on or after the start date.</p>}

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Metric label="Goods received" value={String(grnCount)} detail={`${report.receipts.length} material lines`} />
        <Metric label="Received stock value" value={`${money(receiptValue)} RWF`} detail="At recorded receipt cost" />
        <Metric label="Cleared supplier payments" value={`${money(paidTotal)} RWF`} detail={`${clearedPayments.length} cleared payments`} tone="text-emerald-700" />
        <Metric label="Pending cheques" value={`${money(pendingTotal)} RWF`} detail={`${pendingCheques.length} uncleared cheques`} tone="text-amber-700" />
      </section>

      <section className="overflow-hidden border border-slate-200 bg-white">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-3 py-2.5">
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[.13em] text-slate-500">Selected period</p>
            <h2 className="text-sm font-extrabold text-slate-950">Goods receipts & settlements</h2>
          </div>
          <span className="text-[10px] font-semibold text-slate-500">{loading ? "Loading…" : `${report.rows.length} records`}</span>
        </div>
        <div className="hidden max-h-[560px] overflow-y-auto md:block">
          <table className="w-full table-fixed text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-950 text-[9px] uppercase tracking-wide text-white"><tr>
              <th className="w-[10%] px-3 py-2">Date</th><th className="w-[15%] px-3 py-2">Activity</th><th className="w-[13%] px-3 py-2">Reference</th><th className="w-[17%] px-3 py-2">Supplier</th><th className="w-[21%] px-3 py-2">Material / details</th><th className="w-[12%] px-3 py-2 text-right">Qty / amount</th><th className="w-[12%] px-3 py-2 text-right">Status</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {report.rows.map((row, index) => <tr key={`${row.reference}-${row.activity}-${index}`} className="hover:bg-slate-50">
                <td className="whitespace-nowrap px-3 py-2 text-slate-600">{displayDate(row.date)}</td><td className="px-3 py-2 font-bold text-slate-800">{row.activity}</td><td className="truncate px-3 py-2 font-extrabold text-slate-900" title={row.reference}>{row.reference}</td><td className="truncate px-3 py-2" title={row.supplier}>{row.supplier}</td><td className="truncate px-3 py-2 text-slate-600" title={row.description}>{row.description}</td><td className="px-3 py-2 text-right font-semibold">{row.quantity || `${money(row.value)} RWF`}</td><td className={`px-3 py-2 text-right font-extrabold capitalize ${row.isPayment && row.isCleared ? "text-emerald-700" : row.isPayment ? "text-amber-700" : "text-slate-600"}`}>{row.status}</td>
              </tr>)}
              {!loading && !report.rows.length && <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-500">No goods receipts or supplier settlements for this period.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="divide-y divide-slate-100 md:hidden">
          {report.rows.map((row, index) => <article key={`${row.reference}-${row.activity}-${index}`} className="space-y-1.5 px-3 py-2.5">
            <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate text-xs font-extrabold text-slate-950">{row.activity}</p><p className="truncate text-[10px] text-slate-500">{row.reference} · {row.supplier}</p></div><time className="shrink-0 text-[10px] text-slate-500">{displayDate(row.date)}</time></div>
            <p className="truncate text-[10px] text-slate-600">{row.description}</p>
            <div className="flex justify-between border-t border-slate-100 pt-1.5 text-[10px]"><span className="font-semibold text-slate-700">{row.quantity || `${money(row.value)} RWF`}</span><span className={`font-extrabold capitalize ${row.isPayment && row.isCleared ? "text-emerald-700" : row.isPayment ? "text-amber-700" : "text-slate-500"}`}>{row.status}</span></div>
          </article>)}
          {!loading && !report.rows.length && <p className="px-4 py-10 text-center text-xs text-slate-500">No goods receipts or supplier settlements for this period.</p>}
        </div>
        <p className="border-t border-slate-100 px-3 py-2 text-[10px] leading-4 text-slate-500">Received stock value is the received quantity multiplied by its recorded unit cost. Supplier payments count as paid only after clearing; pending cheques are shown separately.</p>
      </section>
    </div>
  );
}
