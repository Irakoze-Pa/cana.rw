import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CalendarClock, GitBranch, Layers, PackageCheck, Plus, Printer, RefreshCw, Search, ShieldCheck, X } from "lucide-react";
import api from "@/services/api";
import { getRawMaterials } from "../services/rawMaterialService";
import type { RawMaterial } from "../types/rawMaterial.types";
import { getSuppliers } from "../../suppliers/services/supplierService";
import type { Supplier } from "../../suppliers/types/supplier.types";
import { printCanaDocument } from "../../utils/printCanaDocument";
import { useConfirmation } from "@/context/confirmationContext";

type Lot = {
  _id: string;
  grnNumber?: string;
  lotNumber: string;
  receivedQuantity: number;
  receivedPurchaseQuantity?: number;
  purchaseUnit?: string;
  receivedPackQuantity?: number;
  receivedPackSize?: number;
  availableQuantity: number;
  unit: string;
  unitCost: number;
  supplierPayableAmount?: number;
  vatTreatment?: string;
  vatRate?: number;
  supplierPriceIncludesVat?: boolean;
  vatAmount?: number;
  recoverableVatAmount?: number;
  inputVatRecoverable?: boolean;
  vatInvoiceNumber?: string;
  receivedAt: string;
  expiresAt?: string;
  status: string;
  notes?: string;
  rawMaterial?: { _id?: string; name?: string; code?: string; unit?: string; purchaseUnit?: string; purchaseToStockFactor?: number; packSizes?: number[] };
  supplier?: { name?: string };
};
type LotTrace = { lot: Lot; summary: { receivedQuantity: number; availableQuantity: number; issuedQuantity: number; returnedQuantity: number }; transactions: Array<{ _id: string; type: string; quantity: number; unit: string; transactionDate?: string; reason?: string; notes?: string; productionBatch?: { batchNo?: string; batchNumber?: string; productName?: string; status?: string }; productionOrder?: { productionOrderNo?: string } }> };
type OpenPurchaseOrder = { _id: string; poNumber: string; status: string; supplier: string | { _id: string; name: string; code?: string }; items: Array<{ rawMaterial: string | { _id: string; name: string; code?: string; unit?: string; packSizes?: number[] }; quantity: number; unit: string; stockUnit?: string; stockQuantity?: number; conversionFactorToStockUnit?: number; unitPrice?: number; vatTreatment?: string; vatRate?: number; priceIncludesVat?: boolean; inputVatRecoverable?: boolean }> };
type PurchaseReceiptLine = { rawMaterial: string; name: string; code: string; unit: string; stockUnit: string; conversionFactor: number; orderedQuantity: number; receivedQuantity: string; receiveByPack: boolean; packSizes: number[]; packSize: number; unitCost: string; lotNumber: string };
const statusStyle: Record<string, string> = {
  available: "bg-emerald-50 text-emerald-700",
  quarantined: "bg-amber-50 text-amber-700",
  expired: "bg-red-50 text-red-700",
  consumed: "bg-gray-100 text-gray-600",
};
const packEquivalent = (quantity: number, unit: string, sizes?: number[]) => !sizes?.length ? "" : sizes.map((size) => `${(quantity / size).toLocaleString("en-RW", { maximumFractionDigits: 2 })} × ${size} ${unit}`).join(" · ");
const receivedPackLabel = (lot: Lot) => lot.receivedPackQuantity && lot.receivedPackSize
  ? `${lot.receivedPackQuantity} packs × ${lot.receivedPackSize} ${lot.unit}`
  : packEquivalent(Number(lot.receivedQuantity), lot.unit, lot.rawMaterial?.packSizes);
const vatSettings = (applies: boolean) => applies
  ? { vatTreatment: "standard", vatRate: "18", priceIncludesVat: true, inputVatRecoverable: true }
  : { vatTreatment: "out_of_scope", vatRate: "0", priceIncludesVat: false, inputVatRecoverable: false };
const receiptLinesForOrder = (order: OpenPurchaseOrder): PurchaseReceiptLine[] => order.items.map((item) => {
  const raw = typeof item.rawMaterial === "string" ? null : item.rawMaterial;
  const stockUnit = String(item.stockUnit || raw?.unit || item.unit);
  const conversionFactor = Number(item.conversionFactorToStockUnit ?? (item.unit.toLowerCase() === stockUnit.toLowerCase() ? 1 : 0));
  const packSizes = item.unit.toLowerCase() === stockUnit.toLowerCase() && typeof item.rawMaterial !== "string"
    ? (item.rawMaterial.packSizes || []).map(Number).filter((size) => size > 0)
    : [];
  return { rawMaterial: typeof item.rawMaterial === "string" ? item.rawMaterial : item.rawMaterial._id || "", name: typeof item.rawMaterial === "string" ? "Raw material" : item.rawMaterial.name || "Raw material", code: typeof item.rawMaterial === "string" ? "" : item.rawMaterial.code || "", unit: item.unit, stockUnit, conversionFactor, orderedQuantity: Number(item.quantity || 0), receivedQuantity: order.status === "approved" ? String(item.quantity || "") : "", receiveByPack: false, packSizes, packSize: packSizes[0] || 0, unitCost: "", lotNumber: "" };
});

export default function RawMaterialLotsPage() {
  const { confirm } = useConfirmation();
  const [searchParams] = useSearchParams();
  const [materials, setMaterials] = useState<RawMaterial[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [materialId, setMaterialId] = useState(searchParams.get("material") || "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [trace, setTrace] = useState<LotTrace | null>(null);
  const [traceLoading, setTraceLoading] = useState(false);
  const [purchaseOrders, setPurchaseOrders] = useState<OpenPurchaseOrder[]>([]);
  const [purchaseOrderId, setPurchaseOrderId] = useState(searchParams.get("purchaseOrder") || "");
  const [purchaseReceiptLines, setPurchaseReceiptLines] = useState<PurchaseReceiptLine[]>([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [form, setForm] = useState({
    supplier: "",
    lotNumber: "",
    receivedQuantity: "",
    unitCost: "0",
    vatTreatment: "out_of_scope",
    vatRate: "0",
    priceIncludesVat: false,
    inputVatRecoverable: false,
    vatInvoiceNumber: "",
    vatInvoiceDate: new Date().toISOString().slice(0, 10),
    updateSupplierPrice: false,
    receivedAt: new Date().toISOString().slice(0, 10),
    expiresAt: "",
    status: "available",
    notes: "",
  });
  const [packCount, setPackCount] = useState("");
  const [packSize, setPackSize] = useState("");
  const [entryMode, setEntryMode] = useState<"pack" | "kg">("pack");
  const loadMaterials = async () => {
    try {
      const [materialData, supplierData, purchaseOrderData] = await Promise.all([getRawMaterials(), getSuppliers(), api.get<{ data: OpenPurchaseOrder[] }>("/purchase-orders")]);
      setMaterials(materialData);
      setSuppliers(supplierData);
      setPurchaseOrders((purchaseOrderData.data.data || []).filter((order) => ["approved", "partially_received"].includes(order.status)));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load raw materials.",
      );
    }
  };
  const loadLots = async (id = materialId) => {
    setLoading(true);
    try {
      const response = await api.get<{ data: Lot[] }>(
        id ? `/raw-materials/${id}/lots` : "/raw-materials/lots",
      );
      setLots(response.data.data || []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load material lots.",
      );
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void loadMaterials();
    setLoading(false);
  }, []);
  useEffect(() => {
    void loadLots();
  }, [materialId]);
  useEffect(() => {
    if (!purchaseOrderId || !purchaseOrders.length) return;
    const order = purchaseOrders.find((item) => item._id === purchaseOrderId);
    if (!order) { setPurchaseReceiptLines([]); return; }
    const supplier = typeof order.supplier === "string" ? order.supplier : order.supplier._id;
    setMaterialId("");
    setPurchaseReceiptLines(receiptLinesForOrder(order));
    const firstLine = order.items[0];
    const vatApplies = firstLine?.vatTreatment === "standard" && Number(firstLine?.vatRate ?? 18) > 0;
    setForm((previous) => ({ ...previous, supplier, ...vatSettings(vatApplies) }));
    setOpen(true);
  }, [purchaseOrderId, purchaseOrders]);
  const selectedPurchaseOrder = purchaseOrders.find((order) => order._id === purchaseOrderId);
  const selectedMaterial = materials.find((item) => item._id === materialId);
  const stockUnit = selectedMaterial?.unit || "kg";
  const purchaseUnit = selectedMaterial?.purchaseUnit || stockUnit;
  const purchaseToStockFactor = purchaseUnit.toLowerCase() === stockUnit.toLowerCase() ? 1 : Number(selectedMaterial?.purchaseToStockFactor || 0);
  const materialPackSizes = selectedMaterial?.unit === "kg" && purchaseUnit.toLowerCase() === stockUnit.toLowerCase() ? selectedMaterial.packSizes || [] : [];
  const receivesByPack = materialPackSizes.length > 0 && entryMode === "pack";
  const selectedPackSize = Number(packSize || materialPackSizes[0] || 0);
  const purchaseVatRate = form.vatTreatment === "standard" ? Math.min(100, Math.max(0, Number(form.vatRate) || 18)) : 0;
  const vatApplies = form.vatTreatment === "standard" && purchaseVatRate > 0;
  const setPurchaseVatApplies = (applies: boolean) => setForm((previous) => ({
    ...previous,
    ...vatSettings(applies),
    vatInvoiceNumber: applies ? previous.vatInvoiceNumber : "",
  }));
  const purchaseReceiptTotals = useMemo(() => {
    const receiptLines = selectedPurchaseOrder
      ? purchaseReceiptLines.map((line) => ({ quantity: Number(line.receivedQuantity.replaceAll(",", "")) || 0, price: Number(line.unitCost.replaceAll(",", "")) || 0 }))
      : [{ quantity: receivesByPack ? Number(packCount || 0) * selectedPackSize : Number(form.receivedQuantity.replaceAll(",", "")) || 0, price: Number(form.unitCost.replaceAll(",", "")) || 0 }];
    return receiptLines.reduce((totals, line) => {
      if (line.quantity <= 0 || line.price < 0) return totals;
      const gross = line.quantity * line.price * (form.priceIncludesVat || purchaseVatRate === 0 ? 1 : 1 + purchaseVatRate / 100);
      const net = form.priceIncludesVat && purchaseVatRate > 0 ? gross / (1 + purchaseVatRate / 100) : line.quantity * line.price;
      const vat = Math.max(0, gross - net);
      totals.net += net;
      totals.vat += vat;
      totals.payable += gross;
      totals.inventoryCost += form.inputVatRecoverable ? net : gross;
      return totals;
    }, { net: 0, vat: 0, payable: 0, inventoryCost: 0 });
  }, [selectedPurchaseOrder, purchaseReceiptLines, receivesByPack, packCount, selectedPackSize, form, purchaseVatRate]);
  useEffect(() => { setPackSize(materialPackSizes.length ? String(materialPackSizes[0]) : ""); setPackCount(""); setEntryMode(materialPackSizes.length ? "pack" : "kg"); }, [materialId]);
  const selectPurchaseOrder = (id: string) => {
    setPurchaseOrderId(id);
    const order = purchaseOrders.find((item) => item._id === id);
    if (!order) { setPurchaseReceiptLines([]); setForm((previous) => ({ ...previous, ...vatSettings(false) })); return; }
    const supplier = typeof order.supplier === "string" ? order.supplier : order.supplier._id;
    setMaterialId("");
    setPurchaseReceiptLines(receiptLinesForOrder(order));
    const firstLine = order.items[0];
    const vatApplies = firstLine?.vatTreatment === "standard" && Number(firstLine?.vatRate ?? 18) > 0;
    setForm((previous) => ({ ...previous, supplier, receivedQuantity: "", ...vatSettings(vatApplies) }));
  };
  const setReceiptMode = (index: number, receiveByPack: boolean) => setPurchaseReceiptLines((current) => current.map((line, position) => {
    if (position !== index) return line;
    const size = line.packSize || line.packSizes[0] || 0;
    const quantity = Number(line.receivedQuantity.replaceAll(",", "")) || 0;
    return { ...line, receiveByPack, packSize: size, receivedQuantity: receiveByPack && size > 0 && quantity > 0 && !Number.isInteger(quantity / size) ? "" : line.receivedQuantity };
  }));
  const setReceiptPackSize = (index: number, size: number) => setPurchaseReceiptLines((current) => current.map((line, position) => {
    if (position !== index) return line;
    const quantity = Number(line.receivedQuantity.replaceAll(",", "")) || 0;
    return { ...line, packSize: size, receivedQuantity: quantity > 0 && !Number.isInteger(quantity / size) ? "" : line.receivedQuantity };
  }));
  const setReceiptQuantity = (index: number, value: string) => setPurchaseReceiptLines((current) => current.map((line, position) => {
    if (position !== index) return line;
    const baseQuantity = value ? Number(value) * (line.receiveByPack ? line.packSize : 1) : "";
    return { ...line, receivedQuantity: String(baseQuantity) };
  }));
  const summary = useMemo(() => {
    const now = new Date();
    const thirtyDays = new Date(now); thirtyDays.setDate(now.getDate() + 30);
    return {
      available: lots.filter((lot) => lot.status === "available").reduce((sum, lot) => sum + Number(lot.availableQuantity || 0), 0),
      quarantined: lots.filter((lot) => lot.status === "quarantined").length,
      expiring: lots.filter((lot) => lot.expiresAt && new Date(lot.expiresAt) >= now && new Date(lot.expiresAt) <= thirtyDays).length,
      expired: lots.filter((lot) => lot.status === "expired" || (lot.expiresAt && new Date(lot.expiresAt) < now)).length,
    };
  }, [lots]);
  const visibleLots = useMemo(() => lots.filter((lot) => {
    const matchesStatus = statusFilter === "all" || (statusFilter === "attention" ? lot.status === "quarantined" || lot.status === "expired" || (lot.expiresAt && new Date(lot.expiresAt) < new Date()) : lot.status === statusFilter);
    const search = query.trim().toLowerCase();
    const matchesSearch = !search || [lot.grnNumber, lot.lotNumber, lot.rawMaterial?.name, lot.rawMaterial?.code, lot.supplier?.name].some((value) => String(value || "").toLowerCase().includes(search));
    return matchesStatus && matchesSearch;
  }), [lots, query, statusFilter]);
  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (form.vatTreatment === "standard" && purchaseVatRate > 0 && !form.vatInvoiceNumber.trim()) return setError("Enter the supplier VAT/EBM invoice number to record and recover input VAT.");
    if (purchaseOrderId) {
      const lines = purchaseReceiptLines.filter((line) => Number(line.receivedQuantity.replaceAll(",", "")) > 0);
      if (!form.supplier) return setError("Select the supplier that delivered this purchase order.");
      if (!lines.length) return setError("Enter a received quantity for at least one raw material.");
      if (lines.some((line) => Number(line.unitCost.replaceAll(",", "")) <= 0 || !Number.isFinite(Number(line.unitCost.replaceAll(",", ""))))) return setError("Enter the actual unit price for every received material.");
      if (lines.some((line) => line.conversionFactor <= 0)) return setError("Set the verified purchase-to-stock conversion on each material before receiving it.");
      if (lines.some((line) => line.receiveByPack && (!line.packSize || !Number.isInteger(Number(line.receivedQuantity.replaceAll(",", "")) / line.packSize)))) return setError("Enter a whole number of packs for each line received by pack.");
      const confirmed = await confirm({ title: "Post purchase-order delivery", description: `Post ${lines.length} received material${lines.length === 1 ? "" : "s"} against ${selectedPurchaseOrder?.poNumber}? Entered prices are ${form.vatTreatment === "standard" ? "VAT inclusive" : "without VAT"}. Supplier due: ${purchaseReceiptTotals.payable.toLocaleString("en-RW", { maximumFractionDigits: 2 })} RWF; input VAT: ${purchaseReceiptTotals.vat.toLocaleString("en-RW", { maximumFractionDigits: 2 })} RWF; inventory cost: ${purchaseReceiptTotals.inventoryCost.toLocaleString("en-RW", { maximumFractionDigits: 2 })} RWF.`, confirmLabel: "Post delivery", tone: "warning" });
      if (!confirmed) return;
      try {
        for (const line of lines) await api.post(`/raw-materials/${line.rawMaterial}/lots`, { ...form, purchaseOrder: purchaseOrderId, purchaseUnit: line.unit, receivedQuantity: line.receivedQuantity.replaceAll(",", ""), receivedPackQuantity: line.receiveByPack ? Number(line.receivedQuantity.replaceAll(",", "")) / line.packSize : undefined, receivedPackSize: line.receiveByPack ? line.packSize : undefined, unitCost: line.unitCost.replaceAll(",", "") || "0", lotNumber: line.lotNumber || undefined, expiresAt: form.expiresAt || undefined });
        setOpen(false); setPurchaseOrderId(""); setPurchaseReceiptLines([]); setForm({ supplier: "", lotNumber: "", receivedQuantity: "", unitCost: "0", ...vatSettings(false), vatInvoiceNumber: "", vatInvoiceDate: new Date().toISOString().slice(0, 10), updateSupplierPrice: false, receivedAt: new Date().toISOString().slice(0, 10), expiresAt: "", status: "available", notes: "" });
        await Promise.all([loadLots(), loadMaterials()]);
      } catch (err) { setError(err instanceof Error ? err.message : "Unable to post the purchase-order delivery."); }
      return;
    }
    if (!materialId) return setError("Select a raw material first.");
    if (!(Number(form.unitCost.replaceAll(",", "")) > 0)) return setError("Enter the actual full supplier price per unit from the invoice.");
    if (purchaseToStockFactor <= 0) return setError(`Enter a verified conversion in material setup: how many ${stockUnit} are in one ${purchaseUnit}.`);
    const receivedQuantity = receivesByPack ? Number(packCount) * selectedPackSize : Number(form.receivedQuantity.replaceAll(",", ""));
    if (!Number.isFinite(receivedQuantity) || receivedQuantity <= 0) return setError(receivesByPack ? "Enter a valid number of packs." : "Enter a valid received quantity.");
    if (receivesByPack && !Number.isInteger(Number(packCount))) return setError("Enter a whole number of packs.");
    const stockQuantity = Number((receivedQuantity * purchaseToStockFactor).toFixed(3));
    const confirmationDescription = receivesByPack
      ? `Receive ${packCount} pack(s) of ${selectedMaterial?.name || "this material"} (${receivedQuantity.toLocaleString()} ${purchaseUnit}).`
      : `Receive ${receivedQuantity.toLocaleString()} ${purchaseUnit} of ${selectedMaterial?.name || "this material"}.`;
    const conversionDescription = purchaseUnit.toLowerCase() === stockUnit.toLowerCase() ? "" : ` This posts ${stockQuantity.toLocaleString()} ${stockUnit} to production stock.`;
    const confirmed = await confirm({ title: "Post goods receipt", description: `${confirmationDescription}${conversionDescription} Entered price is ${form.vatTreatment === "standard" ? "VAT inclusive" : "without VAT"}. Supplier due: ${purchaseReceiptTotals.payable.toLocaleString("en-RW", { maximumFractionDigits: 2 })} RWF; input VAT: ${purchaseReceiptTotals.vat.toLocaleString("en-RW", { maximumFractionDigits: 2 })} RWF; inventory cost: ${purchaseReceiptTotals.inventoryCost.toLocaleString("en-RW", { maximumFractionDigits: 2 })} RWF.`, confirmLabel: "Post receipt", tone: "warning" });
    if (!confirmed) return;
    try {
      await api.post(`/raw-materials/${materialId}/lots`, {
        ...form,
        purchaseOrder: purchaseOrderId || undefined,
        purchaseUnit,
        receivedQuantity: String(receivedQuantity),
        receivedPackQuantity: receivesByPack ? Number(packCount) : undefined,
        receivedPackSize: receivesByPack ? selectedPackSize : undefined,
        unitCost: form.unitCost.replaceAll(",", ""),
        expiresAt: form.expiresAt || undefined,
        lotNumber: form.lotNumber || undefined,
      });
      setOpen(false);
      setPurchaseOrderId("");
      setForm({
        supplier: "",
        lotNumber: "",
        receivedQuantity: "",
        unitCost: "0",
        ...vatSettings(false),
        vatInvoiceNumber: "",
        vatInvoiceDate: new Date().toISOString().slice(0, 10),
        updateSupplierPrice: false,
        receivedAt: new Date().toISOString().slice(0, 10),
        expiresAt: "",
        status: "available",
        notes: "",
      });
      await loadLots();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to receive lot.");
    }
  };
  const release = async (lot: Lot) => {
    const rawMaterialId = materialId || lot.rawMaterial?._id;
    if (!rawMaterialId || !await confirm({ title: "Release material lot", description: `Release ${lot.lotNumber} to available stock after quality approval?`, confirmLabel: "Release to stock", tone: "warning" })) return;
    try {
      await api.patch(`/raw-materials/${rawMaterialId}/lots/${lot._id}/release`);
      await loadLots();
      window.dispatchEvent(new Event("cana:stock-updated"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not release this lot.");
    }
  };
  const openTrace = async (lot: Lot) => {
    try {
      setTraceLoading(true);
      setError("");
      const response = await api.get<{ data: LotTrace }>(`/raw-materials/lots/${lot._id}/trace`);
      setTrace(response.data.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load lot trace.");
    } finally {
      setTraceLoading(false);
    }
  };
  const printReceipt = (lot: Lot) => {
    const material = materials.find((item) => item._id === materialId);
    printCanaDocument({
      title: "Goods Received Note",
      reference: lot.grnNumber || `GRN-${lot.lotNumber}`,
      status: lot.status === "available" ? "Received and available" : "Received — quality hold",
      details: [
        { label: "Raw material", value: lot.rawMaterial ? `${lot.rawMaterial.name || material?.name || "Raw material"} · ${lot.rawMaterial.code || material?.code || ""}` : material?.name },
        { label: "Supplier lot / batch", value: lot.lotNumber },
        { label: "Supplier", value: lot.supplier?.name },
        { label: "Received quantity", value: `${lot.receivedQuantity} ${lot.unit}` },
        ...(lot.receivedPackQuantity && lot.receivedPackSize ? [{ label: "Received packs", value: `${lot.receivedPackQuantity} × ${lot.receivedPackSize} ${lot.unit}` }] : []),
        { label: `Inventory cost / ${lot.unit}`, value: `${Number(lot.unitCost || 0).toLocaleString("en-RW", { maximumFractionDigits: 2 })} RWF` },
        { label: "Supplier amount due", value: `${Number(lot.supplierPayableAmount ?? Number(lot.receivedQuantity || 0) * Number(lot.unitCost || 0)).toLocaleString("en-RW", { maximumFractionDigits: 2 })} RWF` },
        { label: `VAT charged · ${Number(lot.vatRate ?? 0)}%`, value: `${Number(lot.vatAmount || 0).toLocaleString("en-RW", { maximumFractionDigits: 2 })} RWF` },
        { label: "Recoverable input VAT", value: `${Number(lot.recoverableVatAmount || 0).toLocaleString("en-RW", { maximumFractionDigits: 2 })} RWF` },
        ...(lot.vatInvoiceNumber ? [{ label: "Supplier VAT invoice", value: lot.vatInvoiceNumber }] : []),
        ...(lot.receivedPurchaseQuantity !== undefined && lot.purchaseUnit ? [{ label: "Purchased quantity", value: `${lot.receivedPurchaseQuantity} ${lot.purchaseUnit}` }] : []),
        { label: "Available quantity", value: `${lot.availableQuantity} ${lot.unit}` },
        { label: "Received on", value: new Date(lot.receivedAt).toLocaleDateString("en-RW") },
        { label: "Expiry date", value: lot.expiresAt ? new Date(lot.expiresAt).toLocaleDateString("en-RW") : "Not specified" },
      ],
      notes: lot.notes,
    });
  };
  return (
    <div className="mx-auto max-w-7xl space-y-4 pb-6">
      <header className="flex flex-col justify-between gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
        <div className="flex gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-50 text-red-600">
            <Layers size={21} />
          </div>
          <div>
            <p className="cana-section-kicker">Procurement / inventory</p>
            <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-slate-950">Material lots & traceability</h1>
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setOpen(true)}
            disabled={!materialId && !purchaseOrderId}
            className="inline-flex items-center gap-2 rounded-xl bg-red-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus size={16} />
            Record delivery
          </button>
          <button
            onClick={() => void loadLots()}
            className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold"
          >
            <RefreshCw size={16} />
            Refresh
          </button>
        </div>
      </header>
      <section className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-xs font-bold uppercase tracking-wide text-slate-500">Raw material
            <select value={materialId} onChange={(event) => setMaterialId(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800">
              <option value="">All materials</option>{materials.map((material) => <option key={material._id} value={material._id}>{material.name} · {material.code}</option>)}
            </select>
          </label>
          <label className="text-xs font-bold uppercase tracking-wide text-slate-500">Lot status
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800">
              <option value="all">All statuses</option><option value="available">Available</option><option value="quarantined">Quality hold</option><option value="attention">Needs attention</option><option value="expired">Expired</option>
            </select>
          </label>
          <label className="relative text-xs font-bold uppercase tracking-wide text-slate-500">Find a receipt
            <Search className="absolute bottom-3 left-3 text-slate-400" size={16} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="GRN, lot, supplier" className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm font-medium normal-case text-slate-800 placeholder:font-normal" />
          </label>
        </div>
        <div className="flex items-center rounded-2xl border border-slate-200 bg-white px-4 text-sm text-slate-600 shadow-sm"><PackageCheck size={17} className="mr-2 text-red-700" />{visibleLots.length} receipt{visibleLots.length === 1 ? "" : "s"} shown</div>
      </section>
      {error && (
        <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>
      )}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><LotMetric label="Available in lots" value={materialId ? `${summary.available.toLocaleString()} ${materials.find((item) => item._id === materialId)?.unit || ""}` : `${lots.filter((lot) => lot.status === "available").length} lots`} /><LotMetric label="Quality hold" value={String(summary.quarantined)} tone="amber" /><LotMetric label="Expiring in 30 days" value={String(summary.expiring)} tone="orange" /><LotMetric label="Expired / blocked" value={String(summary.expired)} tone="red" /></section>
      {open && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/45 p-3 backdrop-blur-sm sm:p-6"><form
          onSubmit={create}
          className="mx-auto my-4 grid max-w-5xl gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl md:grid-cols-2"
        >
          <div className="flex items-center justify-between md:col-span-2">
            <div>
              <h2 className="font-bold">Record physical delivery</h2>
              <p className="mt-1 text-sm text-slate-500">Record the quantities and actual prices delivered today.</p>
            </div>
            <button type="button" onClick={() => setOpen(false)}>
              <X size={18} />
            </button>
          </div>
          <label className="text-sm font-semibold text-gray-700 md:col-span-2">Purchase order (optional)
            <select value={purchaseOrderId} onChange={(event) => selectPurchaseOrder(event.target.value)} className="mt-1 block w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm">
              <option value="">Direct delivery — no purchase order</option>
              {purchaseOrders.map((order) => <option key={order._id} value={order._id}>{order.poNumber} · {typeof order.supplier === "string" ? "Supplier" : order.supplier.name}</option>)}
            </select>
          </label>
          {selectedPurchaseOrder && <p className="rounded-xl bg-slate-100 px-3 py-2 text-sm text-slate-600 md:col-span-2">{selectedPurchaseOrder.poNumber} · enter the delivered quantity and the full actual price from the supplier invoice. The VAT choice below applies to all lines received here.</p>}
          {selectedPurchaseOrder && <div className="hidden overflow-x-auto rounded-xl border border-slate-200 md:col-span-2 md:block">
            <table className="min-w-[1120px] w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2">Material</th><th className="px-3 py-2 text-right">Ordered</th><th className="px-3 py-2">Receive as</th><th className="px-3 py-2">Received now</th><th className="px-3 py-2">Stock posted</th><th className="px-3 py-2">{vatApplies ? "Full price incl. VAT / unit" : "Price without VAT / unit"}</th><th className="px-3 py-2">Supplier lot</th></tr></thead><tbody className="divide-y divide-slate-100">{purchaseReceiptLines.map((line, index) => { const entered = Number(line.receivedQuantity.replaceAll(",", "")) || 0; const displayQuantity = line.receiveByPack && line.packSize > 0 ? entered / line.packSize : entered; const stockQuantity = Number((entered * line.conversionFactor).toFixed(3)); return <tr key={line.rawMaterial}><td className="px-3 py-2"><p className="font-bold text-slate-900">{line.name}</p><p className="text-xs text-slate-500">{line.code || "—"}</p></td><td className="px-3 py-2 text-right font-semibold">{line.orderedQuantity.toLocaleString()} {line.unit}</td><td className="px-3 py-2">{line.packSizes.length > 0 ? <select value={line.receiveByPack ? "pack" : "unit"} onChange={(event) => setPurchaseReceiptLines((current) => current.map((item, position) => { if (position !== index) return item; const usePacks = event.target.value === "pack"; const size = item.packSize || item.packSizes[0]; const quantity = Number(item.receivedQuantity.replaceAll(",", "")) || 0; return { ...item, receiveByPack: usePacks, packSize: size, receivedQuantity: usePacks && size > 0 && quantity > 0 && !Number.isInteger(quantity / size) ? "" : item.receivedQuantity }; }))} className="h-9 w-24 rounded-lg border border-slate-200 bg-white px-2 text-xs"><option value="unit">{line.unit}</option><option value="pack">Pack</option></select> : <span className="text-xs font-semibold text-slate-700">{line.unit}</span>}{line.receiveByPack && line.packSizes.length > 1 && <select aria-label={`${line.name} pack size`} value={line.packSize} onChange={(event) => setPurchaseReceiptLines((current) => current.map((item, position) => { if (position !== index) return item; const size = Number(event.target.value); const quantity = Number(item.receivedQuantity.replaceAll(",", "")) || 0; return { ...item, packSize: size, receivedQuantity: quantity > 0 && !Number.isInteger(quantity / size) ? "" : item.receivedQuantity }; }))} className="mt-1 h-8 w-24 rounded-lg border border-slate-200 bg-white px-2 text-xs">{line.packSizes.map((size) => <option key={size} value={size}>{size} {line.stockUnit}</option>)}</select>}</td><td className="px-3 py-2"><div className="flex items-center gap-1"><input type="number" min="0" step={line.receiveByPack ? "1" : "any"} value={line.receiveByPack ? (displayQuantity ? String(displayQuantity) : "") : line.receivedQuantity} onChange={(event) => { const value = event.target.value; const baseQuantity = value ? Number(value) * (line.receiveByPack ? line.packSize : 1) : ""; setPurchaseReceiptLines((current) => current.map((item, position) => position === index ? { ...item, receivedQuantity: String(baseQuantity) } : item)); }} placeholder="0" className="h-9 w-24 rounded-lg border border-slate-200 px-2 text-sm" /><span className="whitespace-nowrap text-xs text-slate-500">{line.receiveByPack ? "packs" : line.unit}</span></div></td><td className="px-3 py-2 text-xs font-semibold text-slate-700">{line.conversionFactor > 0 ? `${stockQuantity.toLocaleString()} ${line.stockUnit}${line.receiveByPack && displayQuantity > 0 ? ` · ${displayQuantity} × ${line.packSize} ${line.stockUnit}` : ""}` : "Set conversion"}</td><td className="px-3 py-2"><input value={line.unitCost} onChange={(event) => setPurchaseReceiptLines((current) => current.map((item, position) => position === index ? { ...item, unitCost: event.target.value } : item))} inputMode="decimal" placeholder={`RWF / ${line.unit}`} className="h-9 w-28 rounded-lg border border-slate-200 px-2 text-sm" /><span className="block text-[10px] text-slate-400">per {line.unit}</span></td><td className="px-3 py-2"><input value={line.lotNumber} onChange={(event) => setPurchaseReceiptLines((current) => current.map((item, position) => position === index ? { ...item, lotNumber: event.target.value } : item))} placeholder="Optional" className="h-9 w-28 rounded-lg border border-slate-200 px-2 text-sm" /></td></tr>; })}</tbody></table>
          </div>}
          {selectedPurchaseOrder && <div className="space-y-3 md:hidden md:col-span-2">
            {purchaseReceiptLines.map((line, index) => {
              const entered = Number(line.receivedQuantity.replaceAll(",", "")) || 0;
              const displayQuantity = line.receiveByPack && line.packSize > 0 ? entered / line.packSize : entered;
              const stockQuantity = Number((entered * line.conversionFactor).toFixed(3));
              return <article key={line.rawMaterial} className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="flex items-start justify-between gap-3"><div><p className="font-bold text-slate-900">{line.name}</p><p className="text-xs text-slate-500">{line.code || "—"} · Ordered {line.orderedQuantity.toLocaleString()} {line.unit}</p></div><span className="rounded-lg bg-slate-50 px-2 py-1 text-[10px] font-bold text-slate-600">{line.stockUnit} stock</span></div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <label className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Receive as
                    <select value={line.receiveByPack ? "pack" : "unit"} onChange={(event) => setReceiptMode(index, event.target.value === "pack")} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs">{line.packSizes.length > 0 && <option value="pack">Pack</option>}<option value="unit">{line.unit}</option></select>
                  </label>
                  {line.receiveByPack && line.packSizes.length > 1 && <label className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Pack size
                    <select value={line.packSize} onChange={(event) => setReceiptPackSize(index, Number(event.target.value))} className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs">{line.packSizes.map((size) => <option key={size} value={size}>{size} {line.stockUnit}</option>)}</select>
                  </label>}
                </div>
                <label className="mt-2 block text-[10px] font-bold uppercase tracking-wide text-slate-500">Received now ({line.receiveByPack ? "packs" : line.unit})
                  <input type="number" min="0" step={line.receiveByPack ? "1" : "any"} value={line.receiveByPack ? (displayQuantity ? String(displayQuantity) : "") : line.receivedQuantity} onChange={(event) => setReceiptQuantity(index, event.target.value)} placeholder="0" className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-semibold" />
                </label>
                <p className="mt-2 text-xs font-semibold text-slate-700">Stock posted: {stockQuantity.toLocaleString()} {line.stockUnit}{line.receiveByPack && displayQuantity > 0 ? ` · ${displayQuantity} × ${line.packSize} ${line.stockUnit}` : ""}</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <label className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{vatApplies ? "Full price incl. VAT" : "Price without VAT"} / {line.unit}<input value={line.unitCost} onChange={(event) => setPurchaseReceiptLines((current) => current.map((item, position) => position === index ? { ...item, unitCost: event.target.value } : item))} inputMode="decimal" placeholder="RWF" className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2 text-xs" /></label>
                  <label className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Supplier lot<input value={line.lotNumber} onChange={(event) => setPurchaseReceiptLines((current) => current.map((item, position) => position === index ? { ...item, lotNumber: event.target.value } : item))} placeholder="Optional" className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2 text-xs" /></label>
                </div>
              </article>;
            })}
          </div>}
          <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 md:col-span-2 md:grid-cols-4">
            <fieldset className="md:col-span-2">
              <legend className="text-xs font-bold uppercase tracking-wide text-slate-500">Does VAT apply to this purchase?</legend>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <label className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-semibold ${vatApplies ? "border-red-300 bg-red-50 text-red-800" : "border-slate-200 bg-white text-slate-600"}`}>
                  <input type="radio" name="purchase-vat-applies" checked={vatApplies} onChange={() => setPurchaseVatApplies(true)} className="accent-red-700" />
                  Yes · 18%
                </label>
                <label className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-semibold ${!vatApplies ? "border-slate-400 bg-white text-slate-900" : "border-slate-200 bg-white text-slate-600"}`}>
                  <input type="radio" name="purchase-vat-applies" checked={!vatApplies} onChange={() => setPurchaseVatApplies(false)} className="accent-red-700" />
                  No VAT
                </label>
              </div>
              <p className="mt-1.5 text-[11px] font-medium normal-case text-slate-500">When VAT applies, enter the full price including VAT. The system records input VAT and costs the material before VAT.</p>
            </fieldset>
            {vatApplies && <>
              <label className="text-xs font-bold uppercase tracking-wide text-slate-500">Supplier VAT / EBM invoice · required
                <input required value={form.vatInvoiceNumber} onChange={(event) => setForm({ ...form, vatInvoiceNumber: event.target.value })} placeholder="Invoice number" className="mt-1 block h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium normal-case text-slate-800" />
              </label>
              <label className="text-xs font-bold uppercase tracking-wide text-slate-500">VAT invoice date
                <input type="date" value={form.vatInvoiceDate} onChange={(event) => setForm({ ...form, vatInvoiceDate: event.target.value })} className="mt-1 block h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium normal-case text-slate-800" />
              </label>
            </>}
            <div className="grid grid-cols-2 gap-2 border-t border-slate-200 pt-3 text-xs md:col-span-4 md:grid-cols-4">
              <VatPreview label="Material value before VAT" value={purchaseReceiptTotals.net} />
              <VatPreview label="Input VAT recorded" value={purchaseReceiptTotals.vat} />
              <VatPreview label="Supplier amount due" value={purchaseReceiptTotals.payable} />
              <VatPreview label="Inventory cost before VAT" value={purchaseReceiptTotals.inventoryCost} />
            </div>
          </div>
          {!selectedPurchaseOrder && <input
            value={form.lotNumber}
            onChange={(event) =>
            setForm({ ...form, lotNumber: event.target.value })
            }
            placeholder="Supplier lot number (optional)"
            className="rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm"
          />}
          <select required disabled={Boolean(selectedPurchaseOrder)} value={form.supplier} onChange={(event) => setForm({ ...form, supplier: event.target.value })} className="rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm disabled:bg-slate-50 disabled:text-slate-500">
            <option value="">Select supplier that delivered this lot</option>
            {suppliers.map((supplier) => <option key={supplier._id} value={supplier._id}>{supplier.name} · {supplier.code}</option>)}
          </select>
          {!selectedPurchaseOrder && materialPackSizes.length > 0 && <label className="text-sm font-semibold text-gray-700">Receive by
            <select value={entryMode} onChange={(event) => setEntryMode(event.target.value as "pack" | "kg")} className="mt-1 block w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm"><option value="pack">Number of packs</option><option value="kg">Kilograms</option></select>
          </label>}
          {!selectedPurchaseOrder && receivesByPack && <label className="text-sm font-semibold text-gray-700">Package size
            <select value={packSize} onChange={(event) => setPackSize(event.target.value)} className="mt-1 block w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm">{materialPackSizes.map((size) => <option key={size} value={size}>{size.toLocaleString()} kg per pack</option>)}</select>
          </label>}
          {!selectedPurchaseOrder && <label className="text-sm font-semibold text-gray-700">
            {receivesByPack ? "Packs received" : `Received quantity (${purchaseUnit})`}
            <input
              required={!selectedPurchaseOrder}
              type="text"
              inputMode="decimal"
              value={receivesByPack ? packCount : form.receivedQuantity}
              onChange={(event) =>
                receivesByPack ? setPackCount(event.target.value) : setForm({ ...form, receivedQuantity: event.target.value })
              }
              placeholder={receivesByPack ? "Example: 10" : "Example: 10000"}
              className="mt-1 block w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm"
            />
            {receivesByPack && <span className="mt-1 block text-xs font-normal text-slate-500">Will receive {((Number(packCount) || 0) * selectedPackSize).toLocaleString()} {stockUnit}.</span>}
            {!receivesByPack && purchaseUnit.toLowerCase() !== stockUnit.toLowerCase() && purchaseToStockFactor > 0 && <span className="mt-1 block text-xs font-normal text-slate-500">Will post {((Number(form.receivedQuantity.replaceAll(",", "")) || 0) * purchaseToStockFactor).toLocaleString()} {stockUnit} to inventory.</span>}
          </label>}
          {!selectedPurchaseOrder && <label className="text-sm font-semibold text-gray-700">{vatApplies ? "Full supplier price incl. VAT" : "Supplier price without VAT"} / unit (RWF / {purchaseUnit})
            <input required type="text" inputMode="decimal" value={form.unitCost === "0" ? "" : form.unitCost} onChange={(event) => setForm({ ...form, unitCost: event.target.value || "0" })} placeholder={vatApplies ? "Example: 11,800 incl. VAT" : "Enter invoice price"} className="mt-1 block w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm" />
          </label>}
          <select
            value={form.status}
            onChange={(event) =>
              setForm({ ...form, status: event.target.value })
            }
            className="rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm"
          >
            <option value="available">Available</option>
            <option value="quarantined">
              Quarantined (does not add stock)
            </option>
          </select>
          <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-700 md:col-span-2"><input type="checkbox" checked={form.updateSupplierPrice} onChange={(event) => setForm({ ...form, updateSupplierPrice: event.target.checked })} className="h-4 w-4 accent-red-700" />{selectedPurchaseOrder ? "Use these received prices as the supplier reference prices for future purchase orders." : "Use this actual price as the supplier reference price for future purchase orders."}</label>
          <label className="text-sm text-gray-600">
            Received date
            <input
              type="date"
              value={form.receivedAt}
              onChange={(event) =>
                setForm({ ...form, receivedAt: event.target.value })
              }
              className="mt-1 block w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm"
            />
          </label>
          <label className="text-sm text-gray-600">
            Expiry date (optional)
            <input
              type="date"
              value={form.expiresAt}
              onChange={(event) =>
                setForm({ ...form, expiresAt: event.target.value })
              }
              className="mt-1 block w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm"
            />
          </label>
          <input
            value={form.notes}
            onChange={(event) =>
              setForm({ ...form, notes: event.target.value })
            }
            placeholder="Receiving / quality notes"
            className="rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm md:col-span-2"
          />
          <button className="rounded-xl bg-red-700 px-4 py-3 text-sm font-bold text-white transition hover:bg-red-800 md:col-span-2">
            Confirm delivery & post stock
          </button>
        </form></div>
      )}
      {trace && <LotTraceModal trace={trace} onClose={() => setTrace(null)} />}
      <div className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm md:block">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
            <tr>
              <th className="px-5 py-3">GRN / supplier lot</th>
              <th className="px-5 py-3">Received</th>
              <th className="px-5 py-3">Available</th>
              <th className="px-5 py-3">Expiry</th>
              <th className="px-5 py-3">Status</th>
              <th className="px-5 py-3 text-right">Document</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-gray-500">
                  Loading goods received notes.
                </td>
              </tr>
            ) : (
              visibleLots.map((lot) => (
                <tr key={lot._id}>
                  <td className="px-5 py-4">
                    <p className="font-semibold">{lot.grnNumber || "Legacy receipt"}</p>
                    <p className="text-xs text-gray-500">
                      {lot.supplier?.name} · Lot {lot.lotNumber}
                    </p>
                    <p className="text-xs text-slate-500">{lot.rawMaterial?.name || "Raw material"} · {lot.rawMaterial?.code || "—"}</p>
                  </td>
                  <td className="px-5 py-4">
                    {lot.receivedQuantity} {lot.unit}
                    {lot.receivedPurchaseQuantity !== undefined && lot.purchaseUnit && lot.purchaseUnit.toLowerCase() !== lot.unit.toLowerCase() && <span className="mt-0.5 block text-xs text-slate-500">Purchased {lot.receivedPurchaseQuantity} {lot.purchaseUnit}</span>}
                    {receivedPackLabel(lot) && <span className="mt-0.5 block text-xs text-slate-500">{receivedPackLabel(lot)}</span>}
                    <span className="block text-xs text-gray-500">
                      {new Date(lot.receivedAt).toLocaleDateString()}
                    </span>
                    <span className="mt-1 block text-[10px] font-semibold text-slate-600">Inventory {Number(lot.unitCost || 0).toLocaleString("en-RW", { maximumFractionDigits: 2 })} RWF/{lot.unit}</span>
                  </td>
                  <td className="px-5 py-4 font-semibold">
                    {lot.availableQuantity} {lot.unit}
                    {packEquivalent(Number(lot.availableQuantity), lot.unit, lot.rawMaterial?.packSizes) && <span className="mt-0.5 block text-xs font-normal text-slate-500">{packEquivalent(Number(lot.availableQuantity), lot.unit, lot.rawMaterial?.packSizes)}</span>}
                  </td>
                  <td className="px-5 py-4">
                    {lot.expiresAt ? (
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock size={14} />
                        {new Date(lot.expiresAt).toLocaleDateString()}
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-5 py-4">
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyle[lot.status] || "bg-gray-100 text-gray-600"}`}
                    >
                      {lot.status}
                    </span>
                  </td>
                  <td className="px-5 py-4 text-right"><div className="flex justify-end gap-2">{lot.status === "quarantined" && <button type="button" onClick={() => void release(lot)} className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800">Release to stock</button>}<button type="button" onClick={() => void openTrace(lot)} disabled={traceLoading} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-400"><GitBranch size={13} />Trace</button><button type="button" onClick={() => printReceipt(lot)} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:border-gray-400"><Printer size={13} />Receipt</button></div></td>
                </tr>
              ))
            )}
            {!loading && visibleLots.length === 0 && (
              <tr>
                <td colSpan={6} className="p-8 text-center text-gray-500">
                  No goods received notes match this view yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="space-y-3 md:hidden">{loading ? <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading goods received notes.</p> : visibleLots.map((lot) => <article key={lot._id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-start justify-between gap-3"><div><p className="font-extrabold text-slate-950">{lot.grnNumber || "Legacy receipt"}</p><p className="mt-1 text-xs text-slate-500">{lot.rawMaterial?.name || "Raw material"} · {lot.rawMaterial?.code || "—"}</p></div><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${statusStyle[lot.status] || "bg-slate-100 text-slate-600"}`}>{lot.status}</span></div><div className="mt-3 grid grid-cols-2 gap-3 border-y border-slate-100 py-3 text-sm"><div><p className="text-xs text-slate-500">Received</p><p className="mt-0.5 font-bold">{Number(lot.receivedQuantity).toLocaleString()} {lot.unit}</p></div><div><p className="text-xs text-slate-500">Available</p><p className="mt-0.5 font-bold">{Number(lot.availableQuantity).toLocaleString()} {lot.unit}</p></div></div><p className="mt-2 text-xs font-semibold text-slate-700">Inventory cost: {Number(lot.unitCost || 0).toLocaleString("en-RW", { maximumFractionDigits: 2 })} RWF/{lot.unit}</p><p className="mt-1 text-[11px] text-slate-500">Supplier due: {Number(lot.supplierPayableAmount ?? Number(lot.receivedQuantity || 0) * Number(lot.unitCost || 0)).toLocaleString("en-RW", { maximumFractionDigits: 2 })} RWF · Recoverable VAT: {Number(lot.recoverableVatAmount || 0).toLocaleString("en-RW", { maximumFractionDigits: 2 })} RWF</p><p className="mt-3 text-xs text-slate-500">{lot.supplier?.name || "Supplier"} · Lot {lot.lotNumber}</p><div className="mt-3 flex flex-wrap gap-2">{lot.status === "quarantined" && <button type="button" onClick={() => void release(lot)} className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-800">Release</button>}<button type="button" onClick={() => void openTrace(lot)} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-700">Trace</button><button type="button" onClick={() => printReceipt(lot)} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-700">Print GRN</button></div></article>)}{!loading && !visibleLots.length && <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">No receipts match these filters.</p>}</div>
    </div>
  );
}

function LotTraceModal({ trace, onClose }: { trace: LotTrace; onClose: () => void }) {
  const { lot, summary, transactions } = trace;
  const unit = lot.unit || "kg";
  return <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4 backdrop-blur-sm"><section className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"><header className="flex items-start justify-between border-b border-slate-200 px-5 py-4"><div><p className="cana-section-kicker text-red-700">Lot traceability</p><h2 className="mt-1 text-xl font-extrabold text-slate-950">{lot.lotNumber}</h2><p className="mt-1 text-sm text-slate-500">{lot.rawMaterial?.name} · {lot.grnNumber || "Goods receipt"}</p></div><button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button></header><div className="min-h-0 flex-1 overflow-y-auto p-5"><div className="grid gap-3 sm:grid-cols-4"><TraceMetric label="Received" value={`${summary.receivedQuantity.toLocaleString()} ${unit}`} /><TraceMetric label="Issued" value={`${summary.issuedQuantity.toLocaleString()} ${unit}`} /><TraceMetric label="Returned" value={`${summary.returnedQuantity.toLocaleString()} ${unit}`} /><TraceMetric label="Available" value={`${summary.availableQuantity.toLocaleString()} ${unit}`} /></div><div className="mt-5 overflow-hidden rounded-xl border border-slate-200"><div className="border-b border-slate-100 px-4 py-3"><h3 className="font-extrabold text-slate-900">Movement history</h3></div>{transactions.length ? <div className="divide-y divide-slate-100">{transactions.map((transaction) => <div key={transaction._id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-sm font-bold text-slate-900">{transaction.type}</p><p className="mt-0.5 text-xs text-slate-500">{transaction.productionBatch?.batchNo ? `${transaction.productionBatch.batchNo} · ${transaction.productionBatch.productName || "Production batch"}` : transaction.reason || "Goods receipt"}</p><p className="mt-0.5 text-xs text-slate-400">{transaction.transactionDate ? new Date(transaction.transactionDate).toLocaleString("en-RW") : "—"}</p></div><strong className={`text-sm ${transaction.type === "Production Return" ? "text-emerald-700" : "text-slate-900"}`}>{transaction.type === "Production Return" ? "+" : ""}{Number(transaction.quantity || 0).toLocaleString()} {transaction.unit || unit}</strong></div>)}</div> : <p className="p-8 text-center text-sm text-slate-500">No movement is recorded against this lot yet.</p>}</div></div></section></div>;
}

function TraceMetric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-1 text-sm font-extrabold text-slate-950">{value}</p></div>;
}

function VatPreview({ label, value }: { label: string; value: number }) {
  return <div className="rounded-lg bg-white px-3 py-2"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-1 font-bold text-slate-900">{Number(value || 0).toLocaleString("en-RW", { maximumFractionDigits: 2 })} RWF</p></div>;
}

function LotMetric({ label, value, tone = "slate" }: { label: string; value: string; tone?: "slate" | "amber" | "orange" | "red" }) {
  const styles = {
    slate: "border-slate-200 bg-white text-slate-950",
    amber: "border-amber-200 bg-amber-50 text-amber-950",
    orange: "border-orange-200 bg-orange-50 text-orange-950",
    red: "border-red-200 bg-red-50 text-red-950",
  }[tone];
  return <div className={`rounded-2xl border p-4 shadow-sm ${styles}`}><div className="flex items-center justify-between"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">{label}</p><ShieldCheck size={16} className={tone === "red" ? "text-red-600" : tone === "amber" || tone === "orange" ? "text-amber-600" : "text-slate-500"} /></div><p className="mt-2 text-xl font-extrabold tracking-tight">{value}</p></div>;
}
