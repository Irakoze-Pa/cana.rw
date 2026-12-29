import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Archive,
  Boxes,
  CircleDollarSign,
  Layers,
  PackageCheck,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Truck,
} from "lucide-react";
import { Link } from "react-router-dom";
import RawMaterialModal from "../components/RawMaterialModal";
import RawMaterialTable from "../components/RawMaterialTable";
import { deleteRawMaterial, getRawMaterials } from "../services/rawMaterialService";
import type { RawMaterial } from "../types/rawMaterial.types";
import { printCanaDocument } from "../../utils/printCanaDocument";
import { useToast } from "@/context/toastContext";
import { useConfirmation } from "@/context/confirmationContext";

type MaterialGroup = "All" | "Raw materials" | "Packaging";

const isPackaging = (material: RawMaterial) => /^Packaging\b/i.test(material.category || "");
const availableOf = (material: RawMaterial) =>
  Number(material.availableQuantity ?? material.quantity ?? 0);
const priceOf = (material: RawMaterial) =>
  Number(material.currentPurchasePrice ?? material.costPerUnit ?? 0);
const quantityFormat = (value: number) =>
  new Intl.NumberFormat("en-RW", { maximumFractionDigits: 2 }).format(value || 0);
const money = (value: number) =>
  `${new Intl.NumberFormat("en-RW", { maximumFractionDigits: 0 }).format(value || 0)} RWF`;

export default function RawMaterialsPage() {
  const { toast } = useToast();
  const { confirm } = useConfirmation();
  const [materials, setMaterials] = useState<RawMaterial[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedMaterial, setSelectedMaterial] = useState<RawMaterial | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState<MaterialGroup>("All");

  const loadMaterials = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await getRawMaterials();
      setMaterials(Array.isArray(data) ? data : []);
    } catch (cause) {
      console.error("Failed to load raw materials:", cause);
      setError(cause instanceof Error ? cause.message : "Failed to load raw materials.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMaterials();
    const refresh = () => void loadMaterials();
    window.addEventListener("cana:stock-updated", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("cana:stock-updated", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [loadMaterials]);

  const activeMaterials = useMemo(
    () => materials.filter((material) => material.status === "Active"),
    [materials],
  );

  const summary = useMemo(() => {
    const packagingCount = activeMaterials.filter(isPackaging).length;
    const belowMinimum = activeMaterials.filter((material) => {
      const minimum = Number(material.minimumStock || 0);
      return minimum > 0 && availableOf(material) <= minimum;
    }).length;
    const needsSupplierOffer = activeMaterials.filter(
      (material) => material.currentPriceSource !== "supplier_offer",
    ).length;
    const inventoryValue = activeMaterials.reduce((total, material) => {
      const unitValue = Number(
        material.valuationCostPerUnit ??
          material.inventoryAverageCostPerUnit ??
          priceOf(material),
      );
      return total + Number(material.quantity || 0) * unitValue;
    }, 0);
    return {
      activeCount: activeMaterials.length,
      productionInputCount: activeMaterials.length - packagingCount,
      packagingCount,
      belowMinimum,
      needsSupplierOffer,
      inventoryValue,
    };
  }, [activeMaterials]);

  const visibleMaterials = useMemo(() => {
    const query = search.trim().toLowerCase();
    return activeMaterials
      .filter((material) => {
        const productName =
          typeof material.appliesToProduct === "string"
            ? ""
            : material.appliesToProduct?.name || "";
        const matchesSearch =
          !query ||
          [material.name, material.code, material.category, material.currentSupplier?.name, productName]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(query);
        const materialGroup = isPackaging(material) ? "Packaging" : "Raw materials";
        return matchesSearch && (group === "All" || materialGroup === group);
      })
      .sort((left, right) => {
        const groupOrder = Number(isPackaging(left)) - Number(isPackaging(right));
        return groupOrder || left.name.localeCompare(right.name);
      });
  }, [activeMaterials, search, group]);

  const handleAdd = () => {
    setError("");
    setSelectedMaterial(null);
    setModalOpen(true);
  };

  const handleEdit = (material: RawMaterial) => {
    setError("");
    setSelectedMaterial(material);
    setModalOpen(true);
  };

  const handleDelete = async (id: string) => {
    const confirmed = await confirm({
      title: "Delete raw material",
      description:
        "Delete this unused material and its setup records? Materials already used by formulas or production cannot be deleted.",
      confirmLabel: "Delete material",
      tone: "danger",
    });
    if (!confirmed) return;
    try {
      setError("");
      await deleteRawMaterial(id, true);
      await loadMaterials();
      toast("Raw material deleted.", "success");
    } catch (cause) {
      console.error("Failed to delete raw material:", cause);
      setError(cause instanceof Error ? cause.message : "Failed to delete raw material.");
    }
  };

  const handleSuccess = async () => {
    const message = selectedMaterial
      ? `${selectedMaterial.name} was updated.`
      : "Raw material was added to the catalogue.";
    setModalOpen(false);
    setSelectedMaterial(null);
    await loadMaterials();
    toast(message, "success");
  };

  const printRegister = () => {
    printCanaDocument({
      title: "Raw material register",
      reference: `RM-LIST-${new Date().toISOString().slice(0, 10)}`,
      details: [
        { label: "Group", value: group },
        { label: "Materials listed", value: visibleMaterials.length },
        { label: "Below minimum", value: summary.belowMinimum },
      ],
      table: {
        headers: ["Group", "Material", "Code", "Available", "Pack options", "Latest price", "Supplier"],
        rows: visibleMaterials.map((material) => {
          const productName =
            typeof material.appliesToProduct === "string"
              ? ""
              : material.appliesToProduct?.name || "";
          const packOptions = (material.packSizes || [])
            .filter((size) => Number(size) > 0)
            .map((size) => `${Math.floor(availableOf(material) / Number(size))} × ${quantityFormat(Number(size))} ${material.unit}`)
            .join(" or ") || "—";
          return [
            isPackaging(material) ? "Packaging" : "Raw materials",
            `${material.name}${productName ? ` · ${productName}` : ""}`,
            material.code,
            `${quantityFormat(availableOf(material))} ${material.unit}`,
            packOptions,
            priceOf(material) > 0 ? `${money(priceOf(material))} / ${material.unit}` : "No active price",
            material.currentSupplier?.name || "—",
          ];
        }),
      },
      notes:
        "Available quantity comes from the inventory ledger. Pack options show equivalent full packs for each configured capacity; where several capacities are listed, each is an alternative. The displayed purchase price is the current resolved supplier price.",
    });
  };

  const groupOptions: Array<{ value: MaterialGroup; label: string; count: number }> = [
    { value: "All", label: "All materials", count: summary.activeCount },
    { value: "Raw materials", label: "Production inputs", count: summary.productionInputCount },
    { value: "Packaging", label: "Packaging", count: summary.packagingCount },
  ];

  return (
    <div className="space-y-4 pb-6">
      <header className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[10px] font-extrabold uppercase tracking-[.16em] text-red-700">Procurement & materials</p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-950">Raw materials</h1>
          <p className="mt-1 text-xs text-slate-500">Material setup, current stock and supplier pricing.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void loadMaterials()}
            disabled={loading}
            aria-label="Refresh raw materials"
            className="grid h-10 w-10 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-slate-400 disabled:opacity-50"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
          </button>
          <button
            type="button"
            onClick={printRegister}
            disabled={loading || visibleMaterials.length === 0}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:border-slate-400 disabled:opacity-40"
          >
            <Printer size={15} /> Print list
          </button>
          <button
            type="button"
            onClick={handleAdd}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-red-700 px-3.5 text-xs font-bold text-white hover:bg-red-800"
          >
            <Plus size={16} /> Add material
          </button>
        </div>
      </header>

      <nav aria-label="Raw-material tools" className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5">
        <Link to="/management/raw-materials" aria-current="page" className="inline-flex h-9 items-center gap-2 rounded-lg bg-slate-950 px-3 text-xs font-bold text-white">
          <Boxes size={14} /> Catalogue
        </Link>
        <Link to="/management/inventory" className="inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-bold text-slate-600 hover:bg-slate-100">
          <Archive size={14} /> Inventory
        </Link>
        <Link to="/management/supplier-materials" className="inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-bold text-slate-600 hover:bg-slate-100">
          <Truck size={14} /> Supplier prices
        </Link>
        <Link to="/management/raw-materials/lots" className="inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-bold text-slate-600 hover:bg-slate-100">
          <Layers size={14} /> Received lots
        </Link>
      </nav>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-semibold text-red-800">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      <section aria-label="Raw-material summary" className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Active materials" value={summary.activeCount} icon={<Boxes size={16} />} loading={loading} />
        <SummaryCard label="Below minimum" value={summary.belowMinimum} icon={<AlertTriangle size={16} />} tone={summary.belowMinimum > 0 ? "warning" : "default"} loading={loading} />
        <SummaryCard label="Needs supplier offer" value={summary.needsSupplierOffer} icon={<PackageCheck size={16} />} tone={summary.needsSupplierOffer > 0 ? "warning" : "default"} loading={loading} />
        <SummaryCard label="Estimated stock value" value={money(summary.inventoryValue)} icon={<CircleDollarSign size={16} />} loading={loading} />
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search material, code or supplier"
              aria-label="Search raw materials"
              className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs outline-none focus:border-slate-400"
            />
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter material group">
            {groupOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={group === option.value}
                onClick={() => setGroup(option.value)}
                className={`rounded-lg px-3 py-2 text-[11px] font-bold ${group === option.value ? "bg-slate-950 text-white" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}
              >
                {option.label} <span className={group === option.value ? "text-slate-300" : "text-slate-400"}>{option.count}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 bg-slate-50 px-3 py-2 text-[10px] text-slate-500 sm:px-4">
          <span><b className="text-slate-800">{visibleMaterials.length}</b> materials shown</span>
          <span className="text-right">Stock is measured in each material’s unit. Pack counts are equivalents.</span>
        </div>
        <RawMaterialTable
          materials={visibleMaterials}
          loading={loading}
          onEdit={handleEdit}
          onDelete={handleDelete}
          hasSearch={Boolean(search.trim()) || group !== "All"}
        />
      </section>

      <RawMaterialModal
        isOpen={modalOpen}
        material={selectedMaterial}
        onClose={() => {
          setModalOpen(false);
          setSelectedMaterial(null);
        }}
        onSuccess={handleSuccess}
      />
    </div>
  );
}

function SummaryCard({
  label,
  value,
  icon,
  loading,
  tone = "default",
}: {
  label: string;
  value: string | number;
  icon: ReactNode;
  loading: boolean;
  tone?: "default" | "warning";
}) {
  const warning = tone === "warning";
  return (
    <div className={`rounded-xl border bg-white px-3.5 py-3 ${warning ? "border-amber-200" : "border-slate-200"}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-extrabold uppercase tracking-[.1em] text-slate-500">{label}</p>
        <span className={warning ? "text-amber-700" : "text-slate-400"}>{icon}</span>
      </div>
      <p className={`mt-1.5 truncate text-lg font-black tabular-nums ${warning ? "text-amber-900" : "text-slate-950"}`}>
        {loading ? "—" : value}
      </p>
    </div>
  );
}
