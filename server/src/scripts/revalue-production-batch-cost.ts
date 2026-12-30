import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/db";
import InventoryTransaction from "../modules/inventory/inventoryTransaction.model";
import ProductionBatch from "../modules/production/productionBatch/productionBatch.model";
import { revalueProductionBatchCost } from "../modules/production/productionBatch/productionBatch.service";

dotenv.config();

const [batchNo, applyFlag] = process.argv.slice(2);

async function run() {
  if (!batchNo || applyFlag !== "--apply") {
    throw new Error("Usage: npm run revalue-production-batch-cost -- <batch-number> --apply");
  }

  await connectDB();
  const batch: any = await ProductionBatch.findOne({ batchNo }).select(
    "batchNo status actualQuantity totalActualCost costedAt",
  );
  if (!batch) throw new Error(`Production batch ${batchNo} was not found.`);
  if (batch.status !== "Completed") throw new Error(`${batchNo} is not completed; no changes were made.`);

  const movements: any[] = await InventoryTransaction.find({
    productionBatch: batch._id,
    type: { $in: ["Production Issue", "Production Return"] },
  }).select("type quantity unitCost totalCost").lean();
  const sourceValue = movements.reduce((sum, movement) => {
    const value = Number(movement.totalCost || 0)
      || Number(movement.quantity || 0) * Number(movement.unitCost || 0);
    return sum + (movement.type === "Production Return" ? -value : value);
  }, 0);
  if (!movements.some((movement) => movement.type === "Production Issue") || !(sourceValue > 0)) {
    throw new Error(`${batchNo} has no positive, posted raw-material issue cost; no changes were made.`);
  }

  console.log(JSON.stringify({
    action: "revalue cost snapshot only",
    batchNo: batch.batchNo,
    actualQuantityKg: Number(batch.actualQuantity || 0),
    previousTotalCost: Number(batch.totalActualCost || 0),
    postedMaterialIssueValue: Number(sourceValue.toFixed(2)),
    postedMovementCount: movements.length,
    stockQuantitiesChanged: false,
  }, null, 2));

  const updated: any = await revalueProductionBatchCost(String(batch._id));
  console.log(JSON.stringify({
    batchNo: updated.batchNo,
    actualMaterialCost: Number(updated.actualMaterialCost || 0),
    labor: Number(updated.allocatedLaborCost || 0),
    energy: Number(updated.allocatedEnergyCost || 0),
    other: Number(updated.allocatedOtherCost || 0),
    totalActualCost: Number(updated.totalActualCost || 0),
    costPerKg: Number(updated.costPerKg || 0),
    costPerPack: Number(updated.costPerPack || 0),
    costedAt: updated.costedAt || null,
    costingBasis: updated.costingBasis || null,
    stockQuantitiesChanged: false,
  }, null, 2));
}

run()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
