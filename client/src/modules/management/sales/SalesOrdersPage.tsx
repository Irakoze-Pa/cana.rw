import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CircleDollarSign, Eye, Plus, Printer, ReceiptText, RefreshCw, ShoppingCart, X } from "lucide-react";
import CustomerForm from "../users/CustomerForm";
import api from "@/services/api";
import { useToast } from "@/context/toastContext";
import { useConfirmation } from "@/context/confirmationContext";
import { printCanaDocument } from "../utils/printCanaDocument";

type Order = {
  _id: string;
  orderNumber: string;
  customer?: {
    fullName?: string;
    phone?: string;
    email?: string;
    isCompanyCustomer?: boolean;
    businessName?: string;
    address?: string;
    tin?: string;
  };
  subtotal?: number;
  tax?: number;
  total: number;
  status: string;
  deliveryAddress?: string;
  requestedDeliveryDate?: string;
  notes?: string;
  statusHistory?: { status: string; at: string }[];
  items: {
    itemType?: "product" | "raw_material";
    product?: string;
    rawMaterial?: string;
    productName: string;
    productCode?: string;
    quantity: number;
    unit: string;
    packLabel?: string;
    packSizeKg?: number;
    stockQuantity?: number;
    stockUnit?: string;
    unitPrice?: number;
    total?: number;
    vatRate?: number;
    vatAmount?: number;
  }[];
  createdAt: string;
};
type Customer = {
  _id: string;
  fullName: string;
  phone: string;
  isCompanyCustomer?: boolean;
  businessName?: string;
  address?: string;
  tin?: string;
};
type Product = {
  _id: string;
  name: string;
  price: number;
  wholesalePrice?: number | null;
  unit: string;
  baseUnit?: "kg" | "pcs";
  packSizeKg?: number;
  status: string;
};
type RawMaterial = {
  _id: string;
  name: string;
  code: string;
  unit: string;
  costPerUnit?: number;
  availableQuantity?: number;
  status: string;
};
type InvoiceSummary = {
  _id: string;
  invoiceNumber: string;
  total: number;
  amountPaid: number;
  balance: number;
  status: string;
  salesOrder?: string | { _id?: string; orderNumber?: string };
};
type SalesLine = {
  itemType: "product" | "raw_material";
  itemId: string;
  quantity: string;
  unitPrice: string;
};
const next: Record<string, string[]> = {
  draft: ["confirmed", "cancelled"],
  submitted: ["confirmed", "cancelled"],
  confirmed: ["in_production", "ready_for_delivery", "cancelled"],
  in_production: ["ready_for_delivery", "cancelled"],
  ready_for_delivery: ["delivered", "cancelled"],
};
const money = (amount: number) =>
  Number(amount || 0).toLocaleString("en-RW", { maximumFractionDigits: 2 });
const orderQuantity = (item: Order["items"][number]) =>
  item.unit === "packs"
    ? `${item.quantity} ${item.quantity === 1 ? "pack" : "packs"}${item.packLabel ? ` · ${item.packLabel} each` : ""}`
    : `${item.quantity} ${item.unit}`;
const stockIssue = (item: Order["items"][number]) => {
  if (
    Number.isFinite(Number(item.stockQuantity)) &&
    Number(item.stockQuantity) > 0
  )
    return `${item.stockQuantity} ${item.stockUnit || "kg"}`;
  if (item.unit === "packs" && Number(item.packSizeKg) > 0)
    return `${Number(item.quantity) * Number(item.packSizeKg)} kg`;
  return orderQuantity(item);
};
const statusStyle = (status: string) =>
  status === "cancelled"
    ? "bg-red-50 text-red-700"
    : status === "delivered"
      ? "bg-emerald-50 text-emerald-700"
      : status === "ready_for_delivery"
        ? "bg-amber-50 text-amber-800"
        : "bg-slate-100 text-slate-700";
function printSalesOrder(order: Order) {
  const customer = order.customer;
  const companyName = customer?.businessName?.trim();
  const contactName = customer?.fullName?.trim();
  const status = order.status.replaceAll("_", " ");

  printCanaDocument({
    title: "Sales order & delivery receipt",
    issueDate: order.createdAt,
    reference: order.orderNumber,
    status: status.charAt(0).toUpperCase() + status.slice(1),
    brandLine: "CANA Paints · Customer delivery copy",
    recipient: {
      label: "Deliver to",
      name: companyName || contactName || "Customer",
      lines: [
        companyName && contactName?.toLowerCase() !== companyName.toLowerCase()
          ? contactName
          : undefined,
        customer?.tin ? `TIN ${customer.tin}` : undefined,
        customer?.phone,
        customer?.email,
        order.deliveryAddress || customer?.address,
      ],
    },
    details: [
      { label: order.tax ? "Subtotal · VAT exclusive" : "Subtotal", value: `${money(order.subtotal ?? order.total)} RWF` },
      { label: order.tax ? "Output VAT" : "Tax", value: `${money(order.tax || 0)} RWF` },
      { label: "Total including VAT", value: `${money(order.total)} RWF` },
      { label: "Line items", value: order.items.length },
    ],
    table: {
      headers: [
        "Product",
        "Code",
        "Quantity",
        order.tax ? "Unit price incl. VAT (RWF)" : "Unit price (RWF)",
        order.tax ? "Amount incl. VAT (RWF)" : "Amount (RWF)",
      ],
      rows: order.items.map((item) => [
        item.productName,
        item.productCode,
        orderQuantity(item),
        money(item.unitPrice || 0),
        money(item.total ?? Number(item.unitPrice || 0) * item.quantity),
      ]),
    },
    notes: order.notes,
    centerDetails: true,
    deliveryReceipt: true,
  });
}
function OrderActions({
  order,
  invoice,
  saving,
  onView,
  onPrint,
  onSetPrices,
  onTransition,
}: {
  order: Order;
  invoice?: InvoiceSummary;
  saving: boolean;
  onView: (order: Order) => void;
  onPrint: (order: Order) => void;
  onSetPrices: (order: Order) => void;
  onTransition: (id: string, status: string) => void;
}) {
  return (
    <div className="flex items-center justify-end gap-1">
      <button
        type="button"
        onClick={() => onView(order)}
        aria-label={`View ${order.orderNumber}`}
        title="View order"
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 transition hover:bg-slate-50"
      >
        <Eye size={13} />
      </button>
      {invoice && (
        <Link
          to={`/management/billing?invoice=${invoice._id}`}
          aria-label={`Open invoice ${invoice.invoiceNumber}`}
          title={`Open ${invoice.invoiceNumber}`}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-red-200 bg-red-50 text-red-700 transition hover:bg-red-100"
        >
          <ReceiptText size={13} />
        </Link>
      )}
      <button
        type="button"
        onClick={() => onPrint(order)}
        aria-label={`Print ${order.orderNumber}`}
        title="Print order"
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50"
      >
        <Printer size={13} />
      </button>
      {["draft", "submitted"].includes(order.status) && (
        <button
          type="button"
          disabled={saving}
          onClick={() => onSetPrices(order)}
          aria-label={`Set prices for ${order.orderNumber}`}
          title="Set agreed prices"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 disabled:opacity-50"
        >
          <CircleDollarSign size={13} />
        </button>
      )}
      {next[order.status]?.length ? (
        <select
          aria-label={`Update status for ${order.orderNumber}`}
          defaultValue=""
          disabled={saving}
          onChange={(event) => {
            if (event.target.value) onTransition(order._id, event.target.value);
            event.target.value = "";
          }}
          className="h-7 min-w-0 max-w-[112px] rounded-md border border-slate-300 bg-slate-950 px-1.5 text-[10px] font-bold capitalize text-white outline-none disabled:opacity-50"
        >
          <option value="">Update status</option>
          {next[order.status].map((status) => (
            <option key={status} value={status}>
              {status.replaceAll("_", " ")}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}

export default function SalesOrdersPage({
  view = "orders",
}: {
  view?: "orders" | "fulfilment";
}) {
  const { toast } = useToast();
  const { confirm } = useConfirmation();
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [orders, setOrders] = useState<Order[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [rawMaterials, setRawMaterials] = useState<RawMaterial[]>([]);
  const [invoices, setInvoices] = useState<InvoiceSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [pricingOrder, setPricingOrder] = useState<Order | null>(null);
  const [detailsOrder, setDetailsOrder] = useState<Order | null>(null);
  const [agreedPrices, setAgreedPrices] = useState<Record<string, string>>({});
  const [form, setForm] = useState({
    customer: "",
    deliveryAddress: "",
    requestedDeliveryDate: "",
    notes: "",
  });
  const [orderLines, setOrderLines] = useState<SalesLine[]>([
    { itemType: "product" as const, itemId: "", quantity: "1", unitPrice: "" },
  ]);
  const fulfilmentView = view === "fulfilment";
  const pageTitle = fulfilmentView ? "Order fulfilment" : "Sales orders";
  const visibleOrders = useMemo(
    () =>
      orders.filter((order) => {
        const orderDate = order.createdAt
          ? new Date(order.createdAt).toISOString().slice(0, 10)
          : "";
        return (
          (!statusFilter || order.status === statusFilter) &&
          (!fulfilmentView ||
            [
              "confirmed",
              "in_production",
              "ready_for_delivery",
              "delivered",
            ].includes(order.status)) &&
          (!dateFrom || orderDate >= dateFrom) &&
          (!dateTo || orderDate <= dateTo) &&
          `${order.orderNumber} ${order.customer?.fullName || ""}`
            .toLowerCase()
            .includes(search.toLowerCase())
        );
      }),
    [orders, statusFilter, fulfilmentView, dateFrom, dateTo, search],
  );
  const orderStats = useMemo(
    () => ({
      processing: orders.filter((order) => ["confirmed", "in_production"].includes(order.status)).length,
      ready: orders.filter((order) => order.status === "ready_for_delivery").length,
      delivered: orders.filter((order) => order.status === "delivered").length,
    }),
    [orders],
  );
  const invoiceByOrder = useMemo(() => {
    const result = new Map<string, InvoiceSummary>();
    invoices.forEach((invoice) => {
      const orderId =
        typeof invoice.salesOrder === "string"
          ? invoice.salesOrder
          : invoice.salesOrder?._id;
      if (orderId) result.set(orderId, invoice);
    });
    return result;
  }, [invoices]);
  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const [sales, customerData, productData, rawMaterialData, invoiceData] =
        await Promise.all([
          api.get<{ data: Order[] }>("/sales-orders"),
          api.get<{ data: Customer[] }>("/users/customers"),
          api.get<{ data: Product[] }>("/products"),
          api.get<{ data: RawMaterial[] }>("/raw-materials"),
          api.get<{ data: InvoiceSummary[] }>("/billing/invoices"),
        ]);
      setOrders(sales.data.data || []);
      setCustomers(customerData.data.data || []);
      setProducts(
        (productData.data.data || []).filter(
          (product) => product.status === "Active",
        ),
      );
      setRawMaterials(
        (rawMaterialData.data.data || []).filter(
          (material) => material.status === "Active",
        ),
      );
      setInvoices(invoiceData.data.data || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load sales data.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  const transition = async (id: string, status: string) => {
    if (saving) return;
    const order = orders.find((item) => item._id === id);
    const orderLabel = order?.orderNumber || "this sales order";
    const messages: Record<string, string> = {
      confirmed: `Confirm ${orderLabel}? The agreed prices will be locked for fulfilment.`,
      in_production: `Move ${orderLabel} to production?`,
      ready_for_delivery: `Mark ${orderLabel} ready for delivery? Stock availability will be checked.`,
      delivered: `Confirm delivery of ${orderLabel}? Finished goods or raw materials will be deducted from stock and an invoice will be issued automatically.`,
      cancelled: `Cancel ${orderLabel}? This cannot be undone after confirmation.`,
    };
    if (!(await confirm({ title: status === "delivered" ? "Confirm delivery" : `Mark order ${status.replaceAll("_", " ")}`, description: messages[status] || `Update ${orderLabel}?`, confirmLabel: status === "delivered" ? "Confirm delivery" : status.replaceAll("_", " "), tone: status === "cancelled" ? "danger" : "warning" }))) return;
    setSaving(true);
    setError("");
    try {
      const response = await api.patch<{ data: Order }>(
        `/sales-orders/${id}/status`,
        { status },
      );
      setOrders((current) =>
        current.map((order) => (order._id === id ? response.data.data : order)),
      );
      if (status === "delivered") {
        const invoiceData = await api.get<{ data: InvoiceSummary[] }>(
          "/billing/invoices",
        );
        setInvoices(invoiceData.data.data || []);
      }
      toast(status === "delivered" ? "Order delivered, stock updated, and invoice issued." : "Sales order status updated.", "success");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Unable to update sales order.",
      );
    } finally {
      setSaving(false);
    }
  };
  const openPricing = (order: Order) => {
    setPricingOrder(order);
    setAgreedPrices(
      Object.fromEntries(
        order.items.map((item) => [
          item.itemType === "raw_material"
            ? `raw:${item.rawMaterial}`
            : `product:${item.product}`,
          String(item.unitPrice ?? 0),
        ]),
      ),
    );
  };
  const saveAgreedPrices = async (order: Order) => {
    const prices = [] as Array<{
      product?: string;
      rawMaterial?: string;
      unitPrice: number;
    }>;
    for (const item of order.items) {
      const itemKey =
        item.itemType === "raw_material"
          ? `raw:${item.rawMaterial}`
          : `product:${item.product}`;
      const unitPrice = Number(agreedPrices[itemKey]);
      if (!Number.isFinite(unitPrice) || unitPrice < 0)
        return setError(`Enter a valid price for ${item.productName}.`);
      prices.push(
        item.itemType === "raw_material"
          ? { rawMaterial: item.rawMaterial, unitPrice }
          : { product: item.product, unitPrice },
      );
    }
    try {
      setSaving(true);
      const response = await api.patch<{ data: Order }>(
        `/sales-orders/${order._id}/prices`,
        { prices },
      );
      setOrders((current) =>
        current.map((item) =>
          item._id === order._id ? response.data.data : item,
        ),
      );
      setPricingOrder(null);
      toast("Agreed prices saved. You can now confirm the order.", "success");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Unable to save agreed prices.",
      );
    } finally {
      setSaving(false);
    }
  };
  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const items = orderLines.map((line) => {
      const product = products.find((item) => item._id === line.itemId);
      const rawMaterial = rawMaterials.find((item) => item._id === line.itemId);
      return line.itemType === "product" && product
        ? {
            product: product._id,
            quantity: Number(line.quantity),
            unit: product.baseUnit === "pcs" ? "pcs" : "packs",
            unitPrice: Number(line.unitPrice),
          }
        : line.itemType === "raw_material" && rawMaterial
          ? {
              rawMaterial: rawMaterial._id,
              quantity: Number(line.quantity),
              unit: rawMaterial.unit,
              unitPrice: Number(line.unitPrice),
            }
          : null;
    });
    if (
      items.some(
        (item) =>
          !item ||
          !Number.isFinite(item.quantity) ||
          item.quantity <= 0 ||
          !Number.isFinite(item.unitPrice) ||
          item.unitPrice < 0,
      )
    )
      return setError(
        "Select an item, quantity, and valid unit price for every order line.",
      );
    if (
      new Set(orderLines.map((line) => `${line.itemType}:${line.itemId}`))
        .size !== orderLines.length
    )
      return setError("Combine repeated items into one line.");
    setSaving(true);
    setError("");
    try {
      const response = await api.post<{ data: Order }>("/sales-orders", {
        ...form,
        items,
        deliveryAddress: form.deliveryAddress,
        requestedDeliveryDate: form.requestedDeliveryDate || undefined,
        notes: form.notes,
      });
      setOrders((current) => [response.data.data, ...current]);
      setCreating(false);
      setForm({
        customer: "",
        deliveryAddress: "",
        requestedDeliveryDate: "",
        notes: "",
      });
      setOrderLines([
        { itemType: "product", itemId: "", quantity: "1", unitPrice: "" },
      ]);
      toast("Draft sales order created.", "success");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Unable to create sales order.",
      );
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="mx-auto max-w-[1440px] space-y-3 pb-5">
      <header className="flex flex-col justify-between gap-3 border-b border-slate-300 pb-3 sm:flex-row sm:items-center">
        <div className="flex gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-md bg-slate-950 text-white">
            <ShoppingCart size={21} />
          </div>
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-slate-500">Sales workspace</p>
            <h1 className="mt-0.5 text-xl font-black tracking-tight text-slate-950">
              {pageTitle}
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">Orders, fulfilment, delivery and linked invoices</p>
          </div>
        </div>
        <div className="flex gap-2">
          {!fulfilmentView && (
            <button
              onClick={() => setCreating(true)}
              className="inline-flex items-center gap-2 rounded-md bg-red-700 px-3 py-2 text-sm font-bold text-white transition hover:bg-red-800"
            >
              <Plus size={16} />
              New sales order
            </button>
          )}
          {fulfilmentView && (
            <Link
              to="/management/sales/orders"
              className="inline-flex items-center gap-2 rounded-md bg-red-700 px-3 py-2 text-sm font-bold text-white hover:bg-red-800"
            >
              <Plus size={16} />
              New sales order
            </Link>
          )}
          <button
            onClick={() => void load()}
            className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw size={16} />
            Refresh
          </button>
        </div>
      </header>
      {error && (
        <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>
      )}
      <section className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 sm:grid-cols-4">
        {[
          ["All orders", orders.length, ""],
          ["In progress", orderStats.processing, "confirmed"],
          ["Ready to deliver", orderStats.ready, "ready_for_delivery"],
          ["Delivered", orderStats.delivered, "delivered"],
        ].map(([label, value, filter]) => (
          <button
            key={String(label)}
            type="button"
            onClick={() => setStatusFilter(String(filter))}
            className={`border-t-2 bg-white px-3 py-3 text-left transition ${statusFilter === filter ? "border-red-700" : "border-transparent hover:bg-slate-50"}`}
          >
            <p className="text-[10px] font-extrabold uppercase tracking-[.12em] text-slate-500">{label}</p>
            <p className="mt-1 text-lg font-extrabold tracking-tight text-slate-950">{value}</p>
          </button>
        ))}
      </section>
      {!fulfilmentView && addingCustomer && (
        <CustomerForm
          onCancel={() => setAddingCustomer(false)}
          onCreated={(customer) => {
            setCustomers((current) => [...current, customer]);
            setForm((current) => ({ ...current, customer: customer._id }));
            setAddingCustomer(false);
          }}
        />
      )}
      {!fulfilmentView && creating && (
        <form
          onSubmit={create}
          className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 md:grid-cols-2"
        >
          <div className="flex items-center justify-between md:col-span-2">
            <h2 className="font-bold">New sales order</h2>
            <button type="button" onClick={() => setCreating(false)}>
              <X size={18} />
            </button>
          </div>
          <button
            type="button"
            onClick={() => setAddingCustomer(true)}
            className="text-left text-sm font-semibold text-red-600"
          >
            + Add a new customer
          </button>
          <select
            aria-label="Customer"
            required
            value={form.customer}
            onChange={(event) =>
              setForm({ ...form, customer: event.target.value })
            }
            className="rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm"
          >
            <option value="">Select customer</option>
            {customers.map((customer) => (
              <option key={customer._id} value={customer._id}>
                {customer.businessName
                  ? `${customer.businessName} · ${customer.fullName} · ${customer.phone}`
                  : `${customer.fullName} · ${customer.phone}`}
              </option>
            ))}
          </select>
          <div className="space-y-2 md:col-span-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-gray-700">Order items</p>
              <button
                type="button"
                onClick={() =>
                  setOrderLines((current) => [
                    ...current,
                    {
                      itemType: "product",
                      itemId: "",
                      quantity: "1",
                      unitPrice: "",
                    },
                  ])
                }
                className="text-xs font-bold text-slate-700"
              >
                + Add item
              </button>
            </div>
            {orderLines.map((line, index) => (
              <div
                key={index}
                className="grid grid-cols-2 sm:grid-cols-[1fr_100px_140px_auto] gap-2"
              >
                <select
                  required
                  value={line.itemId ? `${line.itemType}:${line.itemId}` : ""}
                  onChange={(event) =>
                    setOrderLines((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex !== index
                          ? item
                          : (() => {
                              const [itemType, itemId] =
                                event.target.value.split(":");
                              const product = products.find(
                                (candidate) => candidate._id === itemId,
                              );
                              const rawMaterial = rawMaterials.find(
                                (candidate) => candidate._id === itemId,
                              );
                              return {
                                ...item,
                                itemType:
                                  itemType === "raw_material"
                                    ? "raw_material"
                                    : "product",
                                itemId,
                                quantity: "1",
                                unitPrice: String(
                                  product?.wholesalePrice ??
                                    product?.price ??
                                    rawMaterial?.costPerUnit ??
                                    "",
                                ),
                              };
                            })(),
                      ),
                    )
                  }
                  className="rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm"
                >
                  <option value="">
                    Select finished product or raw material
                  </option>
                  {products.length > 0 && (
                    <optgroup label="Finished products">
                      {products.map((product) => (
                        <option
                          key={product._id}
                          value={`product:${product._id}`}
                        >
                          {product.name} · wholesale{" "}
                          {money(product.wholesalePrice ?? product.price)} RWF/
                          {product.baseUnit === "pcs" ? "pc" : "pack"}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {rawMaterials.length > 0 && (
                    <optgroup label="Raw materials — office sales only">
                      {rawMaterials.map((material) => (
                        <option
                          key={material._id}
                          value={`raw_material:${material._id}`}
                        >
                          {material.name} · available{" "}
                          {money(material.availableQuantity || 0)}{" "}
                          {material.unit}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <input
                  required
                  min={line.itemType === "raw_material" ? "0.0001" : "1"}
                  step={line.itemType === "raw_material" ? "any" : "1"}
                  type="number"
                  value={line.quantity}
                  onChange={(event) =>
                    setOrderLines((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, quantity: event.target.value }
                          : item,
                      ),
                    )
                  }
                  aria-label="Quantity"
                  placeholder={
                    line.itemType === "raw_material" ? "Quantity" : "Packs"
                  }
                  className="rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm"
                />
                <input
                  required
                  min="0"
                  step="any"
                  type="number"
                  value={line.unitPrice}
                  onChange={(event) =>
                    setOrderLines((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, unitPrice: event.target.value }
                          : item,
                      ),
                    )
                  }
                  aria-label="Unit price including VAT in RWF"
                  placeholder={
                    line.itemType === "raw_material"
                      ? "Price / unit incl. VAT"
                      : "Price / pack incl. VAT"
                  }
                  className="rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm"
                />
                <button
                  type="button"
                  disabled={orderLines.length === 1}
                  onClick={() =>
                    setOrderLines((current) =>
                      current.filter((_, itemIndex) => itemIndex !== index),
                    )
                  }
                  className="rounded-xl px-2 text-xs font-bold text-red-600 disabled:text-gray-300"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
          <input
            value={form.notes}
            onChange={(event) =>
              setForm({ ...form, notes: event.target.value })
            }
            placeholder="Order notes (optional)"
            className="rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm"
          />
          <label className="text-sm">
            Delivery address
            <input
              value={form.deliveryAddress}
              onChange={(event) =>
                setForm({ ...form, deliveryAddress: event.target.value })
              }
              className="mt-1 block w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5"
            />
          </label>
          <label className="text-sm">
            Requested delivery date
            <input
              type="date"
              value={form.requestedDeliveryDate}
              onChange={(event) =>
                setForm({ ...form, requestedDeliveryDate: event.target.value })
              }
              className="mt-1 block w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5"
            />
          </label>
          <p className="text-right font-bold md:col-span-2">
            Order total:{" "}
            {money(
              orderLines.reduce(
                (sum, line) =>
                  sum + Number(line.quantity) * Number(line.unitPrice),
                0,
              ),
            )}{" "}
            RWF
          </p>
          <button
            disabled={saving}
            className="disabled:opacity-50 rounded-xl bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white md:col-span-2"
          >
            Create draft order
          </button>
        </form>
      )}
      {fulfilmentView && (
        <div className="flex justify-end">
          <Link
            to="/management/sales/orders"
            className="text-sm font-bold text-slate-700 hover:text-slate-950"
          >
            View all orders
          </Link>
        </div>
      )}
      <section className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-2.5">
        <label className="min-w-52 flex-1 text-xs font-bold text-slate-500">
          Search
          <input
            aria-label="Search orders"
            placeholder="Order number or customer"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="mt-1 block w-full rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-slate-900"
          />
        </label>
        <label className="text-xs font-bold text-slate-500">
          From
          <input
            type="date"
            value={dateFrom}
            onChange={(event) => setDateFrom(event.target.value)}
            className="mt-1 block rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-slate-900"
          />
        </label>
        <label className="text-xs font-bold text-slate-500">
          To
          <input
            type="date"
            min={dateFrom || undefined}
            value={dateTo}
            onChange={(event) => setDateTo(event.target.value)}
            className="mt-1 block rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-slate-900"
          />
        </label>
        <label className="text-xs font-bold text-slate-500">
          Status
          <select
            aria-label="Filter order status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            className="mt-1 block rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-slate-900"
          >
            <option value="">All statuses</option>
            {[...Object.keys(next), "delivered", "cancelled"].map((status) => (
              <option key={status} value={status}>
                {status.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <div className="ml-auto pb-1 text-sm text-slate-500">
          <strong className="text-slate-900">{visibleOrders.length}</strong>{" "}
          transaction{visibleOrders.length === 1 ? "" : "s"} shown
        </div>
        {(dateFrom || dateTo || search || statusFilter) && (
          <button
            type="button"
            onClick={() => {
              setSearch("");
              setStatusFilter("");
              setDateFrom("");
              setDateTo("");
            }}
            className="pb-1 text-sm font-bold text-red-700"
          >
            Clear filters
          </button>
        )}
      </section>
      <section className="space-y-2 md:hidden">
        {loading ? (
          <p className="cana-panel p-8 text-center text-sm text-slate-500">
            Loading sales orders…
          </p>
        ) : (
          visibleOrders.map((order) => (
            <article
              key={order._id}
              onClick={() => setDetailsOrder(order)}
              className="cana-panel cursor-pointer p-4 transition hover:border-slate-300"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-extrabold text-slate-950">
                    {order.orderNumber}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-slate-700">
                    {order.customer?.businessName ||
                      order.customer?.fullName ||
                      "Customer"}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-bold ${statusStyle(order.status)}`}
                >
                  {order.status.replaceAll("_", " ")}
                </span>
              </div>
              <p className="mt-3 text-sm text-slate-600">
                {order.items
                  .map((item) => `${item.productName} · ${orderQuantity(item)}`)
                  .join(", ")}
              </p>
              <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
                <strong className="text-slate-950">
                  {money(order.total)} RWF
                </strong>
                <span className="text-xs text-slate-500">
                  {new Date(order.createdAt).toLocaleDateString("en-RW")}
                </span>
              </div>
              <div
                className="mt-3"
                onClick={(event) => event.stopPropagation()}
              >
                <OrderActions
                  order={order}
                  invoice={invoiceByOrder.get(order._id)}
                  saving={saving}
                  onView={setDetailsOrder}
                  onPrint={printSalesOrder}
                  onSetPrices={openPricing}
                  onTransition={(id, status) => void transition(id, status)}
                />
              </div>
            </article>
          ))
        )}
        {!loading && !visibleOrders.length && (
          <p className="cana-panel p-8 text-center text-sm text-slate-500">
            No sales orders match this view.
          </p>
        )}
      </section>
      <div className="hidden max-h-[520px] overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white md:block">
        <table className="w-full table-fixed text-left text-xs">
          <thead className="sticky top-0 z-10 bg-slate-950 text-[10px] uppercase tracking-wide text-white">
            <tr>
              <th className="w-[15%] px-3 py-2.5">Order</th>
              <th className="w-[19%] px-3 py-2.5">Customer</th>
              <th className="w-[25%] px-3 py-2.5">Items</th>
              <th className="w-[14%] px-3 py-2.5">Total (RWF)</th>
              <th className="w-[12%] px-3 py-2.5">Status</th>
              <th className="w-[15%] px-3 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-gray-500">
                  Loading sales orders…
                </td>
              </tr>
            ) : (
              visibleOrders.map((order) => (
                <tr
                  key={order._id}
                  onClick={() => setDetailsOrder(order)}
                  className="cursor-pointer transition hover:bg-slate-50"
                >
                  <td className="truncate px-3 py-2.5 font-bold text-slate-950" title={order.orderNumber}>
                    {order.orderNumber}
                  </td>
                  <td className="px-3 py-2.5">
                    <p className="truncate font-semibold text-slate-900">
                      {order.customer?.businessName ||
                        order.customer?.fullName ||
                        "Customer"}
                    </p>
                    {order.customer?.businessName && (
                      <p className="mt-0.5 truncate text-[10px] text-slate-500">
                        Contact: {order.customer.fullName}
                      </p>
                    )}
                  </td>
                  <td className="truncate px-3 py-2.5 text-slate-600" title={order.items.map((item) => `${item.productName} (${orderQuantity(item)})`).join(", ")}>
                    {order.items
                      .map(
                        (item) =>
                          `${item.productName} (${orderQuantity(item)})`,
                      )
                      .join(", ")}
                  </td>
                  <td className="truncate px-3 py-2.5 font-bold text-slate-950" title={`${money(order.total)} RWF`}>{money(order.total)}</td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`block truncate rounded-full px-1.5 py-1 text-center text-[9px] font-extrabold uppercase ${statusStyle(order.status)}`}
                    >
                      {order.status.replaceAll("_", " ")}
                    </span>
                  </td>
                  <td
                    className="px-2 py-2.5"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <OrderActions
                      order={order}
                      invoice={invoiceByOrder.get(order._id)}
                      saving={saving}
                      onView={setDetailsOrder}
                      onPrint={printSalesOrder}
                      onSetPrices={openPricing}
                      onTransition={(id, status) => void transition(id, status)}
                    />
                  </td>
                </tr>
              ))
            )}
            {!loading && orders.length === 0 && (
              <tr>
                <td colSpan={6} className="p-8 text-center text-gray-500">
                  Create the first sales order above.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {detailsOrder && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/45 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-label={`Order ${detailsOrder.orderNumber} details`}
            className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-2xl"
          >
            <header className="sticky top-0 z-10 flex items-start justify-between border-b border-slate-100 bg-white px-5 py-4">
              <div>
                <p className="cana-section-kicker text-red-700">Sales order</p>
                <h2 className="mt-1 text-xl font-extrabold text-slate-950">
                  {detailsOrder.orderNumber}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Created{" "}
                  {new Date(detailsOrder.createdAt).toLocaleDateString(
                    "en-RW",
                    { dateStyle: "medium" },
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-bold ${statusStyle(detailsOrder.status)}`}
                >
                  {detailsOrder.status.replaceAll("_", " ")}
                </span>
                <button
                  type="button"
                  onClick={() => setDetailsOrder(null)}
                  className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                >
                  <X size={18} />
                </button>
              </div>
            </header>
            <div className="space-y-5 p-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Customer
                  </p>
                  <p className="mt-1 font-bold text-slate-950">
                    {detailsOrder.customer?.businessName ||
                      detailsOrder.customer?.fullName ||
                      "Customer"}
                  </p>
                  {detailsOrder.customer?.businessName && (
                    <p className="mt-1 text-sm text-slate-600">
                      Contact: {detailsOrder.customer.fullName}
                    </p>
                  )}
                  <p className="mt-1 text-sm text-slate-600">
                    {detailsOrder.customer?.phone || "No phone"}
                  </p>
                  {detailsOrder.customer?.email && (
                    <p className="text-sm text-slate-600">
                      {detailsOrder.customer.email}
                    </p>
                  )}
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Delivery
                  </p>
                  <p className="mt-1 font-bold text-slate-950">
                    {detailsOrder.requestedDeliveryDate
                      ? new Date(
                          detailsOrder.requestedDeliveryDate,
                        ).toLocaleDateString("en-RW", { dateStyle: "medium" })
                      : "Date not requested"}
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    {detailsOrder.deliveryAddress ||
                      detailsOrder.customer?.address ||
                      "Address not provided"}
                  </p>
                </div>
              </div>
              <section className="rounded-xl border border-slate-200">
                <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      Fulfilment summary
                    </p>
                    <h3 className="mt-1 font-extrabold text-slate-950">
                      Stock to issue
                    </h3>
                  </div>
                </div>
                <div className="divide-y divide-slate-100">
                  {detailsOrder.items.map((item, index) => (
                    <div
                      key={`${item.product || item.rawMaterial}-issue-${index}`}
                      className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
                    >
                      <div>
                        <p className="font-bold text-slate-900">
                          {item.productName}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {item.itemType === "raw_material"
                            ? "Raw material"
                            : "Finished product"}{" "}
                          · Ordered: {orderQuantity(item)}
                        </p>
                      </div>
                      <p className="font-bold text-slate-700">
                        {stockIssue(item)} issued from{" "}
                        {item.itemType === "raw_material"
                          ? "Raw Material Inventory"
                          : "Sales Store"}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="min-w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Item</th>
                      <th className="px-4 py-3">Quantity</th>
                      <th className="px-4 py-3 text-right">{detailsOrder.tax ? "Price incl. VAT" : "Unit price"}</th>
                      <th className="px-4 py-3 text-right">{detailsOrder.tax ? "Amount incl. VAT" : "Amount"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {detailsOrder.items.map((item, index) => (
                      <tr key={`${item.product || item.rawMaterial}-${index}`}>
                        <td className="px-4 py-3">
                          <p className="font-bold text-slate-950">
                            {item.productName}
                          </p>
                          <p className="text-xs text-slate-500">
                            {item.itemType === "raw_material"
                              ? "Raw material · "
                              : ""}
                            {item.productCode || "—"}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-700">
                          {orderQuantity(item)}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-700">
                          {money(item.unitPrice || 0)} RWF
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-slate-950">
                          {money(
                            item.total ??
                              item.quantity * Number(item.unitPrice || 0),
                          )}{" "}
                          RWF
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t-2 border-slate-200 bg-slate-50">
                    <tr>
                      <td colSpan={3} className="px-4 py-2 text-right text-sm text-slate-600">Subtotal · VAT exclusive</td>
                      <td className="px-4 py-2 text-right font-semibold text-slate-800">{money(detailsOrder.subtotal ?? detailsOrder.items.reduce((sum, item) => sum + Number(item.total ?? item.quantity * Number(item.unitPrice || 0)), 0))} RWF</td>
                    </tr>
                    <tr>
                      <td colSpan={3} className="px-4 py-2 text-right text-sm text-slate-600">Output VAT</td>
                      <td className="px-4 py-2 text-right font-semibold text-slate-800">{money(detailsOrder.tax || 0)} RWF</td>
                    </tr>
                    <tr>
                      <td
                        colSpan={3}
                        className="px-4 py-3 text-right text-sm font-bold text-slate-700"
                      >
                        Total including VAT
                      </td>
                      <td className="px-4 py-3 text-right text-lg font-extrabold text-slate-950">
                        {money(detailsOrder.total)} RWF
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              {detailsOrder.statusHistory &&
                detailsOrder.statusHistory.length > 0 && (
                  <section className="rounded-xl border border-slate-200 p-4">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      Order timeline
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {detailsOrder.statusHistory
                        .slice()
                        .reverse()
                        .map((entry, index) => (
                          <span
                            key={`${entry.status}-${entry.at}-${index}`}
                            className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-bold text-slate-700"
                          >
                            {entry.status.replaceAll("_", " ")} ·{" "}
                            {new Date(entry.at).toLocaleDateString("en-RW")}
                          </span>
                        ))}
                    </div>
                  </section>
                )}
              {detailsOrder.notes && (
                <div className="rounded-xl border border-slate-200 p-3">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Notes
                  </p>
                  <p className="mt-1 text-sm leading-6 text-slate-700">
                    {detailsOrder.notes}
                  </p>
                </div>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <OrderActions
                  order={detailsOrder}
                  invoice={invoiceByOrder.get(detailsOrder._id)}
                  saving={saving}
                  onView={() => undefined}
                  onPrint={printSalesOrder}
                  onSetPrices={(order) => {
                    setDetailsOrder(null);
                    openPricing(order);
                  }}
                  onTransition={(id, status) => {
                    void transition(id, status);
                    setDetailsOrder(null);
                  }}
                />
              </div>
            </div>
          </section>
        </div>
      )}
      {pricingOrder && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/45 p-4 backdrop-blur-sm">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void saveAgreedPrices(pricingOrder);
            }}
            className="w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <header className="flex items-start justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <p className="cana-section-kicker text-red-700">
                  Commercial review
                </p>
                <h2 className="mt-1 text-xl font-extrabold text-slate-950">
                  Confirm order prices
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {pricingOrder.orderNumber} ·{" "}
                  {pricingOrder.customer?.businessName ||
                    pricingOrder.customer?.fullName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPricingOrder(null)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </header>
            <div className="space-y-3 p-5">
              {pricingOrder.items.map((item) => (
                <div
                  key={
                    item.itemType === "raw_material"
                      ? `raw:${item.rawMaterial}`
                      : `product:${item.product}`
                  }
                  className="grid gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-[1fr_7rem_10rem]"
                >
                  <div>
                    <p className="font-bold text-slate-950">
                      {item.productName}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {item.productCode || "—"} · {orderQuantity(item)}
                    </p>
                  </div>
                  <p className="self-center text-sm font-bold text-slate-700">
                    × {item.quantity}
                  </p>
                  <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Agreed price incl. VAT / {item.unit === "packs" ? "pack" : item.unit}
                    <input
                      autoFocus
                      required
                      min="0"
                      step="any"
                      type="number"
                      value={
                        agreedPrices[
                          item.itemType === "raw_material"
                            ? `raw:${item.rawMaterial}`
                            : `product:${item.product}`
                        ] ?? ""
                      }
                      onChange={(event) =>
                        setAgreedPrices((current) => ({
                          ...current,
                          [item.itemType === "raw_material"
                            ? `raw:${item.rawMaterial}`
                            : `product:${item.product}`]: event.target.value,
                        }))
                      }
                      className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-bold text-slate-950"
                    />
                  </label>
                </div>
              ))}
              {(() => {
                const gross = pricingOrder.items.reduce((sum, item) => sum + item.quantity * Number(agreedPrices[item.itemType === "raw_material" ? `raw:${item.rawMaterial}` : `product:${item.product}`] || 0), 0);
                const vat = gross * 18 / 118;
                const subtotal = gross - vat;
                return <div className="space-y-2 border-t border-slate-100 pt-4 text-sm"><div className="flex justify-between text-slate-600"><span>Subtotal · VAT exclusive</span><span>{money(subtotal)} RWF</span></div><div className="flex justify-between text-slate-600"><span>Output VAT included · 18%</span><span>{money(vat)} RWF</span></div><div className="flex justify-between border-t border-slate-200 pt-2 font-extrabold text-slate-950"><span>Total including VAT</span><span>{money(gross)} RWF</span></div></div>;
              })()}
            </div>
            <footer className="flex justify-end gap-2 border-t border-slate-100 px-5 py-4">
              <button
                type="button"
                onClick={() => setPricingOrder(null)}
                className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-700"
              >
                Cancel
              </button>
              <button
                disabled={saving}
                className="rounded-lg bg-red-700 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"
              >
                {saving ? "Saving…" : "Save agreed prices"}
              </button>
            </footer>
          </form>
        </div>
      )}
    </div>
  );
}
