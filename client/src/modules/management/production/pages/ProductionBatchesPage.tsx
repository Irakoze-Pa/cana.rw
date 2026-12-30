import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CalendarDays,
  Calculator,
  CheckCircle2,
  ClipboardList,
  Eye,
  Factory,
  Loader2,
  PackageCheck,
  Pause,
  Play,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  XCircle,
} from "lucide-react";

import ProductionBatchModal from "../components/ProductionBatchModal";
import ProductionBatchDetailsModal from "../components/ProductionBatchDetailsModal";

import {
  createProductionBatch,
  deleteProductionBatch,
  getProductionBatchById,
  getProductionBatches,
  revalueProductionBatchCost,
  updateProductionBatch,
} from "../services/productionBatch.service";

import type {
  CreateProductionBatchData,
  ProductionBatch,
  ProductionBatchStatus,
} from "../types/productionBatch.types";
import { printCanaDocument } from "../../utils/printCanaDocument";
import { useConfirmation } from "@/context/confirmationContext";
import { getMaterialConsumptions } from "../../rawMaterialConsumption/services/materialConsumption.service";
import { getFormulaById } from "../../formula/services/formula.service";
import { useToast } from "@/context/toastContext";

// =====================================================
// STATUS STYLE
// =====================================================

function getStatusClass(status: ProductionBatchStatus): string {
  switch (status) {
    case "Planned":
      return "bg-slate-100 text-slate-700";

    case "Ready":
      return "bg-slate-100 text-slate-700";

    case "In Progress":
      return "bg-amber-50 text-amber-800";

    case "Paused":
      return "bg-slate-100 text-slate-600";

    case "Completed":
      return "bg-emerald-50 text-emerald-700";

    case "Cancelled":
      return "bg-red-100 text-red-700";

    default:
      return "bg-gray-100 text-gray-700";
  }
}

// =====================================================
// FORMAT DATE
// =====================================================

function formatDate(date?: string): string {
  if (!date) {
    return "-";
  }

  const parsedDate = new Date(date);

  if (Number.isNaN(parsedDate.getTime())) {
    return "-";
  }

  return parsedDate.toLocaleDateString();
}

// =====================================================
// FORMAT NUMBER
// =====================================================

function formatNumber(value?: number): string {
  return Number(value ?? 0).toLocaleString(undefined, {
    maximumFractionDigits: 2,
  });
}

function formatMoney(value?: number): string {
  return `${Number(value || 0).toLocaleString("en-RW", { maximumFractionDigits: 2 })} RWF`;
}

function getPackBreakdown(quantityKg?: number, packSizeKg = 30) {
  const kilograms = Math.max(0, Number(quantityKg || 0));
  const size = Math.max(0.001, Number(packSizeKg || 30));
  const fullPacks = Math.floor(kilograms / size);
  const remainderKg = kilograms - fullPacks * size;

  return {
    fullPacks,
    exactPacks: kilograms / size,
    remainderKg,
  };
}

function formatPackOutput(quantityKg?: number, packSizeKg = 30): string {
  const { fullPacks, remainderKg } = getPackBreakdown(quantityKg, packSizeKg);

  return remainderKg > 0
    ? `${formatNumber(fullPacks)} full packs + ${formatNumber(remainderKg)} kg`
    : `${formatNumber(fullPacks)} packs`;
}

// =====================================================
// CAN DELETE
// =====================================================

function canDeleteBatch(batch: ProductionBatch): boolean {
  return batch.status === "Planned";
}

function batchNeedsCostReview(batch: ProductionBatch): boolean {
  if (batch.status !== "Completed") return false;
  const outputs = Array.isArray(batch.outputs) ? batch.outputs : [];
  if (outputs.length) {
    const producedOutputs = outputs.filter(
      (output) => Number(output.actualQuantity || output.plannedQuantity || 0) > 0,
    );
    return !batch.costedAt || producedOutputs.some(
      (output) => Number(output.allocatedCost || 0) <= 0 || Number(output.costPerPack || 0) <= 0,
    );
  }
  const product = typeof batch.product === "object" ? batch.product : undefined;
  const hasPackSize = Number(product?.packSizeKg || 0) > 0;
  return (
    !batch.costedAt ||
    Number(batch.totalActualCost || 0) <= 0 ||
    Number(batch.costPerKg || 0) <= 0 ||
    (hasPackSize && Number(batch.costPerPack || 0) <= 0)
  );
}

async function printBatchRecord(batch: ProductionBatch) {
  const product = typeof batch.product === "object" ? batch.product : undefined;
  const formulaId = typeof batch.formula === "object" ? batch.formula._id : batch.formula;
  const packSizeKg = Number(product?.packSizeKg || 30);
  const packLabel = product?.unit || `${formatNumber(packSizeKg)} kg`;
  const [consumptions, formula] = await Promise.all([
    getMaterialConsumptions({ productionBatch: batch._id }),
    formulaId
      ? getFormulaById(formulaId).catch(() => null)
      : Promise.resolve(null),
  ]);
  const consumption = consumptions.find(
    (record) => record.status !== "Cancelled",
  );
  const outputVariance =
    Number(batch.actualQuantity || 0) - Number(batch.plannedQuantity || 0);
  const outputYield =
    Number(batch.plannedQuantity || 0) > 0
      ? (Number(batch.actualQuantity || 0) /
          Number(batch.plannedQuantity || 0)) *
        100
      : 0;
  const plannedPacks = getPackBreakdown(batch.plannedQuantity, packSizeKg);
  const batchOutputs = Array.isArray(batch.outputs) ? batch.outputs : [];
  let printableMaterialSubtotal = 0;
  const savedCostLines = Array.isArray(batch.materialCostLines) ? batch.materialCostLines : [];
  const materialRows = savedCostLines.length
    ? savedCostLines.map((line, index) => {
        printableMaterialSubtotal += Number(line.totalCost || 0);
        return [
          index + 1,
          `${line.rawMaterialName}${line.rawMaterialCode ? ` · ${line.rawMaterialCode}` : ""}${line.quantitySource === "pack_output" ? " · Packaging" : ""}`,
          `${formatNumber(line.quantity)} ${line.unit}`,
          formatMoney(line.unitPrice),
          formatMoney(line.totalCost),
        ];
      })
    : (consumption?.items || []).map((item, index) => {
        return [
          index + 1,
          `${item.rawMaterialName}${item.rawMaterialCode ? ` · ${item.rawMaterialCode}` : ""}`,
          `${formatNumber(item.actualQuantity || item.issuedQuantity)} ${item.unit}`,
          "—",
          "—",
        ];
      });
  const effectiveMaterialCost = savedCostLines.length
    ? printableMaterialSubtotal
    : Number(batch.actualMaterialCost || 0);
  const completeProductionCost =
    effectiveMaterialCost +
    Number(batch.allocatedLaborCost || formula?.laborCost || 0) +
    Number(batch.allocatedEnergyCost || formula?.energyCost || 0) +
    Number(batch.allocatedOtherCost || formula?.otherCost || 0);
  const completeCostPerKg = Number(batch.actualQuantity || 0) > 0
    ? completeProductionCost / Number(batch.actualQuantity)
    : 0;
  const calculatedCostPerPack = completeCostPerKg * packSizeKg;

  if (materialRows.length) {
    materialRows.push([
      "",
      "MATERIALS SUBTOTAL",
      "",
      "",
      formatMoney(effectiveMaterialCost),
    ]);
  }

  printCanaDocument({
    title: "Production & Cost Record",
    reference: batch.batchNo || batch.batchNumber,
    status:
      batch.status === "Completed"
        ? "Completed · stock posted"
        : `${batch.status} · working record`,
    issueDate: batch.endDate || batch.costedAt || undefined,
    brandLine: "CANA Paints · Production Control",
    orientation: "portrait",
    details: [
      {
        label: "Product",
        value: batchOutputs.length ? batchOutputs.map((output) => output.productName).join(" + ") : `${batch.productName} · ${batch.productCode}`,
      },
      {
        label: "Formula",
        value: `${batch.formulaName} · ${batch.formulaCode} v${batch.formulaVersion}`,
      },
      ...(batch.costFormulaName
        ? [{
            label: "Latest costing formula",
            value: `${batch.costFormulaName} · ${batch.costFormulaCode || "Formula"} v${batch.costFormulaVersion || 1}`,
          }]
        : []),
      {
        label: "Planned output",
        value: `${formatNumber(batch.plannedQuantity)} ${batch.unit}`,
      },
      {
        label: "Actual output",
        value: `${formatNumber(batch.actualQuantity)} ${batch.unit}`,
      },
      {
        label: "Pack size",
        value: `${packLabel} per pack`,
      },
      {
        label: "Actual packs produced",
        value: formatPackOutput(batch.actualQuantity, packSizeKg),
      },
      { label: "Start date", value: formatDate(batch.startDate) },
      { label: "Completion date", value: formatDate(batch.endDate) },
      { label: "Supervisor", value: batch.supervisorName },
      {
        label: "Material issue reference",
        value: consumption?.consumptionNo || "Not issued",
      },
      {
        label: "Issued materials cost",
        value: materialRows.length || batch.costedAt
          ? formatMoney(effectiveMaterialCost)
          : "Pending material pricing",
      },
      {
        label: "Labour cost",
        value: batch.costedAt
          ? formatMoney(batch.allocatedLaborCost || formula?.laborCost || 0)
          : "Pending completion",
      },
      {
        label: "Energy cost",
        value: batch.costedAt
          ? formatMoney(batch.allocatedEnergyCost || formula?.energyCost || 0)
          : "Pending completion",
      },
      {
        label: "Production overhead & other expenses",
        value: batch.costedAt
          ? formatMoney(batch.allocatedOtherCost || formula?.otherCost || 0)
          : "Pending completion",
      },
      {
        label: "Total actual batch cost",
        value: batch.costedAt
          ? formatMoney(completeProductionCost)
          : "Pending completion",
      },
      {
        label: "Actual cost per kg",
        value: batch.costedAt
          ? `${formatMoney(completeCostPerKg)} / kg`
          : "Pending completion",
      },
      ...(calculatedCostPerPack > 0
        ? [
            {
              label: `Actual cost per ${packLabel} pack`,
              value: formatMoney(calculatedCostPerPack),
            },
          ]
        : []),
    ],
    tables: [
      ...(batchOutputs.length ? [{
        title: "Finished-output posting",
        table: {
          headers: ["Finished product", "Packs", "Pack size", "Quantity", "Allocated cost", "Cost / pack"],
          rows: batchOutputs.map((output) => [
            output.productName,
            formatNumber(output.actualPacks || output.plannedPacks),
            `${formatNumber(output.packSizeKg)} kg`,
            `${formatNumber(output.actualQuantity || output.plannedQuantity)} kg`,
            Number(output.allocatedCost || 0) > 0 ? formatMoney(output.allocatedCost || 0) : "Pending completion",
            Number(output.costPerPack || 0) > 0 ? formatMoney(output.costPerPack || 0) : "Pending completion",
          ]),
        },
      }] : []),
      ...(materialRows.length ? [{
          title: "Raw-material consumption and cost",
          table: {
            headers: [
              "#",
              "Raw material",
              "Quantity consumed",
              "Unit cost",
              "Total cost",
            ],
            rows: materialRows,
          },
        }] : []),
    ],
    notes: [
      batch.notes?.trim(),
      batch.costedAt
        ? `Cost record updated ${formatDate(batch.costedAt)}. Material quantities and prices come from the posted production issues and returns. A current supplier offer, inventory average, or setup price is used only when an older issue has no saved cost.`
        : "Cost remains provisional until material consumption is confirmed and the batch is completed.",
      batch.costPriceFallbackMaterials?.length
        ? `Price fallback used for: ${batch.costPriceFallbackMaterials.join(", ")}.`
        : "All consumed materials were valued from their saved production-issue costs.",
      !materialRows.length
        ? "No active raw-material consumption record was available for this batch."
        : `Production cost includes consumed materials, labour, energy, and all production overhead/other expenses recorded in the formula. Planned pack equivalent: ${formatNumber(plannedPacks.exactPacks)} packs. Output variance: ${outputVariance > 0 ? "+" : ""}${formatNumber(outputVariance)} ${batch.unit}; yield: ${formatNumber(outputYield)}%.`,
    ]
      .filter(Boolean)
      .join(" "),
    approval: {
      status:
        batch.status === "Completed"
          ? "Approved production record"
          : "Internal working record",
      signatoryName: "KABANDA Fred",
      signatoryTitle: "Managing Director",
    },
  });

  return batch;
}

// =====================================================
// PAGE
// =====================================================

const ProductionBatchesPage = () => {
  const { confirm } = useConfirmation();
  const { toast } = useToast();
  const navigate = useNavigate();
  // =================================================
  // DATA
  // =================================================

  const [batches, setBatches] = useState<ProductionBatch[]>([]);

  // =================================================
  // LOADING
  // =================================================

  const [loading, setLoading] = useState(true);

  const [refreshing, setRefreshing] = useState(false);

  // =================================================
  // FILTERS
  // =================================================

  const [search, setSearch] = useState("");

  const [statusFilter, setStatusFilter] = useState<
    ProductionBatchStatus | "All"
  >("All");

  // =================================================
  // MODALS
  // =================================================

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);

  const [selectedBatch, setSelectedBatch] = useState<ProductionBatch | null>(
    null,
  );

  // =================================================
  // LOAD DATA
  // =================================================

  const loadData = async (refresh = false) => {
    try {
      if (refresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      const batchList = await getProductionBatches();

      setBatches(Array.isArray(batchList) ? batchList : []);
    } catch (error) {
      console.error("Load Production Batches Error:", error);

      alert(
        error instanceof Error
          ? error.message
          : "Failed to load production batches.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  // =================================================
  // INITIAL LOAD
  // =================================================

  useEffect(() => {
    loadData();
  }, []);

  // =================================================
  // FILTERED BATCHES
  // =================================================

  const filteredBatches = useMemo(() => {
    const term = search.trim().toLowerCase();

    return batches.filter((batch) => {
      const matchesSearch =
        !term ||
        String(batch.batchNo ?? "")
          .toLowerCase()
          .includes(term) ||
        String(batch.batchNumber ?? "")
          .toLowerCase()
          .includes(term) ||
        String(batch.lotNumber ?? "")
          .toLowerCase()
          .includes(term) ||
        String(batch.productName ?? "")
          .toLowerCase()
          .includes(term) ||
        String(batch.productCode ?? "")
          .toLowerCase()
          .includes(term) ||
        String(batch.formulaName ?? "")
          .toLowerCase()
          .includes(term) ||
        String(batch.formulaCode ?? "")
          .toLowerCase()
          .includes(term);

      const matchesStatus =
        statusFilter === "All" || batch.status === statusFilter;

      return matchesSearch && matchesStatus;
    });
  }, [batches, search, statusFilter]);

  const operationalSummary = useMemo(() => {
    const active = batches.filter((batch) =>
      ["Planned", "Ready", "In Progress", "Paused"].includes(batch.status),
    );
    const awaitingMaterialIssue = batches.filter((batch) =>
      ["Planned", "Ready"].includes(batch.status),
    ).length;
    const awaitingOutput = batches.filter((batch) =>
      ["In Progress", "Paused"].includes(batch.status),
    ).length;
    const completedOutput = batches
      .filter((batch) => batch.status === "Completed")
      .reduce((total, batch) => total + Number(batch.actualQuantity || 0), 0);
    const costReviewCount = batches.filter(batchNeedsCostReview).length;

    return {
      active: active.length,
      awaitingMaterialIssue,
      awaitingOutput,
      completedOutput,
      costReviewCount,
    };
  }, [batches]);

  // =================================================
  // CREATE
  // =================================================

  const handleCreate = async (data: CreateProductionBatchData) => {
    try {
      await createProductionBatch(data);

      setIsCreateModalOpen(false);

      await loadData(true);
    } catch (error) {
      console.error("Create Production Batch Error:", error);

      throw error;
    }
  };

  const openMaterialConsumption = async (batch: ProductionBatch) => {
    const consumptions = await getMaterialConsumptions({
      productionBatch: batch._id,
    });
    const consumption = consumptions.find(
      (record) => record.status !== "Cancelled",
    );

    if (!consumption) {
      throw new Error(
        batch.status === "Planned" || batch.status === "Ready"
          ? "The batch formula could not be prepared. Refresh the page and try again."
          : "No raw-material consumption record exists for this batch.",
      );
    }

    navigate(
      `/management/production/consumption/${consumption._id}`,
    );
  };

  const changeBatchStatus = async (
    batch: ProductionBatch,
    nextStatus: ProductionBatchStatus,
  ) => {
    try {
      if (nextStatus === "In Progress" && batch.status === "Ready") {
        const approved = await confirm({
          title: "Start production batch",
          description: `Start ${batch.batchNo} using its saved batch formula based on ${batch.formulaCode} v${batch.formulaVersion}?`,
          confirmLabel: "Start production",
          tone: "primary",
        });
        if (!approved) return;
      }
      if (nextStatus === "Cancelled") {
        const approved = await confirm({
          title: "Cancel production batch",
          description: `Cancel ${batch.batchNo}? The record will remain in production history.`,
          confirmLabel: "Cancel batch",
          tone: "danger",
        });
        if (!approved) return;
      }
      await updateProductionBatch(batch._id, { status: nextStatus });
      await loadData(true);
    } catch (error) {
      alert(
        error instanceof Error ? error.message : "Failed to update the batch.",
      );
    }
  };

  // =================================================
  // VIEW
  // =================================================

  const handleView = async (batch: ProductionBatch) => {
    try {
      const freshBatch = await getProductionBatchById(batch._id);

      setSelectedBatch(freshBatch);

      setIsDetailsModalOpen(true);
    } catch (error) {
      console.error("Get Production Batch Error:", error);

      alert(
        error instanceof Error
          ? error.message
          : "Failed to load production batch.",
      );
    }
  };

  // =================================================
  // DELETE
  // =================================================

  const handleDelete = async (batch: ProductionBatch) => {
    if (!canDeleteBatch(batch)) {
      alert("Only Planned production batches can be deleted. Started, completed and cancelled records remain for audit history.");

      return;
    }

    const confirmed = await confirm({
      title: "Delete production batch",
      description: `Delete ${batch.batchNo}? This cannot be undone.`,
      confirmLabel: "Delete batch",
      tone: "danger",
    });

    if (!confirmed) {
      return;
    }

    try {
      await deleteProductionBatch(batch._id);

      if (selectedBatch?._id === batch._id) {
        setSelectedBatch(null);
      }

      await loadData(true);
    } catch (error) {
      console.error("Delete Production Batch Error:", error);

      alert(
        error instanceof Error
          ? error.message
          : "Failed to delete production batch.",
      );
    }
  };

  const handleRevalueCost = async (batch: ProductionBatch) => {
    const approved = await confirm({
      title: "Rebuild production cost",
      description: `Recalculate ${batch.batchNo} from its posted material issues and returns, recorded output, and saved production overhead. This updates cost records only; it does not change posted stock quantities.`,
      confirmLabel: "Rebuild cost",
      tone: "warning",
    });
    if (!approved) return;
    try {
      const updated = await revalueProductionBatchCost(batch._id);
      if (selectedBatch?._id === batch._id) setSelectedBatch(updated);
      await loadData(true);
      toast(`${batch.batchNo} production cost was rebuilt.`, "success");
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Unable to rebuild this batch cost.", "error");
    }
  };

  // =================================================
  // RENDER
  // =================================================

  return (
    <div className="w-full min-w-0 max-w-full space-y-4">
      {/* =================================================
          HEADER
      ================================================= */}

      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-2xl bg-red-100 p-3 text-red-600">
            <Factory size={22} />
          </div>

          <div>
            <p className="cana-section-kicker">Production control</p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-950">
              Production Batches
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => loadData(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw size={16} className={refreshing ? "animate-spin" : ""} />
            Refresh
          </button>

          <button
            type="button"
            onClick={() => setIsCreateModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-red-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-red-600"
          >
            <Plus size={17} />
            New Production Batch
          </button>
        </div>
      </div>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <OperationalMetric
          label="Active batches"
          value={operationalSummary.active}
          detail="Open production work"
        />
        <OperationalMetric
          label="Ready to issue"
          value={operationalSummary.awaitingMaterialIssue}
          detail="Set recipe and issue materials"
        />
        <OperationalMetric
          label="Awaiting output"
          value={operationalSummary.awaitingOutput}
          detail="Record actual output to complete"
        />
        <OperationalMetric
          label="Completed output"
          value={`${formatNumber(operationalSummary.completedOutput)} kg`}
          detail="Posted to Production Store"
        />
        <OperationalMetric
          label="Cost needs review"
          value={operationalSummary.costReviewCount}
          detail="Completed batches with missing cost data"
          warning={operationalSummary.costReviewCount > 0}
        />
      </section>

      {/* =================================================
          TABLE CARD
      ================================================= */}

      <div className="cana-panel w-full min-w-0 max-w-full overflow-hidden">
        <div className="flex flex-col gap-4 border-b border-gray-200 p-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="font-bold text-gray-900">Production Batch List</h2>

            <p className="mt-1 text-sm text-gray-500">
              {filteredBatches.length}{" "}
              {filteredBatches.length === 1 ? "batch" : "batches"} shown
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative">
              <Search
                size={17}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />

              <input
                type="text"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search batches..."
                className="w-full rounded-xl border border-gray-300 py-2.5 pl-10 pr-4 text-sm outline-none transition focus:border-red-500 focus:ring-2 focus:ring-red-100 sm:w-72"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(
                  event.target.value as ProductionBatchStatus | "All",
                )
              }
              className="rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm outline-none transition focus:border-red-500 focus:ring-2 focus:ring-red-100"
            >
              <option value="All">All Statuses</option>

              <option value="Planned">Planned</option>

              <option value="Ready">Ready</option>

              <option value="In Progress">In Progress</option>

              <option value="Paused">Paused</option>

              <option value="Completed">Completed</option>

              <option value="Cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        {/* =================================================
            TABLE
        ================================================= */}

        <div className="overflow-x-auto">
          <table className="min-w-[1080px] w-full text-left">
            <thead className="bg-gray-50">
              <tr className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                <th className="px-5 py-4">Batch</th>

                <th className="px-5 py-4">Product</th>

                <th className="px-5 py-4">Formula</th>

                <th className="px-5 py-4">Quantity</th>

                <th className="px-5 py-4">Lot</th>

                <th className="px-5 py-4">Start Date</th>

                <th className="px-5 py-4">Status</th>

                <th className="px-5 py-4 text-right">Actions</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-5 py-16 text-center">
                    <Loader2
                      size={28}
                      className="mx-auto animate-spin text-red-600"
                    />

                    <p className="mt-3 text-sm text-gray-500">Loading…</p>
                  </td>
                </tr>
              ) : filteredBatches.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-16 text-center">
                    <ClipboardList
                      size={40}
                      className="mx-auto text-gray-300"
                    />

                    <p className="mt-3 font-semibold text-gray-700">
                      No production batches found
                    </p>

                    {!search && statusFilter === "All" && (
                      <button
                        type="button"
                        onClick={() => setIsCreateModalOpen(true)}
                        className="mt-4 inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700"
                      >
                        <Plus size={16} />
                        Create Batch
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filteredBatches.map((batch) => {
                  return (
                    <tr
                      key={batch._id}
                      role="button"
                      tabIndex={0}
                      onClick={() => void handleView(batch)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          void handleView(batch);
                        }
                      }}
                      className="cursor-pointer transition hover:bg-slate-50 focus:bg-slate-50 focus:outline-none"
                    >
                      <td className="px-5 py-4">
                        <p className="font-bold text-gray-900">
                          {batch.batchNo}
                        </p>

                        <p className="mt-1 text-xs text-gray-500">
                          Created {formatDate(batch.createdAt)}
                        </p>
                      </td>

                      <td className="px-5 py-4">
                        <p className="font-semibold text-gray-900">
                          {batch.outputs?.length
                            ? `${batch.outputs.length} finished outputs`
                            : batch.productName}
                        </p>

                        <p className="mt-1 text-xs text-gray-500">
                          {batch.outputs?.length
                            ? batch.outputs.map((output) => output.productName).join(" · ")
                            : batch.productCode}
                        </p>
                      </td>

                      <td className="px-5 py-4">
                        <p className="font-semibold text-gray-900">
                          {batch.formulaName}
                        </p>

                        <div className="mt-1 flex items-center gap-2">
                          <span className="text-xs text-gray-500">
                            {batch.formulaCode}
                          </span>

                          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700">
                            V{batch.formulaVersion}
                          </span>
                        </div>
                      </td>

                      <td className="px-5 py-4">
                        <p className="font-semibold text-gray-900">
                          {formatNumber(batch.plannedQuantity)} {batch.unit}
                        </p>

                        <p className="mt-1 text-xs text-gray-500">
                          Actual: {formatNumber(batch.actualQuantity)}{" "}
                          {batch.unit}
                        </p>
                        {Boolean(batch.outputs?.length) && (
                          <p className="mt-1 text-xs font-extrabold text-slate-900">
                            {batch.outputs?.map((output) => `${formatNumber(output.actualPacks || output.plannedPacks)} × ${output.productName}`).join(" · ")}
                          </p>
                        )}
                        {Number(batch.actualQuantity) > 0 && (
                          <p className="mt-1 text-xs font-extrabold text-slate-900">
                            {formatPackOutput(batch.actualQuantity, Number(typeof batch.product === "object" ? batch.product.packSizeKg || 30 : 30))} · {typeof batch.product === "object" ? batch.product.unit || `${batch.product.packSizeKg || 30} kg` : "30 kg"}/pack
                          </p>
                        )}
                        {Number(batch.actualQuantity) > 0 && (
                          <p
                            className={`mt-1 text-xs font-bold ${
                              Number(batch.actualQuantity) >=
                              Number(batch.plannedQuantity)
                                ? "text-emerald-700"
                                : "text-amber-700"
                            }`}
                          >
                            Yield:{" "}
                            {formatNumber(
                              (Number(batch.actualQuantity) /
                                Number(batch.plannedQuantity || 1)) *
                                100,
                            )}
                            %
                          </p>
                        )}
                      </td>

                      <td className="px-5 py-4">
                        <p className="text-sm font-semibold text-gray-900">
                          {batch.lotNumber || "—"}
                        </p>
                      </td>

                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2 text-sm text-gray-600">
                          <CalendarDays size={15} className="text-gray-400" />

                          {formatDate(batch.startDate)}
                        </div>
                      </td>

                      <td className="px-5 py-4">
                        <span
                          className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${getStatusClass(
                            batch.status,
                          )}`}
                        >
                          {batch.status}
                        </span>
                        {batchNeedsCostReview(batch) && (
                          <span className="mt-1.5 block text-[10px] font-extrabold text-amber-800">
                            Cost incomplete
                          </span>
                        )}
                      </td>

                      <td className="px-5 py-4">
                        <div className="flex items-center justify-end gap-2" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                          {/* VIEW */}

                          <button
                            type="button"
                            onClick={() => handleView(batch)}
                            className="rounded-xl border border-gray-200 p-2 text-gray-600 transition hover:bg-gray-100 hover:text-gray-900"
                            title="View"
                          >
                            <Eye size={16} />
                          </button>

                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await printBatchRecord(batch);
                              } catch (error) {
                                alert(
                                  error instanceof Error
                                    ? error.message
                                    : "Failed to prepare the production record.",
                                );
                              }
                            }}
                            className="rounded-xl border border-gray-200 p-2 text-gray-600 transition hover:bg-gray-100 hover:text-gray-900"
                            title="Print batch record"
                          >
                            <Printer size={16} />
                          </button>

                          {batchNeedsCostReview(batch) && (
                            <button
                              type="button"
                              disabled={refreshing}
                              onClick={() => void handleRevalueCost(batch)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2 text-[10px] font-extrabold text-amber-900 transition hover:bg-amber-100 disabled:opacity-50"
                              title="Rebuild batch cost from its posted records"
                            >
                              <Calculator size={14} /> Fix cost
                            </button>
                          )}

                          {(batch.status === "In Progress" ||
                            batch.status === "Paused") && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await openMaterialConsumption(batch);
                                } catch (error) {
                                  alert(
                                    error instanceof Error
                                      ? error.message
                                      : "Failed to open material consumption.",
                                  );
                                }
                              }}
                              className="rounded-xl border border-gray-200 p-2 text-gray-600 transition hover:bg-gray-100 hover:text-gray-900"
                              title="Review raw-material consumption"
                            >
                              <PackageCheck size={16} />
                            </button>
                          )}

                          {batch.status === "Planned" && (
                            <button
                              type="button"
                              onClick={() =>
                                void changeBatchStatus(batch, "Ready")
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
                              title="Confirm batch is ready"
                            >
                              <CheckCircle2 size={15} /> Ready
                            </button>
                          )}

                          {batch.status === "Ready" && (
                            <button
                              type="button"
                              onClick={() =>
                                void changeBatchStatus(batch, "In Progress")
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3 py-2 text-xs font-bold text-white hover:bg-red-700"
                              title="Start production"
                            >
                              <Play size={15} /> Start
                            </button>
                          )}

                          {batch.status === "In Progress" && (
                            <button
                              type="button"
                              onClick={() =>
                                void changeBatchStatus(batch, "Paused")
                              }
                              className="rounded-xl border border-gray-200 p-2 text-gray-600 hover:bg-gray-100"
                              title="Pause production"
                            >
                              <Pause size={16} />
                            </button>
                          )}

                          {batch.status === "Paused" && (
                            <button
                              type="button"
                              onClick={() =>
                                void changeBatchStatus(batch, "In Progress")
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
                              title="Resume production"
                            >
                              <RotateCcw size={15} /> Resume
                            </button>
                          )}

                          {(batch.status === "Ready" ||
                            batch.status === "Paused") && (
                            <button
                              type="button"
                              onClick={() =>
                                void changeBatchStatus(batch, "Cancelled")
                              }
                              className="rounded-xl border border-gray-200 p-2 text-red-500 hover:bg-red-50"
                              title="Cancel batch"
                            >
                              <XCircle size={16} />
                            </button>
                          )}

                          {/* DELETE */}

                          {canDeleteBatch(batch) && (
                            <button
                              type="button"
                              onClick={() => handleDelete(batch)}
                              className="rounded-xl border border-gray-200 p-2 text-red-500 transition hover:bg-red-50 hover:text-red-600"
                              title="Delete planned batch"
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* =================================================
          CREATE MODAL
      ================================================= */}

      <ProductionBatchModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onCreate={handleCreate}
        onUpdate={async () => {}}
        editingBatch={null}
      />

      {/* =================================================
          DETAILS MODAL
      ================================================= */}

      <ProductionBatchDetailsModal
        isOpen={isDetailsModalOpen}
        onClose={() => {
          setIsDetailsModalOpen(false);

          setSelectedBatch(null);
        }}
        batch={selectedBatch}
        onPrint={async () => {
          if (!selectedBatch) return;
          try {
            const updatedBatch = await printBatchRecord(selectedBatch);
            setSelectedBatch(updatedBatch);
            await loadData(true);
          } catch (error) {
            alert(
              error instanceof Error
                ? error.message
                : "Failed to prepare the production record.",
            );
          }
        }}
        onOpenRecipe={async () => {
          if (!selectedBatch) return;
          try {
            await openMaterialConsumption(selectedBatch);
            setIsDetailsModalOpen(false);
          } catch (error) {
            alert(
              error instanceof Error
                ? error.message
                : "Failed to open the saved batch formula.",
            );
          }
        }}
      />
    </div>
  );
};

export default ProductionBatchesPage;

function OperationalMetric({
  label,
  value,
  detail,
  warning = false,
}: {
  label: string;
  value: string | number;
  detail: string;
  warning?: boolean;
}) {
  return (
    <div className={`rounded-xl border bg-white px-4 py-3 shadow-sm ${warning ? "border-amber-200" : "border-slate-200"}`}>
      <p className={`text-xs font-bold uppercase tracking-wide ${warning ? "text-amber-800" : "text-slate-500"}`}>
        {label}
      </p>
      <p className={`mt-1 text-xl font-extrabold tracking-tight ${warning ? "text-amber-950" : "text-slate-950"}`}>
        {value}
      </p>
      <p className={`mt-0.5 text-xs ${warning ? "text-amber-800" : "text-slate-500"}`}>{detail}</p>
    </div>
  );
}
