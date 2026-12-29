import type { ReactNode } from "react";
import { Fragment } from "react";
import { Package, Pencil, Trash2 } from "lucide-react";
import type { RawMaterial } from "../types/rawMaterial.types";

interface RawMaterialTableProps {
  materials: RawMaterial[];
  loading?: boolean;
  onEdit: (material: RawMaterial) => void;
  onDelete: (id: string) => void;
  hasSearch?: boolean;
}

const formatNumber = (value: number) =>
  new Intl.NumberFormat("en-RW", { maximumFractionDigits: 2 }).format(value || 0);
const money = (value: number) => `${new Intl.NumberFormat("en-RW", { maximumFractionDigits: 0 }).format(value || 0)} RWF`;
const groupOf = (material: RawMaterial) =>
  /^Packaging\b/i.test(material.category || "") ? "Packaging" : "Raw materials";
const availableOf = (material: RawMaterial) =>
  Number(material.availableQuantity ?? material.quantity ?? 0);

function packLines(material: RawMaterial) {
  const quantity = availableOf(material);
  const sizes = [...new Set((material.packSizes || []).map(Number).filter((size) => size > 0))];
  if (!sizes.length) return [];
  return sizes.map((size) => {
    const fullPacks = Math.floor(quantity / size);
    const loose = Number((quantity - fullPacks * size).toFixed(3));
    return `${formatNumber(fullPacks)} × ${formatNumber(size)} ${material.unit}${loose > 0.001 ? ` + ${formatNumber(loose)} ${material.unit} loose` : ""}`;
  });
}

function stockState(material: RawMaterial) {
  const quantity = availableOf(material);
  const minimum = Number(material.minimumStock || 0);
  if (quantity <= 0) return { label: "Out of stock", tone: "red" as const };
  if (minimum > 0 && quantity <= minimum) return { label: "Below minimum", tone: "amber" as const };
  return { label: "In stock", tone: "green" as const };
}

function priceSource(material: RawMaterial) {
  if (material.currentPriceSource === "supplier_offer") {
    return material.currentSupplier?.name ? `Offer · ${material.currentSupplier.name}` : "Current supplier offer";
  }
  if (material.currentPriceSource === "inventory_average") return "Inventory average fallback";
  if (material.currentPriceSource === "material_setup") return "Setup fallback";
  return "No current supplier price";
}

function RawMaterialTable({
  materials,
  loading = false,
  onEdit,
  onDelete,
  hasSearch = false,
}: RawMaterialTableProps) {
  if (loading) {
    return (
      <div className="flex min-h-56 items-center justify-center bg-white">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-200 border-t-red-700" />
          Loading materials…
        </div>
      </div>
    );
  }

  if (materials.length === 0) {
    return (
      <div className="flex min-h-56 flex-col items-center justify-center px-5 text-center">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-slate-100 text-slate-500">
          <Package size={20} />
        </span>
        <p className="mt-3 text-sm font-extrabold text-slate-900">
          {hasSearch ? "No matching materials" : "No active raw materials"}
        </p>
        <p className="mt-1 text-xs text-slate-500">
          {hasSearch ? "Try another name, code or group." : "Add a material to start building the catalogue."}
        </p>
      </div>
    );
  }

  const groups = [
    { key: "Raw materials", items: materials.filter((material) => groupOf(material) === "Raw materials") },
    { key: "Packaging", items: materials.filter((material) => groupOf(material) === "Packaging") },
  ].filter((entry) => entry.items.length > 0);

  return (
    <>
      <div className="divide-y divide-slate-100 xl:hidden">
        {groups.map((group) => (
          <section key={group.key}>
            <div className="bg-slate-50 px-3 py-2 text-[10px] font-extrabold uppercase tracking-[.12em] text-slate-600">
              {group.key} <span className="ml-1 text-slate-400">{group.items.length}</span>
            </div>
            <div className="divide-y divide-slate-100">
              {group.items.map((material) => (
                <MaterialCard key={material._id} material={material} onEdit={onEdit} onDelete={onDelete} />
              ))}
            </div>
          </section>
        ))}
      </div>

      <div className="hidden xl:block">
        <table className="w-full table-fixed text-left">
          <colgroup>
            <col className="w-[22%]" />
            <col className="w-[15%]" />
            <col className="w-[24%]" />
            <col className="w-[24%]" />
            <col className="w-[9%]" />
            <col className="w-[6%]" />
          </colgroup>
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr>
              {[
                ["Material", "px-4"],
                ["Category", "px-3"],
                ["Available stock", "px-3"],
                ["Current price", "px-3"],
                ["Status", "px-3"],
                ["", "px-2"],
              ].map(([label, padding]) => (
                <th key={label || "actions"} className={`${padding} py-2.5 text-[9px] font-extrabold uppercase tracking-[.1em] text-slate-500`}>
                  {label || <span className="sr-only">Actions</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {groups.map((group) => (
              <Fragment key={group.key}>
                <tr className="bg-slate-50/80">
                  <td colSpan={6} className="px-4 py-2 text-[10px] font-extrabold uppercase tracking-[.12em] text-slate-600">
                    {group.key} <span className="ml-1 text-slate-400">{group.items.length}</span>
                  </td>
                </tr>
                {group.items.map((material) => {
                  const state = stockState(material);
                  return (
                    <tr key={material._id} className="align-top transition hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <MaterialName material={material} />
                      </td>
                      <td className="px-3 py-3">
                        <span className="block truncate text-[11px] font-medium text-slate-600" title={material.category}>{material.category}</span>
                        {material.appliesToProduct && <LinkedProduct material={material} />}
                      </td>
                      <td className="px-3 py-3">
                        <StockDetails material={material} compact />
                      </td>
                      <td className="px-3 py-3">
                        <PriceDetails material={material} compact />
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge label={state.label} tone={state.tone} />
                      </td>
                      <td className="px-2 py-3">
                        <Actions material={material} onEdit={onEdit} onDelete={onDelete} />
                      </td>
                    </tr>
                  );
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function MaterialCard({
  material,
  onEdit,
  onDelete,
}: {
  material: RawMaterial;
  onEdit: (material: RawMaterial) => void;
  onDelete: (id: string) => void;
}) {
  const state = stockState(material);
  return (
    <article className="px-3 py-3.5 sm:px-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <MaterialName material={material} />
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] text-slate-500">{material.category}</span>
            {material.appliesToProduct && <LinkedProduct material={material} />}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <StatusBadge label={state.label} tone={state.tone} />
          <Actions material={material} onEdit={onEdit} onDelete={onDelete} />
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-slate-50 px-2.5 py-2">
          <p className="text-[9px] font-extrabold uppercase tracking-wide text-slate-500">Available</p>
          <StockDetails material={material} />
        </div>
        <div className="rounded-lg bg-slate-50 px-2.5 py-2">
          <p className="text-[9px] font-extrabold uppercase tracking-wide text-slate-500">Current price</p>
          <PriceDetails material={material} />
        </div>
      </div>
    </article>
  );
}

function MaterialName({ material }: { material: RawMaterial }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-xs font-extrabold text-slate-950" title={material.name}>{material.name}</p>
      <p className="mt-0.5 truncate text-[10px] font-medium text-slate-400">{material.code}</p>
    </div>
  );
}

function LinkedProduct({ material }: { material: RawMaterial }) {
  const name = typeof material.appliesToProduct === "string"
    ? "Product linked"
    : material.appliesToProduct?.name || "Product linked";
  return <span className="inline-flex max-w-full truncate rounded bg-red-50 px-1.5 py-0.5 text-[9px] font-bold text-red-700" title={name}>Sticker · {name}</span>;
}

function StockDetails({ material, compact = false }: { material: RawMaterial; compact?: boolean }) {
  const quantity = availableOf(material);
  const minimum = Number(material.minimumStock || 0);
  const packs = packLines(material);
  return (
    <div className={compact ? "min-w-0" : "mt-0.5"}>
      <p className={`font-extrabold tabular-nums ${quantity <= 0 ? "text-red-700" : "text-slate-950"} ${compact ? "text-xs" : "text-sm"}`}>
        {formatNumber(quantity)} <span className="text-[10px] font-bold text-slate-500">{material.unit}</span>
      </p>
      <p className="mt-0.5 text-[9px] leading-4 text-slate-500">
        Minimum: {minimum > 0 ? `${formatNumber(minimum)} ${material.unit}` : "not set"}
      </p>
      {packs.length > 0 && (
        <div className="mt-1 text-[9px] leading-4 text-slate-500">
          <span className="font-semibold text-slate-600">Pack equivalent: </span>
          {packs.map((line, index) => <span key={line}>{index > 0 ? " or " : ""}{line}</span>)}
        </div>
      )}
    </div>
  );
}

function PriceDetails({ material, compact = false }: { material: RawMaterial; compact?: boolean }) {
  const price = Number(material.currentPurchasePrice ?? material.costPerUnit ?? 0);
  return (
    <div className="min-w-0">
      <p className={`truncate font-extrabold tabular-nums ${compact ? "text-xs" : "text-sm"} ${price > 0 ? "text-slate-950" : "text-amber-800"}`}>
        {price > 0 ? `${money(price)} / ${material.unit}` : "Price needed"}
      </p>
      <p className="mt-0.5 truncate text-[9px] text-slate-500" title={priceSource(material)}>{priceSource(material)}</p>
    </div>
  );
}

function StatusBadge({ label, tone }: { label: string; tone: "green" | "amber" | "red" }) {
  const classes = tone === "red"
    ? "bg-red-50 text-red-800"
    : tone === "amber"
      ? "bg-amber-50 text-amber-900"
      : "bg-emerald-50 text-emerald-800";
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-1 text-[9px] font-extrabold ${classes}`}>{label}</span>;
}

function Actions({
  material,
  onEdit,
  onDelete,
}: {
  material: RawMaterial;
  onEdit: (material: RawMaterial) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="flex items-center gap-0.5">
      <IconButton label={`Edit ${material.name}`} onClick={() => onEdit(material)}>
        <Pencil size={14} />
      </IconButton>
      <IconButton label={`Delete ${material.name}`} onClick={() => onDelete(material._id)} danger>
        <Trash2 size={14} />
      </IconButton>
    </div>
  );
}

function IconButton({
  label,
  onClick,
  children,
  danger = false,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`grid h-8 w-8 place-items-center rounded-lg transition ${danger ? "text-slate-400 hover:bg-red-50 hover:text-red-700" : "text-slate-500 hover:bg-slate-100 hover:text-slate-950"}`}
    >
      {children}
    </button>
  );
}

export default RawMaterialTable;
