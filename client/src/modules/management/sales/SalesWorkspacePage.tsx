import {
  CreditCard,
  FileText,
  PackageCheck,
  ShoppingCart,
  Users,
} from "lucide-react";
import { useSearchParams } from "react-router-dom";

import SalesOrdersPage from "./SalesOrdersPage";
import QuotationsPage from "./QuotationsPage";
import ProformaBuilderPage from "./ProformaBuilderPage";
import BillingPage from "../billing/BillingPage";
import CustomersPage from "../users/CustomersPage";

type WorkspaceView = "orders" | "quotes" | "delivery" | "billing" | "proforma" | "customers";

const views: { id: WorkspaceView; label: string; icon: typeof FileText }[] = [
  { id: "orders", label: "Sales orders", icon: ShoppingCart },
  { id: "quotes", label: "Quotations", icon: FileText },
  { id: "delivery", label: "Delivery", icon: PackageCheck },
  { id: "billing", label: "Invoices & payments", icon: CreditCard },
  { id: "proforma", label: "Proformas", icon: FileText },
  { id: "customers", label: "Customers", icon: Users },
];

export default function SalesWorkspacePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedView = searchParams.get("section") as WorkspaceView | null;
  const activeView: WorkspaceView = views.some((view) => view.id === requestedView) ? requestedView! : "orders";

  const openView = (view: WorkspaceView) => {
    const next = new URLSearchParams(searchParams);
    if (view === "orders") next.delete("section");
    else next.set("section", view);
    setSearchParams(next, { replace: true });
  };

  return <div className="mx-auto max-w-[1600px] space-y-3 pb-6">
    <nav aria-label="Sales workspace sections" className="-mx-1 flex gap-1 overflow-x-auto border-b border-slate-200 px-1 pb-1 [scrollbar-width:thin]">{views.map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => openView(id)} aria-current={activeView === id ? "page" : undefined} className={`inline-flex min-h-10 shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-bold transition ${activeView === id ? "border-red-700 bg-red-50 text-red-800" : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-950"}`}><Icon size={15}/>{label}</button>)}</nav>
    <section className="min-w-0">{activeView === "orders" && <SalesOrdersPage view="orders"/>}{activeView === "quotes" && <QuotationsPage/>}{activeView === "delivery" && <SalesOrdersPage view="fulfilment"/>}{activeView === "billing" && <BillingPage/>}{activeView === "proforma" && <ProformaBuilderPage/>}{activeView === "customers" && <CustomersPage/>}</section>
  </div>;
}
