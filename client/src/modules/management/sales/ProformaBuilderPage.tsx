import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Package, Plus, Printer, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import api from "@/services/api";
import logo from "@/assets/logocanan.png";
import { cananLetterheadMarkup } from "@/modules/management/utils/printCanaDocument";

type Company = "cana_paints" | "cana_services";
type Product = {
  _id: string;
  name: string;
  code: string;
  price: number;
  unit: string;
  status: string;
  image?: string;
};
type Line = {
  kind: "catalogue" | "manual" | "labour";
  productId: string;
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
};
type SavedProforma = { _id: string; proformaNumber: string; company: Company; client: { name?: string; phone?: string; email?: string; address?: string }; documentDetails: { issueDate?: string; validUntil?: string; clientReference?: string; paymentTerms?: string }; notes?: string; lines: Line[]; total?: number; updatedAt?: string };
const entities: Record<Company, { name: string; descriptor: string }> = {
  cana_paints: {
    name: "CANA Paints",
    descriptor: "Paints · coatings · finishing solutions",
  },
  cana_services: {
    name: "CANA Services",
    descriptor: "Professional project and support services",
  },
};
const emptyLine = (kind: Line["kind"] = "manual"): Line => ({
  kind,
  productId: "",
  description: kind === "labour" ? "Painting labour" : "",
  quantity: "1",
  unit: kind === "labour" ? "m²" : "unit",
  unitPrice: "",
});
const money = (value: number) =>
  Number(value || 0).toLocaleString("en-RW", { maximumFractionDigits: 0 });
const escapeHtml = (value: string) =>
  value.replace(
    /[&<>'"]/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[
        character
      ] || character,
  );

export default function ProformaBuilderPage() {
  const [company, setCompany] = useState<Company>("cana_paints");
  const [products, setProducts] = useState<Product[]>([]);
  const [client, setClient] = useState({
    name: "",
    phone: "",
    email: "",
    address: "",
  });
  const [documentDetails, setDocumentDetails] = useState({
    number: "",
    issueDate: new Date().toISOString().slice(0, 10),
    validUntil: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    clientReference: "",
    paymentTerms: "Payment before delivery",
  });
  const [notes, setNotes] = useState(
    "All prices are tax-inclusive. This proforma is valid for 7 days from the issue date.",
  );
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [error, setError] = useState("");
  const [savedId, setSavedId] = useState("");
  const [savedProformas, setSavedProformas] = useState<SavedProforma[]>([]);
  useEffect(() => {
    void api
      .get<{ data: Product[] }>("/products")
      .then((response) =>
        setProducts(
          (response.data.data || []).filter(
            (product) => product.status === "Active",
          ),
        ),
      )
      .catch(() =>
        setError(
          "Unable to load products. You can still enter a service line manually.",
        ),
      );
  }, []);
  const loadSavedProformas = async () => { try { const response = await api.get<{ data: SavedProforma[] }>("/proformas"); setSavedProformas(response.data.data || []); } catch { setError("Unable to load saved proformas."); } };
  useEffect(() => { void loadSavedProformas(); }, []);
  const total = useMemo(
    () =>
      lines.reduce(
        (sum, line) =>
          sum + Number(line.quantity || 0) * Number(line.unitPrice || 0),
        0,
      ),
    [lines],
  );
  const includedVat = Number((total * 18 / 118).toFixed(2));
  const netSubtotal = Number((total - includedVat).toFixed(2));
  const updateLine = (index: number, change: Partial<Line>) =>
    setLines((current) =>
      current.map((line, lineIndex) =>
        lineIndex === index ? { ...line, ...change } : line,
      ),
    );
  const chooseProduct = (index: number, productId: string) => {
    const product = products.find((item) => item._id === productId);
    updateLine(
      index,
      product
        ? {
            kind: "catalogue",
            productId,
            description: product.name,
            unit: product.unit,
            unitPrice: String(product.price),
          }
        : { kind: "manual", productId: "" },
    );
  };
  const print = async () => {
    if (!client.name.trim())
      return setError("Enter the client name before printing.");
    if (documentDetails.validUntil < documentDetails.issueDate)
      return setError("The validity date cannot be before the issue date.");
    if (
      !lines.some(
        (line) => line.description.trim() && Number(line.quantity) > 0,
      )
    )
      return setError("Add at least one product or service line.");
    const popup = window.open("", "_blank", "width=900,height=800");
    if (!popup) return;
    const saved = await saveProforma();
    if (!saved) {
      popup.close();
      return;
    }
    const printNumber = saved.proformaNumber;
    const entity = entities[company];
    const issued = new Date(documentDetails.issueDate).toLocaleDateString(
      "en-RW",
      {
        dateStyle: "long",
      },
    );
    const validUntil = new Date(documentDetails.validUntil).toLocaleDateString(
      "en-RW",
      { dateStyle: "long" },
    );
    popup.document.write(
      `<!doctype html><html><head><title>${escapeHtml(printNumber)} · Proforma</title><style>@page{size:A4;margin:12mm}body{font-family:Arial,sans-serif;color:#1f2937;margin:0;font-size:10px}.page{max-width:210mm;margin:0 auto;padding:8mm}.head{display:none}.brand{display:flex;gap:10px;align-items:center}.logo{width:48px;max-height:48px;object-fit:contain}.brand-name{font-size:16px;font-weight:700}.muted{font-size:9px;color:#6b7280;line-height:1.45}.title{text-align:right}.title h1{margin:0;font-size:18px}.badge{color:#b42318;font-size:9px;font-weight:bold;letter-spacing:.5px}.cards{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:16px 0}.card{border:1px solid #e5e7eb;padding:9px}.label{font-size:8px;color:#b42318;font-weight:bold;letter-spacing:.5px;text-transform:uppercase}.data{margin-top:6px;font-size:10px;line-height:1.6}table{width:100%;border-collapse:collapse;font-size:9px}th{background:#fff;color:#374151;padding:7px;text-align:left;font-size:8px;border-bottom:2px solid #c2413b;text-transform:uppercase}td{padding:7px;border-bottom:1px solid #e5e7eb}th:nth-last-child(-n+3),td:nth-last-child(-n+3){text-align:right}.total{margin:16px 0 0 auto;width:240px;border-top:2px solid #c2413b;padding-top:8px;display:flex;justify-content:space-between;font-size:14px;font-weight:700}.notes{margin-top:16px;background:#fafafa;border-left:2px solid #c2413b;padding:8px;font-size:9px;line-height:1.5}.foot{margin-top:16px;border-top:1px solid #e5e7eb;padding-top:7px;font-size:8px;color:#6b7280}@media print{.page{margin:0;padding:0}}</style></head><body><main class="page">${cananLetterheadMarkup(entity.name)}<h1 style="margin:25px 0 4px;text-align:center;color:#af0808;font:700 26px Georgia,serif;letter-spacing:.4px;text-transform:uppercase">Proforma</h1><p style="margin:0 0 12px;color:#b42318;font:700 9px Arial,sans-serif;letter-spacing:.5px;text-transform:uppercase">${escapeHtml(entity.descriptor)}</p><header class="head" style="display:none"><div class="brand"><img class="logo" src="${logo}" alt="CANA"><div><div class="brand-name">${entity.name}</div><div class="muted">${entity.descriptor}<br>Kigali, Rwanda · +250 789 408 367</div></div></div><div class="title"><h1>PROFORMA</h1><div class="badge">${escapeHtml(printNumber)} · TAX INCLUSIVE</div><div class="muted">Issued: ${issued}<br>Valid until: ${validUntil}</div></div></header><section class="cards"><div class="card"><div class="label">Prepared for</div><div class="data"><strong>${escapeHtml(client.name)}</strong><br>${escapeHtml(client.phone)}<br>${escapeHtml(client.email)}<br>${escapeHtml(client.address)}</div></div><div class="card"><div class="label">Proforma details</div><div class="data"><strong>Issued: ${issued}</strong><br>Valid until: ${validUntil}${documentDetails.clientReference ? `<br>Client reference: ${escapeHtml(documentDetails.clientReference)}` : ""}</div></div></section><table><thead><tr><th>Product / service</th><th>Qty</th><th>Unit price (tax incl.)</th><th>Amount (tax incl.)</th></tr></thead><tbody>${lines
        .filter((line) => line.description.trim())
        .map(
          (line) =>
            `<tr><td><strong>${escapeHtml(line.description)}</strong></td><td>${escapeHtml(line.quantity)} ${escapeHtml(line.unit)}</td><td>${money(Number(line.unitPrice))} RWF</td><td>${money(Number(line.quantity) * Number(line.unitPrice))} RWF</td></tr>`,
        )
        .join(
          "",
        )}</tbody></table><section style="margin:14px 0 0 auto;width:240px;font-size:9px"><div style="display:flex;justify-content:space-between;padding:3px 0"><span>Subtotal before VAT</span><span>${money(netSubtotal)} RWF</span></div><div style="display:flex;justify-content:space-between;padding:3px 0"><span>VAT included · 18%</span><span>${money(includedVat)} RWF</span></div></section><section class="total"><span>Total payable</span><span>${money(total)} RWF</span></section><div class="notes"><strong>Terms & notes</strong><br>${escapeHtml(notes)}</div><footer class="foot">${entity.name} · Quality · Service · Solutions</footer></main><script>window.onload=()=>window.print()</script></body></html>`,
    );
    popup.document.close();
  };
  const saveProforma = async (): Promise<SavedProforma | null> => {
    if (!client.name.trim() || (savedId && !documentDetails.number.trim()) || !lines.some((line) => line.description.trim() && Number(line.quantity) > 0)) {
      setError("Enter the client, a valid proforma number, and at least one line before saving.");
      return null;
    }
    try {
      setError("");
      const payload = { ...(documentDetails.number.trim() ? { proformaNumber: documentDetails.number.trim() } : {}), company, client, documentDetails, notes, lines };
      const response = savedId ? await api.put<{ data: SavedProforma }>(`/proformas/${savedId}`, payload) : await api.post<{ data: SavedProforma }>("/proformas", payload);
      const saved = response.data.data;
      setSavedId(saved._id);
      setDocumentDetails((current) => ({ ...current, number: saved.proformaNumber }));
      await loadSavedProformas();
      return saved;
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save proforma."); }
    return null;
  };
  const editSaved = (proforma: SavedProforma) => { setSavedId(proforma._id); setCompany(proforma.company || "cana_paints"); setClient({ name: proforma.client?.name || "", phone: proforma.client?.phone || "", email: proforma.client?.email || "", address: proforma.client?.address || "" }); setDocumentDetails({ number: proforma.proformaNumber, issueDate: proforma.documentDetails?.issueDate || new Date().toISOString().slice(0, 10), validUntil: proforma.documentDetails?.validUntil || "", clientReference: proforma.documentDetails?.clientReference || "", paymentTerms: proforma.documentDetails?.paymentTerms || "Payment before delivery" }); setNotes(proforma.notes || ""); setLines(proforma.lines?.length ? proforma.lines : [emptyLine()]); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const newProforma = () => { setSavedId(""); setCompany("cana_paints"); setClient({ name: "", phone: "", email: "", address: "" }); setDocumentDetails({ number: "", issueDate: new Date().toISOString().slice(0, 10), validUntil: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10), clientReference: "", paymentTerms: "Payment before delivery" }); setNotes("All prices are tax-inclusive. This proforma is valid for 7 days from the issue date."); setLines([emptyLine()]); setError(""); window.scrollTo({ top: 0, behavior: "smooth" }); };
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <Link
        to="/management/sales"
        className="inline-flex items-center gap-2 text-sm font-semibold text-gray-600 hover:text-red-600"
      >
        <ArrowLeft size={16} />
        Sales orders
      </Link>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4"><div><p className="cana-section-kicker">Sales workspace</p><h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-950">Proforma builder</h1></div><button type="button" onClick={newProforma} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50">New proforma</button></header>
      {error && (
        <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>
      )}
      <section className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex items-center justify-between"><h2 className="font-extrabold text-slate-950">Saved proformas</h2><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">{savedProformas.length}</span></div>{savedProformas.length ? <div className="mt-3 grid gap-2 md:grid-cols-2">{savedProformas.slice(0, 6).map((proforma) => <div key={proforma._id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"><div className="min-w-0"><p className="font-bold text-slate-900">{proforma.proformaNumber}</p><p className="truncate text-xs text-slate-500">{proforma.client?.name || "Client"} · {money(proforma.total || 0)} RWF</p></div><button type="button" onClick={() => editSaved(proforma)} className="shrink-0 rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Edit</button></div>)}</div> : null}</section>
      <div className="grid gap-4 lg:grid-cols-[.9fr_1.3fr]">
        <section className="space-y-4 rounded-xl border border-gray-200 bg-white p-4">
          <h2 className="font-bold">Document & client</h2>
          <label className="block text-sm font-semibold">
            Issue under
            <select
              value={company}
              onChange={(event) => setCompany(event.target.value as Company)}
              className="mt-2 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm"
            >
              <option value="cana_paints">CANA Paints</option>
              <option value="cana_services">CANA Services</option>
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-semibold text-gray-600">
              Proforma number
              <input
                value={documentDetails.number}
                placeholder="Assigned automatically when saved"
                onChange={(event) =>
                  setDocumentDetails({
                    ...documentDetails,
                    number: event.target.value,
                  })
                }
                className="mt-1.5 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm"
              />
            </label>
            <label className="text-xs font-semibold text-gray-600">
              Client reference{" "}
              <span className="font-normal text-gray-400">(optional)</span>
              <input
                value={documentDetails.clientReference}
                onChange={(event) =>
                  setDocumentDetails({
                    ...documentDetails,
                    clientReference: event.target.value,
                  })
                }
                className="mt-1.5 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm"
              />
            </label>
            <label className="text-xs font-semibold text-gray-600">
              Issue date
              <input
                type="date"
                value={documentDetails.issueDate}
                onChange={(event) =>
                  setDocumentDetails({
                    ...documentDetails,
                    issueDate: event.target.value,
                  })
                }
                className="mt-1.5 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm"
              />
            </label>
            <label className="text-xs font-semibold text-gray-600">
              Valid until
              <input
                type="date"
                value={documentDetails.validUntil}
                onChange={(event) =>
                  setDocumentDetails({
                    ...documentDetails,
                    validUntil: event.target.value,
                  })
                }
                className="mt-1.5 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm"
              />
            </label>
          </div>
          {(["name", "phone", "email", "address"] as const).map((field) => (
            <input
              key={field}
              value={client[field]}
              onChange={(event) =>
                setClient({ ...client, [field]: event.target.value })
              }
              placeholder={`Client ${field}${field === "name" ? " *" : ""}`}
              className="w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm"
            />
          ))}
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className="min-h-24 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm"
          />
          <div className="grid gap-2 sm:grid-cols-2"><button type="button" onClick={() => void saveProforma()} className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800">{savedId ? "Update" : "Save"}</button><button type="button" onClick={print} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-950 px-3 py-2.5 text-sm font-semibold text-white"><Printer size={16} />Print</button></div>
        </section>
        <section className="rounded-xl border border-gray-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-bold">Products & services</h2>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setLines((current) => [...current, emptyLine("catalogue")])} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-2 text-xs font-semibold text-gray-700"><Package size={14} />Product</button>
              <button type="button" onClick={() => setLines((current) => [...current, emptyLine("manual")])} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-2 text-xs font-semibold text-gray-700"><Plus size={14} />Manual item</button>
              <button type="button" onClick={() => setLines((current) => [...current, emptyLine("labour")])} className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-2 text-xs font-semibold text-white"><Plus size={14} />Painting labour</button>
            </div>
          </div>
          <div className="mt-5 space-y-3">
            {lines.map((line, index) => (
              <div
                key={index}
                className="rounded-xl border border-gray-200 bg-gray-50 p-3"
              >
                <div className="grid gap-2 sm:grid-cols-[1.55fr_.55fr_.65fr_.8fr_auto]">
                  <div className="space-y-2">
                    <label className="flex items-center gap-1 text-xs font-semibold text-gray-600">
                      <Package size={13} />
                      {line.kind === "labour" ? "Painting labour / service" : line.kind === "catalogue" ? "Catalogue product" : "Manual item"}
                    </label>
                    {line.kind !== "labour" && <select
                      value={line.productId}
                      onChange={(event) =>
                        chooseProduct(index, event.target.value)
                      }
                      className="w-full rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm"
                    >
                      <option value="">Manual item (not in catalogue)</option>
                      {products.map((product) => (
                        <option key={product._id} value={product._id}>
                          {product.name} · {product.code} ·{" "}
                          {money(product.price)} RWF/{product.unit}
                        </option>
                      ))}
                    </select>}
                    <input
                      value={line.description}
                      onChange={(event) =>
                        updateLine(index, {
                          description: event.target.value,
                          productId: "",
                          kind: line.kind === "catalogue" ? "manual" : line.kind,
                        })
                      }
                      placeholder={line.kind === "labour" ? "Labour description (e.g. wall preparation)" : "Product or service description"}
                      className="w-full rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm"
                    />
                  </div>
                  <input
                    type="number"
                    min="0"
                    value={line.quantity}
                    onChange={(event) =>
                      updateLine(index, { quantity: event.target.value })
                    }
                    placeholder="Qty"
                    className="self-end rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm"
                  />
                  <input
                    value={line.unit}
                    onChange={(event) =>
                      updateLine(index, { unit: event.target.value })
                    }
                    placeholder="Unit"
                    className="self-end rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm"
                  />
                  <input
                    type="number"
                    min="0"
                    value={line.unitPrice}
                    onChange={(event) =>
                      updateLine(index, { unitPrice: event.target.value })
                    }
                    placeholder="Tax-inclusive price"
                    className="self-end rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setLines((current) =>
                        current.filter((_, lineIndex) => lineIndex !== index),
                      )
                    }
                    title="Delete this line"
                    aria-label="Delete this proforma line"
                    className="self-end inline-flex items-center gap-1 rounded-lg border border-red-100 bg-red-50 px-2.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
                  >
                    <Trash2 size={17} />
                    <span className="hidden lg:inline">Delete</span>
                  </button>
                </div>
                {line.productId && (
                  <p className="mt-2 rounded-lg bg-white px-3 py-2 text-xs font-medium text-emerald-700">
                    <span className="block font-bold">
                      Selected product: {line.description}
                    </span>
                    <span className="block">
                      Catalogue code:{" "}
                      {products.find(
                        (product) => product._id === line.productId,
                      )?.code || "—"}{" "}
                      · Price used: {money(Number(line.unitPrice))} RWF per{" "}
                      {line.unit} · Tax included.
                    </span>
                  </p>
                )}
                {line.kind === "labour" && (
                  <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">Labour is priced separately from paint. Use m² for area-based painting work, or day for daily labour.</p>
                )}
                <p className="mt-2 text-right text-sm font-bold text-slate-900">Line total: {money(Number(line.quantity) * Number(line.unitPrice))} RWF</p>
              </div>
            ))}
          </div>
          <div className="mt-6 ml-auto max-w-xs border-t border-gray-200 pt-4 text-sm">
            <div className="flex justify-between text-xs text-slate-600"><span>Subtotal before VAT</span><span>{money(netSubtotal)} RWF</span></div>
            <div className="mt-1 flex justify-between text-xs text-slate-600"><span>VAT included · 18%</span><span>{money(includedVat)} RWF</span></div>
            <div className="mt-2 flex justify-between border-t border-slate-200 pt-2 text-lg font-bold">
              <span>Total payable</span>
              <span>{money(total)} RWF</span>
            </div>
            <p className="mt-1 text-right text-xs text-gray-500">
              Tax included in prices
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
