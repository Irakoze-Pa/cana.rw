import { Router } from "express";
import mongoose from "mongoose";
import PurchaseOrder from "../purchaseOrders/purchaseOrder.model";
import RawMaterialLot from "../raw-materials/rawMaterialLot.model";
import Supplier from "../suppliers/supplier.model";
import SupplierPayment, { SupplierOpeningPayable } from "./supplierPayment.model";
import { TreasuryAccount } from "../accounting/accounting.model";
import { treasuryWorkspace } from "../accounting/accounting.service";
import { authorizeArea, protect } from "../../middleware/auth.middleware";
import { AppError } from "../../core/http";

const router = Router();
router.use(protect, authorizeArea("finance", "procurement"));
const paymentMethods = ["cash", "bank_transfer", "bank_cheque", "mobile_money", "other"];
const activeChequeStatuses = ["issued", "due", "deposited"];
const committedChequeStatuses = [...activeChequeStatuses, "cleared"];
const invalid = (message: string) => new AppError(400, "SUPPLIER_SETTLEMENT_INVALID", message);
const conflict = (message: string) => new AppError(409, "SUPPLIER_SETTLEMENT_CONFLICT", message);
const amountOf = (value: unknown) => Number(Number(value).toFixed(2));
const nextNumber = async (prefix: string, model: mongoose.Model<any>, field: string) => {
  const year = new Date().getFullYear(); const numberPrefix = `${prefix}-${year}-`;
  const latest = await model.findOne({ [field]: new RegExp(`^${numberPrefix}\\d+$`) }).sort({ [field]: -1 }).select(field).lean();
  const previous = Number(String(latest?.[field] || "").slice(numberPrefix.length));
  return `${numberPrefix}${String((Number.isFinite(previous) ? previous : 0) + 1).padStart(5, "0")}`;
};
const populatedPayment = (id: unknown) => SupplierPayment.findById(id).populate("supplier", "name code").populate("purchaseOrder", "poNumber total").populate("purchaseOrderAllocations.purchaseOrder", "poNumber total").populate("openingPayable", "openingNumber amount balance status description").populate("treasuryAccount", "name type institution accountNumber").lean();
const refId = (value: any) => String(value?._id || value || "");
const allocationsForPayment = (payment: any) => {
  const allocations = Array.isArray(payment.purchaseOrderAllocations)
    ? payment.purchaseOrderAllocations
    : [];
  if (allocations.length) return allocations;
  return payment.purchaseOrder
    ? [{ purchaseOrder: payment.purchaseOrder, amount: payment.amount }]
    : [];
};
const allocationForOrder = (payment: any, orderId: string) =>
  allocationsForPayment(payment)
    .filter((allocation: any) => refId(allocation.purchaseOrder) === orderId)
    .reduce((sum: number, allocation: any) => sum + Number(allocation.amount || 0), 0);
const isCommitted = (payment: any) =>
  !payment.chequeStatus || committedChequeStatuses.includes(payment.chequeStatus);
const isCleared = (payment: any) =>
  !payment.chequeStatus || payment.chequeStatus === "cleared";
const lotSupplierPayableExpression = () => ({
  $ifNull: [
    "$supplierPayableAmount",
    {
      $cond: [
        { $gt: [{ $ifNull: ["$receivedPurchaseQuantity", 0] }, 0] },
        {
          $multiply: [
            "$receivedPurchaseQuantity",
            { $ifNull: ["$purchaseUnitCost", "$unitCost"] },
            {
              $cond: [
                {
                  $and: [
                    { $eq: ["$vatTreatment", "standard"] },
                    { $gt: [{ $ifNull: ["$vatRate", 0] }, 0] },
                    { $ne: ["$supplierPriceIncludesVat", true] },
                  ],
                },
                { $add: [1, { $divide: ["$vatRate", 100] }] },
                1,
              ],
            },
          ],
        },
        { $multiply: ["$receivedQuantity", "$unitCost"] },
      ],
    },
  ],
});

async function committedPaymentsForOrders(orderIds: mongoose.Types.ObjectId[], excludePaymentId?: mongoose.Types.ObjectId) {
  if (!orderIds.length) return [];
  const clauses: Record<string, unknown>[] = [
    { $or: [
      { purchaseOrder: { $in: orderIds } },
      { "purchaseOrderAllocations.purchaseOrder": { $in: orderIds } },
    ] },
    { $or: [
      { chequeStatus: { $in: committedChequeStatuses } },
      { chequeStatus: { $exists: false } },
    ] },
  ];
  if (excludePaymentId) clauses.push({ _id: { $ne: excludePaymentId } });
  return SupplierPayment.find({ $and: clauses })
    .select("purchaseOrder purchaseOrderAllocations amount chequeStatus method")
    .lean();
}

async function refreshDueCheques() {
  const endOfToday = new Date(); endOfToday.setHours(23, 59, 59, 999);
  await SupplierPayment.updateMany({ method: "bank_cheque", chequeStatus: "issued", chequeDate: { $lte: endOfToday } }, { $set: { chequeStatus: "due" }, $push: { statusHistory: { status: "due", at: new Date(), note: "Maturity date reached" } } });
}
async function applyOpeningPayment(openingPayable: unknown, amount: number) {
  if (!openingPayable) return;
  const opening = await SupplierOpeningPayable.findById(openingPayable);
  if (!opening || opening.status === "void") throw invalid("The opening payable is no longer available.");
  if (amount > Number(opening.balance || 0) + 0.0001) throw conflict("Payment exceeds the remaining opening payable balance.");
  opening.amountPaid = amountOf(Number(opening.amountPaid || 0) + amount); opening.balance = amountOf(Number(opening.amount) - Number(opening.amountPaid)); opening.status = opening.balance <= 0 ? "paid" : "partially_paid"; await opening.save();
}

async function receivedValueForPurchaseOrder(purchaseOrder: unknown) {
  if (!purchaseOrder || !mongoose.Types.ObjectId.isValid(String(purchaseOrder))) return 0;
  const rows = await RawMaterialLot.aggregate([
    { $match: { purchaseOrder: new mongoose.Types.ObjectId(String(purchaseOrder)), excludeFromSupplierPayable: { $ne: true } } },
    { $group: { _id: null, total: { $sum: lotSupplierPayableExpression() } } },
  ]);
  return amountOf(rows[0]?.total || 0);
}

router.get("/", async (_req, res, next) => {
  try { await refreshDueCheques(); res.json({ data: await SupplierPayment.find().populate("supplier", "name code").populate("purchaseOrder", "poNumber total").populate("purchaseOrderAllocations.purchaseOrder", "poNumber total").populate("openingPayable", "openingNumber amount balance status description").populate("treasuryAccount", "name type institution accountNumber").sort({ createdAt: -1 }).lean() }); }
  catch (error) { next(error); }
});

router.get("/opening-payables", async (_req, res, next) => {
  try { res.json({ data: await SupplierOpeningPayable.find().populate("supplier", "name code phone").sort({ openingDate: -1, createdAt: -1 }).lean() }); }
  catch (error) { next(error); }
});

router.get("/payable-orders", async (_req, res, next) => {
  try {
    await refreshDueCheques();
    const [orders, receiptValues, payments] = await Promise.all([
      PurchaseOrder.find({ status: { $in: ["received", "partially_received"] } })
        .populate("supplier", "name code phone")
        .select("poNumber supplier status orderDate total")
        .sort({ orderDate: -1, createdAt: -1 })
        .lean(),
      RawMaterialLot.aggregate([
        { $match: { purchaseOrder: { $exists: true, $ne: null }, excludeFromSupplierPayable: { $ne: true } } },
        { $group: { _id: "$purchaseOrder", receivedTotal: { $sum: lotSupplierPayableExpression() }, grnCount: { $sum: 1 }, lastReceivedAt: { $max: "$receivedAt" } } },
      ]),
      SupplierPayment.find({ $or: [{ purchaseOrder: { $exists: true } }, { "purchaseOrderAllocations.0": { $exists: true } }] })
        .select("supplier purchaseOrder purchaseOrderAllocations amount method chequeStatus")
        .lean(),
    ]);
    const receiptMap = new Map(receiptValues.map((row: any) => [String(row._id), row]));
    const data = orders.map((order: any) => {
      const receipt = receiptMap.get(String(order._id));
      const orderPayments = payments.filter((payment: any) => allocationForOrder(payment, String(order._id)) > 0);
      const cleared = orderPayments.filter(isCleared).reduce((sum, payment: any) => sum + allocationForOrder(payment, String(order._id)), 0);
      const pendingCheques = orderPayments.filter((payment: any) => payment.method === "bank_cheque" && activeChequeStatuses.includes(payment.chequeStatus)).reduce((sum, payment: any) => sum + allocationForOrder(payment, String(order._id)), 0);
      const receivedTotal = amountOf(receipt?.receivedTotal || 0);
      const committed = orderPayments.filter(isCommitted).reduce((sum, payment: any) => sum + allocationForOrder(payment, String(order._id)), 0);
      return { ...order, orderedTotal: Number(order.total || 0), total: receivedTotal, receivedTotal, grnCount: Number(receipt?.grnCount || 0), lastReceivedAt: receipt?.lastReceivedAt, amountPaid: amountOf(cleared), pendingCheques: amountOf(pendingCheques), balance: amountOf(Math.max(0, receivedTotal - cleared)), availableToSettle: amountOf(Math.max(0, receivedTotal - committed)) };
    });
    res.json({ data: data.filter((order: any) => order.receivedTotal > 0) });
  } catch (error) { next(error); }
});

router.get("/supplier-accounts", async (_req, res, next) => {
  try {
    await refreshDueCheques();
    const [suppliers, receiptValues, openings, payments] = await Promise.all([
      Supplier.find().select("name code phone status").sort({ name: 1 }).lean(),
      RawMaterialLot.aggregate([
        { $match: { purchaseOrder: { $exists: true, $ne: null }, excludeFromSupplierPayable: { $ne: true } } },
        { $group: { _id: { supplier: "$supplier", purchaseOrder: "$purchaseOrder" }, total: { $sum: { $ifNull: ["$supplierPayableAmount", { $multiply: ["$receivedQuantity", "$unitCost"] }] } } } },
      ]),
      SupplierOpeningPayable.find({ status: { $ne: "void" } }).select("supplier amount balance").lean(),
      SupplierPayment.find().select("supplier purchaseOrder purchaseOrderAllocations openingPayable amount method chequeStatus").lean(),
    ]);
    res.json({ data: suppliers.map((supplier) => {
      const id = String(supplier._id);
      const supplierReceipts = receiptValues.filter((row: any) => String(row._id.supplier) === id);
      const supplierOpenings = openings.filter((opening) => String(opening.supplier) === id);
      const supplierPayments = payments.filter((payment) => String(payment.supplier) === id);
      const cleared = supplierPayments.filter((payment: any) => !payment.chequeStatus || payment.chequeStatus === "cleared");
      const pending = supplierPayments.filter((payment: any) => payment.method === "bank_cheque" && activeChequeStatuses.includes(payment.chequeStatus));
      const poPaid = cleared.reduce((sum, payment: any) => {
        const allocations = allocationsForPayment(payment);
        return sum + allocations.reduce((allocated: number, row: any) => allocated + Number(row.amount || 0), 0);
      }, 0);
      const purchaseOrderTotal = supplierReceipts.reduce((sum, row: any) => sum + Number(row.total || 0), 0);
      const balance = Math.max(0, purchaseOrderTotal - poPaid) + supplierOpenings.reduce((sum, opening) => sum + Number(opening.balance || 0), 0);
      const pendingCheques = pending.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
      return { supplier, purchaseOrderTotal, openingTotal: supplierOpenings.reduce((sum, opening) => sum + Number(opening.amount || 0), 0), amountPaid: cleared.reduce((sum, payment) => sum + Number(payment.amount || 0), 0), pendingCheques, balance, expectedBalance: Math.max(0, balance - pendingCheques) };
    }) });
  } catch (error) { next(error); }
});

router.post("/opening-payables", async (req, res, next) => {
  try {
    const { supplier, amount, openingDate, dueDate, description, notes } = req.body || {};
    if (!mongoose.Types.ObjectId.isValid(supplier)) throw invalid("Select a valid supplier.");
    const openingAmount = amountOf(amount);
    if (!Number.isFinite(openingAmount) || openingAmount <= 0) throw invalid("Opening payable must be greater than zero.");
    if (openingDate && !Number.isFinite(new Date(openingDate).getTime())) throw invalid("Enter a valid opening date.");
    if (dueDate && !Number.isFinite(new Date(dueDate).getTime())) throw invalid("Enter a valid due date.");
    if (!(await Supplier.exists({ _id: supplier }))) throw invalid("Supplier not found.");
    const payable = await SupplierOpeningPayable.create({ openingNumber: await nextNumber("SOB", SupplierOpeningPayable, "openingNumber"), supplier, amount: openingAmount, balance: openingAmount, openingDate: openingDate ? new Date(openingDate) : new Date(), dueDate: dueDate ? new Date(dueDate) : undefined, description: String(description || "Opening supplier balance").trim() || "Opening supplier balance", notes: String(notes || "").trim() });
    res.status(201).json({ data: await SupplierOpeningPayable.findById(payable._id).populate("supplier", "name code phone").lean() });
  } catch (error) { next(error); }
});

router.post("/", async (req, res, next) => {
  try {
    const { supplier, purchaseOrder, purchaseOrderAllocations, openingPayable, treasuryAccount, amount, method, chequeNumber, bankName, chequeDate, reference, paidAt, notes } = req.body || {};
    const inputAllocations = Array.isArray(purchaseOrderAllocations) ? purchaseOrderAllocations : [];
    const hasLegacyPO = Boolean(purchaseOrder);
    const hasPO = hasLegacyPO || inputAllocations.length > 0;
    const hasOpening = Boolean(openingPayable);
    if (!mongoose.Types.ObjectId.isValid(supplier) || hasPO === hasOpening) throw invalid("Select a supplier and either purchase orders or one opening payable.");
    if (hasLegacyPO && inputAllocations.length) throw invalid("Send either one legacy purchase order or purchase-order allocations, not both.");
    if (hasLegacyPO && !mongoose.Types.ObjectId.isValid(purchaseOrder)) throw invalid("Select a valid purchase order.");
    if (hasOpening && !mongoose.Types.ObjectId.isValid(openingPayable)) throw invalid("Select a valid opening payable.");
    const paidAmount = amountOf(amount);
    if (!Number.isFinite(paidAmount) || paidAmount <= 0) throw invalid("Payment amount must be greater than zero.");
    if (!paymentMethods.includes(method)) throw invalid("Select a valid payment method.");
    let normalizedAllocations: Array<{ purchaseOrder: mongoose.Types.ObjectId; amount: number }> = [];
    if (inputAllocations.length) {
      normalizedAllocations = inputAllocations.map((item: any) => {
        const orderId = String(item?.purchaseOrder || "");
        const allocationAmount = amountOf(item?.amount);
        if (!mongoose.Types.ObjectId.isValid(orderId)) throw invalid("Each allocation must select a valid purchase order.");
        if (!Number.isFinite(allocationAmount) || allocationAmount <= 0) throw invalid("Each selected purchase order needs an allocation greater than zero.");
        return { purchaseOrder: new mongoose.Types.ObjectId(orderId), amount: allocationAmount };
      });
      const orderIds = normalizedAllocations.map((item) => String(item.purchaseOrder));
      if (new Set(orderIds).size !== orderIds.length) throw invalid("A purchase order can only appear once in this settlement.");
      const allocationTotal = amountOf(normalizedAllocations.reduce((sum, item) => sum + item.amount, 0));
      if (Math.abs(allocationTotal - paidAmount) > 0.001) throw invalid("The cheque/payment total must equal the sum allocated to the selected purchase orders.");
    } else if (hasLegacyPO) {
      normalizedAllocations = [{ purchaseOrder: new mongoose.Types.ObjectId(purchaseOrder), amount: paidAmount }];
    }
    // Supplier settlements are operational source records and must remain usable
    // before Accounting configures treasury accounts. If an account is supplied,
    // validate it and reconcile its balance; otherwise Accounting can classify the
    // payment later without losing the supplier/payment history.
    let fundingAccount: any = null;
    if (treasuryAccount) {
      if (!mongoose.Types.ObjectId.isValid(treasuryAccount)) throw invalid("Select a valid cash, bank or Mobile Money account.");
      fundingAccount = await TreasuryAccount.findById(treasuryAccount).lean();
      if (!fundingAccount || fundingAccount.status !== "active") throw invalid("Select an active payment account.");
      const expectedType = method === "cash" ? "cash" : method === "mobile_money" ? "mobile_money" : "bank";
      if (method !== "other" && fundingAccount.type !== expectedType) throw invalid("The selected account does not match the payment method.");
    }
    const isCheque = method === "bank_cheque";
    if (isCheque && (!String(chequeNumber || "").trim() || !String(bankName || "").trim() || !chequeDate)) throw invalid("Cheque number, bank and maturity date are required.");
    if (isCheque && !Number.isFinite(new Date(chequeDate).getTime())) throw invalid("Enter a valid cheque maturity date.");
    if (isCheque) {
      const chequeNumberValue = String(chequeNumber).trim();
      const bankNameValue = String(bankName).trim();
      const escapedBank = bankNameValue.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const duplicate = await SupplierPayment.findOne({
        supplier,
        method: "bank_cheque",
        chequeNumber: new RegExp(`^${chequeNumberValue.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"),
        bankName: new RegExp(`^${escapedBank}$`, "i"),
        chequeDate: new Date(chequeDate),
        amount: paidAmount,
        chequeStatus: { $nin: ["bounced", "cancelled"] },
      }).select("paymentNumber").lean();
      if (duplicate) throw conflict(`This cheque is already recorded as ${duplicate.paymentNumber}. Refresh the supplier settlement page; do not issue it again.`);
    }
    if (hasPO) {
      const orderIds = normalizedAllocations.map((item) => item.purchaseOrder);
      const [orders, committedPayments] = await Promise.all([
        PurchaseOrder.find({ _id: { $in: orderIds } }).select("_id supplier status poNumber").lean(),
        committedPaymentsForOrders(orderIds),
      ]);
      if (orders.length !== orderIds.length) throw invalid("One or more selected purchase orders could not be found.");
      for (const allocation of normalizedAllocations) {
        const orderId = String(allocation.purchaseOrder);
        const order = orders.find((item: any) => String(item._id) === orderId) as any;
        if (!order || String(order.supplier) !== String(supplier)) throw invalid("Every selected purchase order must belong to the selected supplier.");
        if (!["received", "partially_received"].includes(order.status)) throw invalid(`Receive ${order.poNumber || "each purchase order"} before recording supplier settlement.`);
        const receivedValue = await receivedValueForPurchaseOrder(orderId);
        const committed = committedPayments.reduce((sum: number, payment: any) => sum + allocationForOrder(payment, orderId), 0);
        const remaining = amountOf(Math.max(0, receivedValue - committed));
        if (receivedValue <= 0) throw invalid(`${order.poNumber || "This purchase order"} has no valued goods receipt to settle.`);
        if (allocation.amount > remaining + 0.0001) throw conflict(`Allocation to ${order.poNumber || "a purchase order"} exceeds its available balance of ${remaining.toLocaleString("en-RW")} RWF.`);
      }
    } else {
      const opening = await SupplierOpeningPayable.findById(openingPayable);
      if (!opening || String(opening.supplier) !== String(supplier)) throw invalid("The selected opening payable does not belong to this supplier.");
      if (opening.status === "void") throw invalid("A void opening payable cannot receive payment.");
      const pending = await SupplierPayment.aggregate([{ $match: { openingPayable: opening._id, chequeStatus: { $in: activeChequeStatuses } } }, { $group: { _id: null, total: { $sum: "$amount" } } }]);
      const remaining = amountOf(Math.max(0, Number(opening.balance || 0) - Number(pending[0]?.total || 0)));
      if (remaining <= 0) throw conflict("This opening payable is already fully settled or covered by pending cheques.");
      if (paidAmount > remaining + 0.0001) throw conflict("Amount exceeds the opening balance not already covered by pending cheques.");
    }
    const now = new Date();
    const chequeStatus = isCheque ? (new Date(chequeDate).getTime() <= now.getTime() ? "due" : "issued") : "cleared";
    if (!isCheque && fundingAccount) {
      const workspace = await treasuryWorkspace();
      const available = Number((workspace.accounts as any[]).find((item) => String(item._id) === String(treasuryAccount))?.balance || 0);
      if (paidAmount > available + 0.0001) throw conflict(`Insufficient funds in ${fundingAccount.name}. Available: ${available.toLocaleString("en-RW")} RWF.`);
    }
    if (!isCheque && hasOpening) await applyOpeningPayment(openingPayable, paidAmount);
    const paymentTarget = hasPO
      ? hasLegacyPO ? { purchaseOrder } : { purchaseOrderAllocations: normalizedAllocations }
      : { openingPayable };
    const payment = await SupplierPayment.create({ paymentNumber: await nextNumber(isCheque ? "CHQ" : "SPY", SupplierPayment, "paymentNumber"), supplier, ...paymentTarget, ...(treasuryAccount ? { treasuryAccount } : {}), amount: paidAmount, method, chequeNumber, bankName, chequeDate: isCheque ? new Date(chequeDate) : undefined, chequeStatus, issuedAt: isCheque ? now : undefined, clearedAt: isCheque ? undefined : new Date(paidAt || now), reference, paidAt: paidAt || now, notes, statusHistory: [{ status: chequeStatus, at: now, note: isCheque ? "Cheque issued to supplier" : treasuryAccount ? "Payment recorded and cleared" : "Payment recorded before treasury configuration" }] });
    res.status(201).json({ data: await populatedPayment(payment._id) });
  } catch (error) { next(error); }
});

router.patch("/:id/cheque-status", async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) throw invalid("Invalid cheque record.");
    const status = String(req.body?.status || ""); const note = String(req.body?.note || "").trim();
    if (!["due", "deposited", "cleared", "bounced", "cancelled"].includes(status)) throw invalid("Select a valid cheque action.");
    const payment = await SupplierPayment.findById(req.params.id);
    if (!payment || payment.method !== "bank_cheque") throw new AppError(404, "SUPPLIER_CHEQUE_NOT_FOUND", "Cheque record not found.");
    const current = payment.chequeStatus || "cleared";
    if (status === "due") {
      if (current !== "bounced") throw conflict("Only a bounced cheque can be reactivated.");
      payment.clearedAt = undefined;
      payment.depositedAt = undefined;
      payment.chequeStatus = "due";
      payment.statusHistory.push({ status: "due", at: new Date(), note: note || "Bounced cheque reactivated; awaiting clearance" });
      await payment.save();
      res.json({ data: await populatedPayment(payment._id) });
      return;
    }
    if (["cleared", "bounced", "cancelled"].includes(current)) throw conflict(`A ${current} cheque cannot be changed.`);
    if (status === "deposited" && !["issued", "due"].includes(current)) throw conflict("Only an issued or due cheque can be deposited.");
    if (status === "cleared") {
      if (!payment.treasuryAccount) {
        const requestedAccount = req.body?.treasuryAccount;
        if (requestedAccount && mongoose.Types.ObjectId.isValid(requestedAccount)) payment.treasuryAccount = requestedAccount;
        else {
          const activeBanks = await TreasuryAccount.find({ type: "bank", status: "active" }).select("_id").lean();
          if (activeBanks.length !== 1) throw invalid("Select the bank account from which this cheque cleared.");
          payment.treasuryAccount = activeBanks[0]._id;
        }
      }
      const account: any = await TreasuryAccount.findOne({ _id: payment.treasuryAccount, type: "bank", status: "active" }).lean();
      if (!account) throw invalid("Select an active bank account for this cheque.");
      const workspace = await treasuryWorkspace();
      const available = Number((workspace.accounts as any[]).find((item) => String(item._id) === String(payment.treasuryAccount))?.balance || 0);
      if (Number(payment.amount) > available + 0.0001) throw conflict(`Insufficient funds to clear this cheque. Available account balance: ${available.toLocaleString("en-RW")} RWF.`);
      const allocations = allocationsForPayment(payment);
      if (allocations.length) {
        const allocationTotal = amountOf(allocations.reduce((sum: number, item: any) => sum + Number(item.amount || 0), 0));
        if (Math.abs(allocationTotal - Number(payment.amount)) > 0.001) throw invalid("Cheque allocations no longer match the cheque amount.");
        const orderIds = allocations.map((item: any) => new mongoose.Types.ObjectId(refId(item.purchaseOrder)));
        const [orders, committedPayments] = await Promise.all([
          PurchaseOrder.find({ _id: { $in: orderIds } }).select("_id supplier poNumber").lean(),
          committedPaymentsForOrders(orderIds, payment._id as mongoose.Types.ObjectId),
        ]);
        if (orders.length !== orderIds.length) throw invalid("A purchase order linked to this cheque no longer exists.");
        for (const allocation of allocations) {
          const orderId = refId(allocation.purchaseOrder);
          const order = orders.find((item: any) => String(item._id) === orderId) as any;
          if (!order || String(order.supplier) !== String(payment.supplier)) throw invalid("A purchase order linked to this cheque no longer belongs to the supplier.");
          const receivedValue = await receivedValueForPurchaseOrder(orderId);
          const committedByOthers = committedPayments.reduce((sum: number, item: any) => sum + allocationForOrder(item, orderId), 0);
          const availableForThisCheque = amountOf(Math.max(0, receivedValue - committedByOthers));
          if (Number(allocation.amount) > availableForThisCheque + 0.0001) throw conflict(`Received-goods balance for ${order.poNumber || "a linked order"} is now below this cheque allocation.`);
        }
      } else await applyOpeningPayment(payment.openingPayable, Number(payment.amount));
      payment.clearedAt = new Date(); payment.paidAt = payment.clearedAt;
    }
    if (status === "deposited") payment.depositedAt = new Date();
    payment.chequeStatus = status;
    payment.statusHistory.push({ status, at: new Date(), note: note || `Cheque marked ${status}` });
    await payment.save();
    res.json({ data: await populatedPayment(payment._id) });
  } catch (error) { next(error); }
});

export default router;
