import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  CreditCard,
  FileText,
  PackageCheck,
  ReceiptText,
  RefreshCw,
  ShoppingCart,
  Users,
} from "lucide-react";
import { useSearchParams } from "react-router-dom";

import api from "@/services/api";
import SalesOrdersPage from "./SalesOrdersPage";
import QuotationsPage from "./QuotationsPage";
import ProformaBuilderPage from "./ProformaBuilderPage";
import BillingPage from "../billing/BillingPage";
import CustomersPage from "../users/CustomersPage";

type Order = { _id: string; status: string };
type Quote = { _id: string; status: string };
type Invoice = { _id: string; balance?: number; status?: string };
type WorkspaceView = "overview" | "orders" | "quotes" | "delivery" | "billing" | "proforma" | "customers";

const views: { id: WorkspaceView; label: string; icon: typeof FileText }[] = [
  { id: "overview", label: "Overview", icon: ReceiptText },
  { id: "orders", label: "Sales orders", icon: ShoppingCart },
  { id: "quotes", label: "Quotations", icon: FileText },
  { id: "delivery", label: "Delivery", icon: PackageCheck },
  { id: "billing", label: "Invoices & payments", icon: CreditCard },
  { id: "proforma", label: "Proformas", icon: FileText },
  { id: "customers", label: "Customers", icon: Users },
];

const money = (value: number) => Number(value || 0).toLocaleString("en-RW", { maximumFractionDigits: 0 });

function Metric({ label, value, icon: Icon, onClick }: { label: string; value: string | number; icon: typeof FileText; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="group min-w-0 border border-slate-200 bg-white p-4 text-left transition hover:border-slate-950 hover:bg-slate-50"><span className="flex items-start justify-between gap-3"><span className="min-w-0"><span className="block text-[10px] font-bold uppercase tracking-[.12em] text-slate-500">{label}</span><span className="mt-1.5 block truncate text-2xl font-extrabold tracking-tight text-slate-950">{value}</span></span><span className="border border-slate-200 bg-slate-50 p-2 text-slate-700 transition group-hover:border-slate-950 group-hover:bg-white"><Icon size={17}/></span></span></button>;
}

function ActionRow({ number, title, detail, onClick }: { number: number; title: string; detail: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="flex w-full items-center gap-3 border border-slate-200 bg-white p-3 text-left transition hover:border-slate-950 hover:bg-slate-50"><span className="grid h-8 min-w-8 place-items-center bg-slate-950 text-xs font-extrabold text-white">{number}</span><span className="min-w-0 flex-1"><span className="block text-sm font-bold text-slate-950">{title}</span><span className="mt-0.5 block truncate text-xs text-slate-500">{detail}</span></span><ArrowRight size={16} className="shrink-0 text-slate-400"/></button>;
}

export default function SalesWorkspacePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedView = searchParams.get("section") as WorkspaceView | null;
  const activeView: WorkspaceView = views.some((view) => view.id === requestedView) ? requestedView! : "overview";
  const [orders, setOrders] = useState<Order[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const openView = (view: WorkspaceView) => {
    const next = new URLSearchParams(searchParams);
    if (view === "overview") next.delete("section");
    else next.set("section", view);
    setSearchParams(next, { replace: true });
  };

  const load = async () => {
    try {
      setLoading(true);
      setError("");
      const [orderData, quoteData, invoiceData] = await Promise.all([
        api.get<{ data: Order[] }>("/sales-orders"),
        api.get<{ data: Quote[] }>("/quotations"),
        api.get<{ data: Invoice[] }>("/billing/invoices"),
      ]);
      setOrders(orderData.data.data || []);
      setQuotes(quoteData.data.data || []);
      setInvoices(invoiceData.data.data || []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load sales activity.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const summary = useMemo(() => ({
    quotes: quotes.filter((item) => item.status.toLowerCase() === "pending").length,
    submitted: orders.filter((item) => ["draft", "submitted"].includes(item.status)).length,
    ready: orders.filter((item) => item.status === "ready_for_delivery").length,
    outstanding: invoices.filter((item) => item.status !== "void").reduce((sum, item) => sum + Number(item.balance || 0), 0),
  }), [orders, quotes, invoices]);

  return <div className="mx-auto max-w-[1600px] space-y-4 pb-6">
    <header className="flex flex-col gap-3 border-b-2 border-slate-950 pb-4 sm:flex-row sm:items-end sm:justify-between"><div><p className="cana-section-kicker">Commercial workspace</p><h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-950">Sales desk</h1><p className="mt-1 text-sm text-slate-500">Orders, quotations, delivery, customer billing and proformas in one workspace.</p></div><div className="flex flex-wrap gap-2"><button type="button" onClick={() => void load()} className="inline-flex h-10 items-center gap-2 border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50"><RefreshCw size={15} className={loading ? "animate-spin" : ""}/>Refresh</button><button type="button" onClick={() => openView("orders")} className="inline-flex h-10 items-center gap-2 bg-red-700 px-3 text-sm font-bold text-white hover:bg-red-800"><ShoppingCart size={15}/>New sale</button></div></header>

    <nav aria-label="Sales workspace sections" className="-mx-1 flex gap-1 overflow-x-auto border-b border-slate-200 px-1 pb-1 [scrollbar-width:thin]">{views.map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => openView(id)} aria-current={activeView === id ? "page" : undefined} className={`inline-flex min-h-10 shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-bold transition ${activeView === id ? "border-red-700 bg-red-50 text-red-800" : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-950"}`}><Icon size={15}/>{label}</button>)}</nav>

    {error && activeView === "overview" && <p className="border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

    {activeView === "overview" && <>
      <section className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4"><Metric label="Quotes to review" value={loading ? "—" : summary.quotes} icon={FileText} onClick={() => openView("quotes")}/><Metric label="Orders to confirm" value={loading ? "—" : summary.submitted} icon={ShoppingCart} onClick={() => openView("orders")}/><Metric label="Ready for delivery" value={loading ? "—" : summary.ready} icon={PackageCheck} onClick={() => openView("delivery")}/><Metric label="Customer balance due" value={loading ? "—" : `${money(summary.outstanding)} RWF`} icon={ReceiptText} onClick={() => openView("billing")}/></section>
      <section className="grid gap-4 lg:grid-cols-[1.2fr_.8fr]"><div className="border border-slate-200 bg-white p-4"><div><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Sales workflow</p><h2 className="mt-1 text-base font-extrabold text-slate-950">Choose a task</h2></div><div className="mt-4 space-y-2"><ActionRow number={summary.quotes} title="Review quotation requests" detail="Review, approve, decline, and convert a request into an order." onClick={() => openView("quotes")}/><ActionRow number={summary.submitted} title="Create or manage sales orders" detail="Enter a counter sale or confirm a customer order." onClick={() => openView("orders")}/><ActionRow number={summary.ready} title="Complete delivery" detail="Record delivery and update stock and invoice automatically." onClick={() => openView("delivery")}/></div></div><div className="border border-slate-200 bg-white p-4"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Customer documents</p><h2 className="mt-1 text-base font-extrabold text-slate-950">Billing & customer records</h2><div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-1"><button type="button" onClick={() => openView("billing")} className="flex min-h-11 items-center justify-between border border-slate-200 px-3 text-left text-sm font-bold text-slate-800 hover:border-slate-950 hover:bg-slate-50"><span className="inline-flex items-center gap-2"><CreditCard size={16}/>Invoices & payments</span><ArrowRight size={15}/></button><button type="button" onClick={() => openView("proforma")} className="flex min-h-11 items-center justify-between border border-slate-200 px-3 text-left text-sm font-bold text-slate-800 hover:border-slate-950 hover:bg-slate-50"><span className="inline-flex items-center gap-2"><FileText size={16}/>Prepare a proforma</span><ArrowRight size={15}/></button><button type="button" onClick={() => openView("customers")} className="flex min-h-11 items-center justify-between border border-slate-200 px-3 text-left text-sm font-bold text-slate-800 hover:border-slate-950 hover:bg-slate-50"><span className="inline-flex items-center gap-2"><Users size={16}/>Customer directory</span><ArrowRight size={15}/></button></div></div></section>
    </>}

    {activeView !== "overview" && <section className="min-w-0">{activeView === "orders" && <SalesOrdersPage view="orders"/>}{activeView === "quotes" && <QuotationsPage/>}{activeView === "delivery" && <SalesOrdersPage view="fulfilment"/>}{activeView === "billing" && <BillingPage/>}{activeView === "proforma" && <ProformaBuilderPage/>}{activeView === "customers" && <CustomersPage/>}</section>}
  </div>;
}
