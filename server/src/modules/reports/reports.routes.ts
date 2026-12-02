import { Router } from "express";
import RawMaterialLot from "../raw-materials/rawMaterialLot.model";
import SalesOrder from "../sales/salesOrder.model";
import { Payment } from "../billing/billing.model";
import SupplierPayment from "../supplierPayments/supplierPayment.model";
import Expense from "../expenses/expense.model";
import ProductionBatch from "../production/productionBatch/productionBatch.model";
import { authorizeArea, protect } from "../../middleware/auth.middleware";

const router = Router();

router.use(protect);

router.get("/activity", authorizeArea("reports", "finance"), async (_req, res, next) => {
  try {
    const [lots, orders, customerPayments, supplierPayments, expenses, batches] = await Promise.all([
      RawMaterialLot.find()
        .select("receivedAt grnNumber lotNumber rawMaterial supplier purchaseOrder receivedQuantity unit unitCost")
        .populate("rawMaterial", "name")
        .populate("supplier", "name")
        .populate("purchaseOrder", "poNumber")
        .sort({ receivedAt: -1 })
        .lean(),
      SalesOrder.find()
        .select("orderNumber createdAt deliveredAt updatedAt status statusHistory total customer items.productName")
        .populate("customer", "fullName businessName")
        .sort({ createdAt: -1 })
        .lean(),
      Payment.find()
        .select("receiptNumber receivedAt clearedAt status chequeStatus statusHistory method amount customer invoice")
        .populate("customer", "fullName businessName")
        .populate("invoice", "invoiceNumber")
        .sort({ receivedAt: -1 })
        .lean(),
      SupplierPayment.find()
        .select("paymentNumber paidAt clearedAt issuedAt statusHistory chequeStatus method amount supplier purchaseOrder purchaseOrderAllocations")
        .populate("supplier", "name")
        .populate("purchaseOrder", "poNumber")
        .populate("purchaseOrderAllocations.purchaseOrder", "poNumber")
        .sort({ paidAt: -1 })
        .lean(),
      Expense.find()
        .select("expenseNumber date clearedAt statusHistory chequeStatus method amount category description payee")
        .sort({ date: -1 })
        .lean(),
      ProductionBatch.find({ status: "Completed" })
        .select("batchNo batchNumber productName status unit actualQuantity totalActualCost endDate finishedGoodsPostedAt updatedAt outputs")
        .sort({ endDate: -1, updatedAt: -1 })
        .lean(),
    ]);
    res.json({ data: { lots, orders, customerPayments, supplierPayments, expenses, batches } });
  } catch (error) {
    next(error);
  }
});

router.get("/procurement", authorizeArea("reports", "procurement", "finance"), async (_req, res, next) => {
  try {
    const [lots, payments] = await Promise.all([
      RawMaterialLot.find()
        .select("receivedAt grnNumber lotNumber rawMaterial supplier purchaseOrder receivedQuantity unit unitCost")
        .populate("rawMaterial", "name")
        .populate("supplier", "name")
        .populate("purchaseOrder", "poNumber")
        .sort({ receivedAt: -1 })
        .lean(),
      SupplierPayment.find()
        .select("paymentNumber paidAt clearedAt issuedAt statusHistory chequeStatus method amount supplier purchaseOrder purchaseOrderAllocations")
        .populate("supplier", "name")
        .populate("purchaseOrder", "poNumber")
        .populate("purchaseOrderAllocations.purchaseOrder", "poNumber")
        .sort({ paidAt: -1 })
        .lean(),
    ]);
    res.json({ data: { lots, payments } });
  } catch (error) {
    next(error);
  }
});

export default router;
