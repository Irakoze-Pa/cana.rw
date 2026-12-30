import ProductionBatch from "../production/productionBatch/productionBatch.model";

export type FinishedGoodsCost = {
  costPerKg: number;
  costPerPack: number;
  batchNo: string;
};

/**
 * Resolve the latest usable completed-batch cost for each product.
 *
 * A direct batch stores its product and cost at the top level. A shared-output
 * batch stores the per-product allocation under outputs[]. Both are needed for
 * stock valuation; looking at only batch.product leaves secondary outputs
 * incorrectly marked as uncosted.
 */
export async function latestFinishedGoodsCosts(
  productIds: Array<string | { toString(): string }>,
) {
  const ids = [...new Set(productIds.map((id) => String(id)).filter(Boolean))];
  const result = new Map<string, FinishedGoodsCost>();
  if (!ids.length) return result;

  const batches: any[] = await ProductionBatch.find({
    status: "Completed",
    $or: [{ product: { $in: ids } }, { "outputs.product": { $in: ids } }],
  })
    .select(
      "product batchNo costPerKg costPerPack outputs.product outputs.actualQuantity outputs.plannedQuantity outputs.packSizeKg outputs.allocatedCost outputs.costPerPack updatedAt",
    )
    .sort({ updatedAt: -1, _id: -1 })
    .lean();

  const saveCost = (productId: unknown, cost: FinishedGoodsCost) => {
    const id = String(productId || "");
    if (!id || result.has(id)) return;
    if (!(cost.costPerKg > 0) && !(cost.costPerPack > 0)) return;
    result.set(id, cost);
  };

  for (const batch of batches) {
    const batchNo = String(batch.batchNo || "");
    for (const output of Array.isArray(batch.outputs) ? batch.outputs : []) {
      const productId = output.product?._id || output.product;
      const quantity = Number(output.actualQuantity || output.plannedQuantity || 0);
      const packSize = Number(output.packSizeKg || 0);
      const allocatedCost = Number(output.allocatedCost || 0);
      const recordedPackCost = Number(output.costPerPack || 0);
      const costPerKg =
        quantity > 0 && allocatedCost > 0
          ? allocatedCost / quantity
          : packSize > 0 && recordedPackCost > 0
            ? recordedPackCost / packSize
            : 0;
      const costPerPack =
        recordedPackCost > 0
          ? recordedPackCost
          : packSize > 0 && costPerKg > 0
            ? costPerKg * packSize
            : 0;
      saveCost(productId, { costPerKg, costPerPack, batchNo });
    }

    saveCost(batch.product, {
      costPerKg: Number(batch.costPerKg || 0),
      costPerPack: Number(batch.costPerPack || 0),
      batchNo,
    });
  }
  return result;
}

export function finishedGoodsUnitCost(
  product: { _id?: unknown; baseUnit?: string } | unknown,
  costs: Map<string, FinishedGoodsCost>,
) {
  const productRecord =
    product && typeof product === "object" ? (product as { _id?: unknown; baseUnit?: string }) : {};
  const id = String(productRecord._id || product || "");
  const cost = costs.get(id);
  const costPerUnit =
    productRecord.baseUnit === "pcs"
      ? Number(cost?.costPerPack || 0)
      : Number(cost?.costPerKg || 0);
  return {
    costPerUnit,
    costPerKg: Number(cost?.costPerKg || 0),
    costPerPack: Number(cost?.costPerPack || 0),
    sourceBatch: cost?.batchNo || "",
    status: costPerUnit > 0 ? ("costed" as const) : ("missing_cost" as const),
  };
}
