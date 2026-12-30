import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/db";
import FinishedGoodsStoreBalance from "../modules/finishedGoods/storeBalance.model";
import { finishedGoodsUnitCost, latestFinishedGoodsCosts } from "../modules/finishedGoods/finishedGoodsValuation";
import Formula from "../modules/formula/formula.model";
import InventoryTransaction from "../modules/inventory/inventoryTransaction.model";
import "../modules/product/product.model";
import ProductionBatch from "../modules/production/productionBatch/productionBatch.model";
import RawMaterialConsumption from "../modules/production/materialConsumption/materialConsumption.model";
import { ScaffoldItem, ScaffoldStockMovement } from "../modules/scaffolding/scaffolding.model";

dotenv.config();

const round = (value: number) => Number(Number(value || 0).toFixed(2));

async function run() {
  await connectDB();

  const [batches, balances] = await Promise.all([
    ProductionBatch.find({ status: "Completed" })
      .populate("product", "name code baseUnit packSizeKg")
      .select("batchNo product productName productCode formula formulaSnapshot status actualQuantity actualMaterialCost allocatedLaborCost allocatedEnergyCost allocatedOtherCost totalActualCost costPerKg costPerPack costedAt materialCostLines outputs")
      .sort({ batchNo: 1 })
      .lean(),
    FinishedGoodsStoreBalance.find()
      .populate("product", "name code baseUnit packSizeKg status")
      .select("product store quantity")
      .lean(),
  ]);

  const batchIssues = batches.flatMap((batch: any) => {
    const outputs = Array.isArray(batch.outputs) ? batch.outputs : [];
    const producedOutputs = outputs.filter(
      (output: any) => Number(output.actualQuantity || output.plannedQuantity || 0) > 0,
    );
    const issues: string[] = [];
    if (!batch.costedAt) issues.push("no costing timestamp");
    if (outputs.length) {
      if (!producedOutputs.length) issues.push("no positive finished output");
      producedOutputs.forEach((output: any) => {
        if (Number(output.allocatedCost || 0) <= 0) {
          issues.push(`${output.productName || "Output"}: no allocated production cost`);
        }
        if (Number(output.costPerPack || 0) <= 0) {
          issues.push(`${output.productName || "Output"}: no cost per pack`);
        }
      });
    } else {
      if (Number(batch.actualQuantity || 0) <= 0) issues.push("no actual output quantity");
      if (Number(batch.totalActualCost || 0) <= 0) issues.push("no total production cost");
      if (Number(batch.costPerKg || 0) <= 0) issues.push("no cost per kg");
      if (Number(batch.product?.packSizeKg || 0) > 0 && Number(batch.costPerPack || 0) <= 0) {
        issues.push("no cost per pack");
      }
    }
    if (!issues.length) return [];
    return [{
      batchNo: batch.batchNo,
      product: batch.outputs?.length
        ? batch.outputs.map((output: any) => output.productName).join(" · ")
        : batch.product?.name || batch.productName,
      actualQuantity: round(batch.actualQuantity),
      totalActualCost: round(batch.totalActualCost),
      costPerKg: round(batch.costPerKg),
      costPerPack: round(batch.costPerPack),
      costedAt: batch.costedAt || null,
      issues,
    }];
  });

  const integrityIssues = batches.flatMap((batch: any) => {
    const issues: string[] = [];
    const tolerance = 0.02;
    if (!batch.costedAt) return [];
    const materialLinesTotal = (batch.materialCostLines || []).reduce(
      (sum: number, line: any) => sum + Number(line.totalCost || 0),
      0,
    );
    const overhead = Number(batch.allocatedLaborCost || 0)
      + Number(batch.allocatedEnergyCost || 0)
      + Number(batch.allocatedOtherCost || 0);
    const recomputedTotal = Number(batch.actualMaterialCost || 0) + overhead;
    const recomputedCostPerKg = Number(batch.actualQuantity || 0) > 0
      ? Number(batch.totalActualCost || 0) / Number(batch.actualQuantity)
      : 0;

    if (Math.abs(materialLinesTotal - Number(batch.actualMaterialCost || 0)) > tolerance) {
      issues.push("material lines do not match saved material cost");
    }
    if (Math.abs(recomputedTotal - Number(batch.totalActualCost || 0)) > tolerance) {
      issues.push("material and overhead do not match saved total cost");
    }
    if (recomputedCostPerKg > 0 && Math.abs(recomputedCostPerKg - Number(batch.costPerKg || 0)) > tolerance) {
      issues.push("saved cost per kg does not match total cost and output");
    }

    const outputs = Array.isArray(batch.outputs) ? batch.outputs : [];
    if (outputs.length) {
      const allocatedTotal = outputs.reduce((sum: number, output: any) => sum + Number(output.allocatedCost || 0), 0);
      if (Math.abs(allocatedTotal - Number(batch.totalActualCost || 0)) > tolerance) {
        issues.push("shared output cost allocations do not match batch total");
      }
      outputs.forEach((output: any) => {
        const quantity = Number(output.actualQuantity || output.plannedQuantity || 0);
        const packSize = Number(output.packSizeKg || 0);
        const expectedPerPack = quantity > 0 && packSize > 0
          ? (Number(output.allocatedCost || 0) / quantity) * packSize
          : 0;
        if (expectedPerPack > 0 && Math.abs(expectedPerPack - Number(output.costPerPack || 0)) > tolerance) {
          issues.push(`${output.productName || "Output"}: pack cost does not match allocated output cost`);
        }
      });
    } else {
      const packSize = Number(batch.product?.packSizeKg || 0);
      const expectedPerPack = packSize > 0 ? Number(batch.costPerKg || 0) * packSize : 0;
      if (expectedPerPack > 0 && Math.abs(expectedPerPack - Number(batch.costPerPack || 0)) > tolerance) {
        issues.push("saved cost per pack does not match cost per kg and pack size");
      }
    }

    return issues.length ? [{ batchNo: batch.batchNo, product: batch.product?.name || batch.productName, issues }] : [];
  });

  const productIds = balances
    .map((balance: any) => balance.product?._id)
    .filter(Boolean);
  const costs = await latestFinishedGoodsCosts(productIds);
  const uncostedStock = balances.flatMap((balance: any) => {
    const quantity = Number(balance.quantity || 0);
    if (!balance.product || quantity <= 0) return [];
    const valuation = finishedGoodsUnitCost(balance.product, costs);
    if (valuation.status === "costed") return [];
    return [{
      product: balance.product.name,
      productCode: balance.product.code,
      store: balance.store,
      quantity: round(quantity),
      unit: balance.product.baseUnit || "kg",
      relatedCompletedBatches: batches
        .filter((batch: any) =>
          String(batch.product?._id || batch.product) === String(balance.product._id) ||
          (batch.outputs || []).some((output: any) =>
            String(output.product?._id || output.product) === String(balance.product._id),
          ),
        )
        .map((batch: any) => batch.batchNo),
    }];
  });

  const batchIssueDetails = await Promise.all(
    batches
      .filter((batch: any) => batchIssues.some((issue) => issue.batchNo === batch.batchNo))
      .map(async (batch: any) => {
        const [movements, consumption, formula] = await Promise.all([
          InventoryTransaction.find({
            productionBatch: batch._id,
            type: { $in: ["Production Issue", "Production Return"] },
          })
            .select("type rawMaterialName rawMaterialCode quantity unit unitCost totalCost transactionDate")
            .sort({ transactionDate: 1 })
            .lean(),
          RawMaterialConsumption.findOne({ productionBatch: batch._id })
            .select("consumptionNo status items.rawMaterialName items.rawMaterialCode items.standardQuantity items.issuedQuantity items.actualQuantity items.returnQuantity items.unit")
            .lean(),
          Formula.findById(batch.formula)
            .select("name code version laborCost energyCost otherCost")
            .lean(),
        ]);
        return {
          batchNo: batch.batchNo,
          formulaSnapshot: (batch.formulaSnapshot || []).map((item: any) => ({
            material: item.rawMaterialName,
            code: item.rawMaterialCode,
            quantity: round(item.quantity),
            unit: item.unit,
          })),
          savedFormula: formula ? {
            name: formula.name,
            code: formula.code,
            version: formula.version,
            laborCost: round(formula.laborCost),
            energyCost: round(formula.energyCost),
            otherCost: round(formula.otherCost),
          } : null,
          consumption: consumption ? {
            consumptionNo: consumption.consumptionNo,
            status: consumption.status,
            items: (consumption.items || []).map((item: any) => ({
              material: item.rawMaterialName,
              code: item.rawMaterialCode,
              issued: round(item.issuedQuantity),
              actual: round(item.actualQuantity),
              returned: round(item.returnQuantity),
              unit: item.unit,
            })),
          } : null,
          materialMovements: movements.map((movement: any) => ({
            type: movement.type,
            material: movement.rawMaterialName,
            code: movement.rawMaterialCode,
            quantity: round(movement.quantity),
            unit: movement.unit,
            unitCost: round(movement.unitCost),
            totalCost: round(movement.totalCost),
          })),
        };
      }),
  );
  const scaffoldSystemStock: any = await ScaffoldItem.findOne({ code: "SCA-SCAFFOLD" })
    .select("code name totalQuantity availableQuantity hiredQuantity soldQuantity damagedQuantity missingQuantity")
    .lean();
  const scaffoldMovements = scaffoldSystemStock
    ? await ScaffoldStockMovement.find({ item: scaffoldSystemStock._id })
        .select("movementType quantity balanceAfter reference reason createdAt")
        .sort({ createdAt: -1 })
        .limit(10)
        .lean()
    : [];

  console.log(JSON.stringify({
    readOnly: true,
    completedBatchCount: batches.length,
    batchesNeedingCostReview: batchIssues.length,
    batchesWithCostIntegrityIssues: integrityIssues.length,
    stockedProductsWithoutUsableCost: uncostedStock.length,
    batchIssues,
    integrityIssues,
    uncostedStock,
    batchIssueDetails,
    scaffoldSystemStock: scaffoldSystemStock ? {
      code: scaffoldSystemStock.code,
      name: scaffoldSystemStock.name,
      totalQuantity: round(scaffoldSystemStock.totalQuantity),
      availableQuantity: round(scaffoldSystemStock.availableQuantity),
      hiredQuantity: round(scaffoldSystemStock.hiredQuantity),
      soldQuantity: round(scaffoldSystemStock.soldQuantity),
      damagedQuantity: round(scaffoldSystemStock.damagedQuantity),
      missingQuantity: round(scaffoldSystemStock.missingQuantity),
      recentMovements: scaffoldMovements.map((movement: any) => ({
        type: movement.movementType,
        quantity: round(movement.quantity),
        balanceAfter: round(movement.balanceAfter),
        reference: movement.reference,
        reason: movement.reason,
        createdAt: movement.createdAt,
      })),
    } : null,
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
