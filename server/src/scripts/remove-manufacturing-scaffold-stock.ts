import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/db";
import FinishedGoodsAdjustment from "../modules/finishedGoods/finishedGoodsAdjustment.model";
import FinishedGoodsStoreBalance from "../modules/finishedGoods/storeBalance.model";
import Product from "../modules/product/product.model";
import ProductionBatch from "../modules/production/productionBatch/productionBatch.model";
import SalesOrder from "../modules/sales/salesOrder.model";
import { ScaffoldItem } from "../modules/scaffolding/scaffolding.model";
import User, { UserRole, UserStatus } from "../models/users";

dotenv.config();

async function run() {
  if (!process.argv.includes("--apply")) {
    throw new Error("This is a one-time stock correction. Re-run with --apply to post the adjustment.");
  }

  await connectDB();
  const product: any = await Product.findOne({ code: "CANA-0012" }).select("name code stock baseUnit status");
  if (!product || !/scaffold/i.test(String(product.name || ""))) {
    throw new Error("CANA-0012 is not the expected Scaffold product; no changes were made.");
  }

  const balances: any[] = await FinishedGoodsStoreBalance.find({ product: product._id }).lean();
  const productionQuantity = Number(balances.find((balance) => balance.store === "production")?.quantity || 0);
  const otherStoreQuantity = balances
    .filter((balance) => balance.store !== "production")
    .reduce((sum, balance) => sum + Number(balance.quantity || 0), 0);
  if (productionQuantity !== 1000 || otherStoreQuantity !== 0 || Number(product.stock || 0) !== 1000) {
    throw new Error(
      `Expected exactly 1,000 manufacturing-side scaffold pieces (production ${productionQuantity}, other stores ${otherStoreQuantity}, catalogue ${Number(product.stock || 0)}). No changes were made.`,
    );
  }

  const [activeBatch, openSalesOrder, separateScaffoldStock, superAdmin] = await Promise.all([
    ProductionBatch.exists({
      $or: [{ product: product._id }, { "outputs.product": product._id }],
      status: { $nin: ["Completed", "Cancelled"] },
    }),
    SalesOrder.exists({
      "items.product": product._id,
      status: { $in: ["draft", "submitted", "confirmed", "in_production", "ready_for_delivery"] },
    }),
    ScaffoldItem.findOne({ code: "SCA-SCAFFOLD", status: "active" }).select("code name totalQuantity availableQuantity").lean(),
    User.findOne({ role: UserRole.SUPERADMIN, status: UserStatus.ACTIVE }).select("_id fullName").lean(),
  ]);
  if (activeBatch) throw new Error("An active production batch still references CANA-0012; no changes were made.");
  if (openSalesOrder) throw new Error("An open CANA Paint sales order references CANA-0012; no changes were made.");
  if (!separateScaffoldStock) throw new Error("The separate CANA Services scaffold stock record was not found; no changes were made.");
  if (!superAdmin) throw new Error("No active SuperAdmin was found to own the adjustment record; no changes were made.");

  const session = await mongoose.startSession();
  const reference = `FGA-SCA-${Date.now()}`;
  try {
    await session.withTransaction(async () => {
      const balanceResult = await FinishedGoodsStoreBalance.updateOne(
        { product: product._id, store: "production", quantity: 1000 },
        { $set: { quantity: 0 } },
        { session },
      );
      if (balanceResult.modifiedCount !== 1) {
        throw new Error("The scaffold production balance changed during the correction; no changes were committed.");
      }

      const productResult = await Product.updateOne(
        { _id: product._id, stock: 1000, status: "Active" },
        { $set: { stock: 0, status: "Inactive" } },
        { session },
      );
      if (productResult.modifiedCount !== 1) {
        throw new Error("The scaffold catalogue record changed during the correction; no changes were committed.");
      }

      await FinishedGoodsAdjustment.create([{
        product: product._id,
        store: "production",
        quantityChange: -1000,
        quantityBefore: 1000,
        quantityAfter: 0,
        unit: product.baseUnit || "pcs",
        reference,
        reason: "Removed duplicate manufacturing-side scaffold stock; scaffolds are tracked in the dedicated CANA Services dashboard.",
        performedBy: superAdmin._id,
      }], { session });
    });
  } finally {
    await session.endSession();
  }

  console.log(JSON.stringify({
    product: product.name,
    productCode: product.code,
    manufacturingStoreQuantityRemoved: 1000,
    remainingManufacturingStoreQuantity: 0,
    productCatalogueStatus: "Inactive",
    scaffoldDashboardStockPreserved: {
      code: separateScaffoldStock.code,
      name: separateScaffoldStock.name,
      totalQuantity: Number(separateScaffoldStock.totalQuantity || 0),
      availableQuantity: Number(separateScaffoldStock.availableQuantity || 0),
    },
    adjustmentReference: reference,
    reason: "Scaffolds are tracked in the dedicated CANA Services dashboard.",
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
