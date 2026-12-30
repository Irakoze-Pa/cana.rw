import mongoose from "mongoose";
import RawMaterial from "./rawMaterial.model";
import RawMaterialLot, { LotStatus } from "./rawMaterialLot.model";
import { addStock } from "../inventory/inventory.service";
import InventoryTransaction from "../inventory/inventoryTransaction.model";
import PurchaseOrder from "../purchaseOrders/purchaseOrder.model";
import SupplierMaterial from "./supplierMaterial.model";
import { supplierOfferQuotedPricePerPurchaseUnit } from "./supplierMaterialPricing";
import { calculateVatOnNet, normalizeVatTreatment, roundMoney, vatRateFor } from "../../utils/vat";
import { allocateDocumentNumber } from "../../utils/documentSequence";

export async function listLots(rawMaterialId?: string) { const query = rawMaterialId ? { rawMaterial: rawMaterialId } : {}; return RawMaterialLot.find(query).populate("rawMaterial", "name code unit purchaseUnit purchaseToStockFactor packSizes").populate("supplier", "name code").sort({ expiresAt: 1, receivedAt: -1 }).lean(); }
export async function createLot(rawMaterialId: string, input: { supplier: string; purchaseOrder?: string; lotNumber?: string; receivedQuantity: number; purchaseUnit?: string; receivedPackQuantity?: number; receivedPackSize?: number; unitCost: number; updateSupplierPrice?: boolean; priceIncludesVat?: boolean; vatTreatment?: string; vatRate?: number; inputVatRecoverable?: boolean; vatInvoiceNumber?: string; vatInvoiceDate?: string; receivedAt?: string; expiresAt?: string; status?: LotStatus; notes?: string }) {
  const session = await mongoose.startSession();
  let createdLotId = "";
  try {
    await session.withTransaction(async () => {
  if (!mongoose.Types.ObjectId.isValid(rawMaterialId)) throw new Error("Invalid raw material.");
  const material = await RawMaterial.findById(rawMaterialId).session(session);
  if (!material) throw new Error("Raw material not found.");
  if (!mongoose.Types.ObjectId.isValid(input.supplier)) throw new Error("Select the supplier that delivered this lot.");
  const receivedQuantity = Number(String(input.receivedQuantity ?? "").replace(/,/g, "").trim());
  let unitCost = Number(String(input.unitCost ?? "").replace(/,/g, "").trim());
  const hasActualCost = Number.isFinite(unitCost) && unitCost > 0;
  if (!Number.isFinite(receivedQuantity) || receivedQuantity <= 0) throw new Error("Received quantity must be greater than zero.");
  if (!Number.isFinite(unitCost) || unitCost < 0) throw new Error("Unit cost cannot be negative.");
  if (input.expiresAt && new Date(input.expiresAt) < new Date(input.receivedAt || Date.now())) throw new Error("Expiry date must be after the received date.");
  let purchaseOrder: any = null;
  let orderedItem: any = null;
  if (input.purchaseOrder) {
    if (!mongoose.Types.ObjectId.isValid(input.purchaseOrder)) throw new Error("Invalid purchase order.");
    purchaseOrder = await PurchaseOrder.findById(input.purchaseOrder).session(session);
    if (!purchaseOrder || !["approved", "partially_received"].includes(purchaseOrder.status)) throw new Error("Choose an approved purchase order that is still open for delivery.");
    if (String(purchaseOrder.supplier) !== String(input.supplier)) throw new Error("The delivery supplier must match the selected purchase order.");
    orderedItem = purchaseOrder.items.find((item: any) => String(item.rawMaterial) === String(material._id));
    if (!orderedItem) throw new Error("This raw material is not included on the selected purchase order.");
  }
  const stockUnit = String(material.unit || "kg").trim();
  const purchaseUnit = String(orderedItem?.unit || material.purchaseUnit || stockUnit).trim();
  const conversionFactor = Number(
    orderedItem?.conversionFactorToStockUnit ??
    (purchaseUnit.toLowerCase() === stockUnit.toLowerCase() ? 1 : material.purchaseToStockFactor || 0),
  );
  if (orderedItem?.stockUnit && String(orderedItem.stockUnit).toLowerCase() !== stockUnit.toLowerCase()) throw new Error(`The purchase order stock unit no longer matches ${material.name}'s material setup.`);
  if (!Number.isFinite(conversionFactor) || conversionFactor <= 0) throw new Error(`Configure how many ${stockUnit} are in one ${purchaseUnit} for ${material.name} before receiving it.`);
  if (input.purchaseUnit && input.purchaseUnit.toLowerCase() !== purchaseUnit.toLowerCase()) throw new Error(`Receive this material in ${purchaseUnit}, as set on the purchase order/material setup.`);
  if (purchaseOrder && orderedItem) {
    const previousLots = await RawMaterialLot.find({ purchaseOrder: purchaseOrder._id, rawMaterial: material._id }).select("receivedQuantity receivedPurchaseQuantity purchaseUnit unit").session(session).lean();
    const receivedSoFar = previousLots.reduce((sum, lot: any) => {
      const recordedUnit = String(lot.purchaseUnit || lot.unit || stockUnit);
      if (recordedUnit.toLowerCase() !== purchaseUnit.toLowerCase()) throw new Error(`Existing receipts for ${material.name} use ${recordedUnit}; resolve that unit mismatch before receiving more.`);
      return sum + Number(lot.receivedPurchaseQuantity ?? lot.receivedQuantity ?? 0);
    }, 0);
    const remaining = Number(orderedItem.quantity) - receivedSoFar;
    if (receivedQuantity > remaining + 0.000001) throw new Error(`Received quantity exceeds the open quantity on ${purchaseOrder.poNumber}. Remaining: ${Number(remaining.toFixed(3))} ${purchaseUnit}.`);
  }
  if (!hasActualCost) {
    if (Number(orderedItem?.unitPrice || 0) > 0) unitCost = Number(orderedItem.unitPrice);
    else {
      const supplierOffer: any = await SupplierMaterial.findOne({ supplier: input.supplier, rawMaterial: material._id, status: "Active", unitPrice: { $gt: 0 } }).select("unitPrice priceUnit packSize vatTreatment vatRate priceIncludesVat inputVatRecoverable").session(session).lean();
      const offerPrice = supplierOffer
        ? supplierOfferQuotedPricePerPurchaseUnit(supplierOffer, stockUnit, purchaseUnit, conversionFactor)
        : 0;
      unitCost = offerPrice > 0 ? offerPrice : Number(material.costPerUnit || 0) * conversionFactor;
    }
  }
  const vatTreatment = normalizeVatTreatment(input.vatTreatment);
  const vatRate = vatRateFor(vatTreatment, input.vatRate);
  const supplierPriceIncludesVat = Boolean(input.priceIncludesVat);
  const inputVatRecoverable = Boolean(input.inputVatRecoverable) && vatRate > 0;
  const vatInvoiceNumber = String(input.vatInvoiceNumber || "").trim();
  if (inputVatRecoverable && !vatInvoiceNumber) {
    throw new Error("Enter the supplier VAT/EBM invoice number before marking input VAT as recoverable.");
  }
  if (input.vatInvoiceDate && !Number.isFinite(new Date(input.vatInvoiceDate).getTime())) {
    throw new Error("Enter a valid supplier VAT invoice date.");
  }
  const grossPurchaseUnitPrice = supplierPriceIncludesVat
    ? unitCost
    : roundMoney(unitCost * (1 + vatRate / 100));
  const netPurchaseUnitPrice = supplierPriceIncludesVat && vatRate > 0
    ? roundMoney(unitCost / (1 + vatRate / 100))
    : unitCost;
  const vatPerPurchaseUnit = vatRate > 0
    ? roundMoney(grossPurchaseUnitPrice - netPurchaseUnitPrice)
    : 0;
  const inventoryPurchaseUnitCost = inputVatRecoverable
    ? netPurchaseUnitPrice
    : grossPurchaseUnitPrice;
  const vatAmount = roundMoney(vatPerPurchaseUnit * receivedQuantity);
  const supplierPayableAmount = roundMoney(grossPurchaseUnitPrice * receivedQuantity);
  const recoverableVatAmount = inputVatRecoverable ? vatAmount : 0;
  const receivedStockQuantity = Number((receivedQuantity * conversionFactor).toFixed(6));
  const receivedPackQuantity = Number(input.receivedPackQuantity || 0);
  const receivedPackSize = Number(input.receivedPackSize || 0);
  if (receivedPackQuantity > 0 || receivedPackSize > 0) {
    if (!Number.isInteger(receivedPackQuantity) || receivedPackQuantity <= 0 || receivedPackSize <= 0) {
      throw new Error("Enter a whole number of packs and a valid pack size.");
    }
    const validPackSize = (material.packSizes || []).some((size: number) => Math.abs(Number(size) - receivedPackSize) < 0.000001);
    if (!validPackSize) throw new Error(`Choose a pack size configured for ${material.name}.`);
    const packStockQuantity = receivedPackQuantity * receivedPackSize;
    if (Math.abs(packStockQuantity - receivedStockQuantity) > Math.max(0.001, receivedStockQuantity * 0.000001)) {
      throw new Error(`Pack quantity does not match the received ${stockUnit} quantity.`);
    }
  }
  const stockUnitCost = Number((inventoryPurchaseUnitCost / conversionFactor).toFixed(6));
  const lotNumber = input.lotNumber?.trim().toUpperCase() || await allocateDocumentNumber("LOT", RawMaterialLot, "lotNumber", { width: 5, session });
  const grnNumber = await allocateDocumentNumber("GRN", RawMaterialLot, "grnNumber", { width: 5, session });
  const conversionNote = `Supplier price ${unitCost.toLocaleString("en-RW")} RWF/${purchaseUnit} (${supplierPriceIncludesVat ? "VAT inclusive" : "VAT exclusive"}); inventory cost ${inventoryPurchaseUnitCost.toLocaleString("en-RW")} RWF/${purchaseUnit}${vatRate ? `; VAT ${vatRate}%${inputVatRecoverable ? " recoverable" : " included in cost"}` : ""}. Posted ${receivedStockQuantity.toLocaleString("en-RW")} ${stockUnit} at ${stockUnitCost.toLocaleString("en-RW")} RWF/${stockUnit}.`;
  const packNote = receivedPackQuantity && receivedPackSize
    ? `Physically received ${receivedPackQuantity} packs × ${receivedPackSize} ${stockUnit}.`
    : "";
  const notes = [conversionNote, packNote, String(input.notes || "").trim()].filter(Boolean).join("\n");
  const [lot] = await RawMaterialLot.create([{ grnNumber, lotNumber, rawMaterial: material._id, supplier: input.supplier, purchaseOrder: purchaseOrder?._id, receivedQuantity: receivedStockQuantity, availableQuantity: receivedStockQuantity, unit: stockUnit, receivedPurchaseQuantity: receivedQuantity, purchaseUnit, receivedPackQuantity: receivedPackQuantity || undefined, receivedPackSize: receivedPackSize || undefined, conversionFactorToStockUnit: conversionFactor, purchaseUnitCost: unitCost, unitCost: stockUnitCost, supplierPayableAmount, vatTreatment, vatRate, supplierPriceIncludesVat, vatAmount, recoverableVatAmount, inputVatRecoverable, vatInvoiceNumber, vatInvoiceDate: input.vatInvoiceDate ? new Date(input.vatInvoiceDate) : undefined, receivedAt: input.receivedAt ? new Date(input.receivedAt) : new Date(), expiresAt: input.expiresAt ? new Date(input.expiresAt) : undefined, status: input.status || "available", notes }], { session });
  createdLotId = String(lot._id);
  if (lot.status === "available") await addStock({ rawMaterial: material._id.toString(), quantity: lot.receivedQuantity, unitCost: lot.unitCost, lotNumber: lot.lotNumber, type: "Purchase", referenceType: purchaseOrder ? "PurchaseOrder" : "Manual", referenceId: purchaseOrder?._id?.toString(), purchaseOrder: purchaseOrder?._id?.toString(), reason: `Lot ${lot.lotNumber} received`, notes: lot.notes, session });
  if (input.updateSupplierPrice && hasActualCost) {
    await SupplierMaterial.findOneAndUpdate({ supplier: input.supplier, rawMaterial: material._id }, { $set: { unitPrice: netPurchaseUnitPrice, priceUnit: purchaseUnit, packSize: undefined, vatTreatment, vatRate, priceIncludesVat: false, inputVatRecoverable, status: "Active" } }, { new: true, session });
  }
  if (purchaseOrder) {
    const receipts = await RawMaterialLot.find({ purchaseOrder: purchaseOrder._id }).select("rawMaterial receivedQuantity receivedPurchaseQuantity purchaseUnit unit").session(session).lean();
    purchaseOrder.status = purchaseOrder.items.every((item: any) => {
      const itemUnit = String(item.unit || stockUnit);
      const received = receipts.filter((receipt: any) => String(receipt.rawMaterial) === String(item.rawMaterial)).reduce((sum, receipt: any) => {
        const recordedUnit = String(receipt.purchaseUnit || receipt.unit || itemUnit);
        return recordedUnit.toLowerCase() === itemUnit.toLowerCase() ? sum + Number(receipt.receivedPurchaseQuantity ?? receipt.receivedQuantity ?? 0) : sum;
      }, 0);
      return received + 0.000001 >= Number(item.quantity);
    }) ? "received" : "partially_received";
    await purchaseOrder.save({ session });
  }
    });
    return RawMaterialLot.findById(createdLotId).populate("rawMaterial", "name code unit purchaseUnit purchaseToStockFactor packSizes").populate("supplier", "name code");
  } finally {
    await session.endSession();
  }
}

export async function releaseLot(rawMaterialId: string, lotId: string) {
  if (!mongoose.Types.ObjectId.isValid(rawMaterialId) || !mongoose.Types.ObjectId.isValid(lotId)) throw new Error("Invalid material lot.");
  const session = await mongoose.startSession();
  let releasedLotId = "";
  try {
    await session.withTransaction(async () => {
      const lot = await RawMaterialLot.findOne({ _id: lotId, rawMaterial: rawMaterialId }).session(session);
      if (!lot) throw new Error("Material lot not found.");
      if (lot.status !== "quarantined") throw new Error("Only quarantined lots can be released to stock.");
      if (lot.expiresAt && lot.expiresAt <= new Date()) throw new Error("An expired lot cannot be released to stock.");
      if (lot.availableQuantity <= 0) throw new Error("A lot with no available quantity cannot be released.");
      await addStock({ rawMaterial: rawMaterialId, quantity: lot.availableQuantity, unitCost: lot.unitCost, lotNumber: lot.lotNumber, type: "Purchase", referenceType: "Manual", reason: `Lot ${lot.lotNumber} released after quality check`, notes: lot.notes, session });
      lot.status = "available";
      await lot.save({ session });
      releasedLotId = String(lot._id);
    });
  } finally {
    await session.endSession();
  }
  return RawMaterialLot.findById(releasedLotId).populate("rawMaterial", "name code unit purchaseUnit purchaseToStockFactor packSizes").populate("supplier", "name code");
}

export async function getLotTrace(lotId: string) {
  if (!mongoose.Types.ObjectId.isValid(lotId)) throw new Error("Invalid material lot.");
  const lot = await RawMaterialLot.findById(lotId).populate("rawMaterial", "name code unit purchaseUnit purchaseToStockFactor packSizes").populate("supplier", "name code").lean();
  if (!lot) throw new Error("Material lot not found.");
  const transactions = await InventoryTransaction.find({ rawMaterial: lot.rawMaterial?._id || lot.rawMaterial, lotNumber: lot.lotNumber })
    .sort({ transactionDate: 1, createdAt: 1 })
    .populate("productionBatch", "batchNo batchNumber productName productCode status plannedQuantity actualQuantity unit")
    .populate("productionOrder", "productionOrderNo")
    .select("type quantity unit lotNumber reason notes transactionDate productionBatch productionOrder")
    .lean();
  const issuedQuantity = transactions.filter((item) => item.type === "Production Issue").reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const returnedQuantity = transactions.filter((item) => item.type === "Production Return").reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  return { lot, transactions, summary: { receivedQuantity: Number(lot.receivedQuantity || 0), availableQuantity: Number(lot.availableQuantity || 0), issuedQuantity, returnedQuantity } };
}
