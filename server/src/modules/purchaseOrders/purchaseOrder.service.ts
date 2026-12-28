import mongoose from "mongoose";
import PurchaseOrder from "./purchaseOrder.model";
import RawMaterial from "../raw-materials/rawMaterial.model";
import Inventory from "../inventory/inventory.model";
import InventoryTransaction from "../inventory/inventoryTransaction.model";
import SupplierMaterial from "../raw-materials/supplierMaterial.model";
import { supplierOfferQuotedPricePerPurchaseUnit } from "../raw-materials/supplierMaterialPricing";
import { calculateVatOnNet, extractVatFromGross, normalizeVatTreatment, roundMoney, vatRateFor } from "../../utils/vat";

const preparePurchaseOrderItems = async (data: any) => {
  if (!data?.supplier || !Array.isArray(data.items) || data.items.length === 0) {
    throw new Error("Select a supplier and at least one raw material.");
  }

  return Promise.all(
    data.items.map(async (item: any) => {
      const quantity = Number(item.quantity);
      if (!item?.rawMaterial || !Number.isFinite(quantity) || quantity <= 0) {
        throw new Error("Each purchase-order item needs a raw material and a positive quantity.");
      }

      const material = await RawMaterial.findById(item.rawMaterial).lean();
      if (!material || material.status === "Inactive") {
        throw new Error("Each purchase-order item must reference an active raw material.");
      }

      const offer = await SupplierMaterial.findOne({
        supplier: data.supplier,
        rawMaterial: material._id,
        status: "Active",
      }).lean();
      if (!offer) {
        throw new Error(`Raw material "${material.name}" is not an active offer for the selected supplier.`);
      }

      const stockUnit = String(material.unit || "kg").trim();
      const purchaseUnit = String(material.purchaseUnit || stockUnit).trim();
      const conversionFactor = purchaseUnit.toLowerCase() === stockUnit.toLowerCase()
        ? 1
        : Number(material.purchaseToStockFactor || 0);
      if (!Number.isFinite(conversionFactor) || conversionFactor <= 0) {
        throw new Error(`Configure how many ${stockUnit} are in one ${purchaseUnit} for ${material.name} before ordering it.`);
      }
      const offerUnitPrice = supplierOfferQuotedPricePerPurchaseUnit(offer, stockUnit, purchaseUnit, conversionFactor);
      const unitPrice = offerUnitPrice > 0 || Number(offer.unitPrice || 0) === 0
        ? offerUnitPrice
        : NaN;
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        throw new Error(`Update the supplier price for ${material.name} to use ${purchaseUnit} or ${stockUnit}.`);
      }
      const vatTreatment = normalizeVatTreatment((offer as any).vatTreatment);
      const vatRate = vatRateFor(vatTreatment, (offer as any).vatRate);
      const priceIncludesVat = Boolean((offer as any).priceIncludesVat);
      const inputVatRecoverable = Boolean((offer as any).inputVatRecoverable) && vatRate > 0;
      const quotedLineAmount = roundMoney(quantity * unitPrice);
      const taxAmount = priceIncludesVat
        ? extractVatFromGross(quotedLineAmount, vatTreatment, vatRate)
        : calculateVatOnNet(quotedLineAmount, vatTreatment, vatRate);
      const netTotal = priceIncludesVat ? roundMoney(quotedLineAmount - taxAmount) : quotedLineAmount;
      const payableTotal = priceIncludesVat ? quotedLineAmount : roundMoney(netTotal + taxAmount);
      return {
        rawMaterial: material._id,
        quantity,
        unit: purchaseUnit,
        stockQuantity: Number((quantity * conversionFactor).toFixed(6)),
        stockUnit,
        conversionFactorToStockUnit: conversionFactor,
        unitPrice,
        total: payableTotal,
        netTotal,
        taxAmount,
        vatTreatment,
        vatRate,
        priceIncludesVat,
        inputVatRecoverable,
        packSize: (offer as any).priceUnit === "pack" ? Number((offer as any).packSize || 0) : undefined,
      };
    }),
  );
};

// =====================================================
// CREATE PURCHASE ORDER
// =====================================================

export const createPurchaseOrder = async (
  data: any
) => {
  const preparedItems = await preparePurchaseOrderItems(data);

  const subtotal = roundMoney(preparedItems.reduce((sum, item) => sum + item.netTotal, 0));
  const tax = roundMoney(preparedItems.reduce((sum, item) => sum + item.taxAmount, 0));
  const total = roundMoney(preparedItems.reduce((sum, item) => sum + item.total, 0));
  let poNumber = String(data.poNumber || "").trim().toUpperCase();
  if (!poNumber) {
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const count = await PurchaseOrder.countDocuments({ poNumber: new RegExp(`^PO-${today}-`) });
    poNumber = `PO-${today}-${String(count + 1).padStart(3, "0")}`;
  }
  const purchaseOrder = await PurchaseOrder.create({
    ...data,
    poNumber,
    items: preparedItems,
    subtotal,
    tax,
    total,
  });

  return purchaseOrder;
};

// A draft may be freely corrected. A pending approval can be returned for
// correction as well, but an approved order is a supplier commitment and is
// protected from line changes; use the status workflow to return it to draft.
export const updatePurchaseOrder = async (id: string, data: any) => {
  const purchaseOrder = await PurchaseOrder.findById(id);
  if (!purchaseOrder) throw new Error("Purchase order not found.");
  if (!['draft', 'pending_approval'].includes(purchaseOrder.status)) {
    throw new Error("Only draft or pending-approval purchase orders can be edited. Return an approved order to draft before changing it.");
  }

  const preparedItems = await preparePurchaseOrderItems(data);
  const subtotal = roundMoney(preparedItems.reduce((sum, item) => sum + item.netTotal, 0));
  const tax = roundMoney(preparedItems.reduce((sum, item) => sum + item.taxAmount, 0));
  const total = roundMoney(preparedItems.reduce((sum, item) => sum + item.total, 0));

  purchaseOrder.set({
    supplier: data.supplier,
    orderDate: data.orderDate ? new Date(data.orderDate) : purchaseOrder.orderDate,
    expectedDeliveryDate: data.expectedDeliveryDate ? new Date(data.expectedDeliveryDate) : undefined,
    items: preparedItems,
    subtotal,
    tax,
    total,
    notes: String(data.notes || "").trim() || undefined,
  });
  await purchaseOrder.save();
  return purchaseOrder;
};

// =====================================================
// GET ALL PURCHASE ORDERS
// =====================================================

export const getPurchaseOrders = async () => {
  const purchaseOrders =
    await PurchaseOrder.find()
      .populate("supplier")
      .populate("items.rawMaterial")
      .sort({ createdAt: -1 });

  return purchaseOrders;
};

// =====================================================
// GET PURCHASE ORDER BY ID
// =====================================================

export const getPurchaseOrderById = async (
  id: string
) => {
  const purchaseOrder =
    await PurchaseOrder.findById(id)
      .populate("supplier")
      .populate("items.rawMaterial");

  return purchaseOrder;
};

// =====================================================
// UPDATE PURCHASE ORDER STATUS
// =====================================================

export const updatePurchaseOrderStatus = async (
  id: string,
  status: string
) => {
  if (status === "received") {
    throw new Error("Record the physical delivery as a Goods Received Note so stock is posted with a traceable supplier lot.");
  }
  // ===================================================
  // VALID STATUSES
  // ===================================================

  const allowedStatuses = [
    "draft",
    "pending_approval",
    "approved",
    "partially_received",
    "received",
    "cancelled",
  ];

  if (!allowedStatuses.includes(status)) {
    throw new Error(
      "Invalid purchase order status."
    );
  }

  // ===================================================
  // FIND PURCHASE ORDER
  // ===================================================

  const purchaseOrder =
    await PurchaseOrder.findById(id);

  if (!purchaseOrder) {
    throw new Error(
      "Purchase order not found."
    );
  }

  // ===================================================
  // RECEIVED IS FINAL
  // ===================================================

  if (purchaseOrder.status === "received") {
    throw new Error(
      "Purchase order has already been received and cannot be changed."
    );
  }

  const transitions: Record<string, string[]> = {
    draft: ["pending_approval", "cancelled"],
    pending_approval: ["approved", "draft", "cancelled"],
    approved: ["received", "cancelled"],
    partially_received: ["received", "cancelled"],
  };
  if (!transitions[purchaseOrder.status]?.includes(status)) {
    throw new Error(`Cannot change a ${purchaseOrder.status.replace(/_/g, " ")} purchase order to ${status.replace(/_/g, " ")}.`);
  }

  // ===================================================
  // ONLY APPROVED CAN BECOME RECEIVED
  // ===================================================

  if (
    status === "received" &&
    purchaseOrder.status !== "approved"
  ) {
    throw new Error(
      "Only approved purchase orders can be marked as received."
    );
  }

  // ===================================================
  // RECEIVE PURCHASE ORDER
  // ===================================================

  if (status === "received") {
    // -------------------------------------------------
    // VALIDATE ITEMS
    // -------------------------------------------------

    if (
      !purchaseOrder.items ||
      purchaseOrder.items.length === 0
    ) {
      throw new Error(
        "Purchase order has no items to receive."
      );
    }

    // -------------------------------------------------
    // START TRANSACTION
    // -------------------------------------------------

    const session =
      await mongoose.startSession();

    try {
      session.startTransaction();

      // ------------------------------------------------
      // RELOAD PO INSIDE TRANSACTION
      // ------------------------------------------------

      const currentPurchaseOrder =
        await PurchaseOrder.findById(id)
          .session(session);

      if (!currentPurchaseOrder) {
        throw new Error(
          "Purchase order not found."
        );
      }

      // ------------------------------------------------
      // DOUBLE RECEIVE PROTECTION
      // ------------------------------------------------

      if (
        currentPurchaseOrder.status ===
        "received"
      ) {
        throw new Error(
          "Purchase order has already been received."
        );
      }

      // ------------------------------------------------
      // CHECK APPROVAL AGAIN
      // ------------------------------------------------

      if (
        currentPurchaseOrder.status !==
        "approved"
      ) {
        throw new Error(
          "Only approved purchase orders can be marked as received."
        );
      }

      // ------------------------------------------------
      // UPDATE RAW MATERIAL STOCK
      // ------------------------------------------------

      for (
        const item of currentPurchaseOrder.items
      ) {
        // ----------------------------------------------
        // VALIDATE QUANTITY
        // ----------------------------------------------

        if (
          !item.quantity ||
          item.quantity <= 0
        ) {
          throw new Error(
            "Purchase order contains an invalid quantity."
          );
        }

        // ----------------------------------------------
        // FIND RAW MATERIAL
        // ----------------------------------------------

        const rawMaterial =
          await RawMaterial.findById(
            item.rawMaterial
          ).session(session);

        if (!rawMaterial) {
          throw new Error(
            "Raw material not found."
          );
        }

        // ----------------------------------------------
        // UNIT VALIDATION
        // ----------------------------------------------

        const stockUnit = String((item as any).stockUnit || rawMaterial.unit).trim();
        const purchaseUnit = String(item.unit || rawMaterial.unit).trim();
        const conversionFactor = Number(
          (item as any).conversionFactorToStockUnit ??
          (purchaseUnit.toLowerCase() === stockUnit.toLowerCase() ? 1 : rawMaterial.purchaseToStockFactor || 0),
        );
        if (stockUnit.toLowerCase() !== rawMaterial.unit.trim().toLowerCase()) {
          throw new Error(
            `Unit mismatch for raw material "${rawMaterial.name}".`
          );
        }
        if (!Number.isFinite(conversionFactor) || conversionFactor <= 0) {
          throw new Error(`Configure the ${purchaseUnit} to ${stockUnit} conversion for ${rawMaterial.name} before receiving it.`);
        }
        const stockQuantity = Number((Number(item.quantity) * conversionFactor).toFixed(6));

        // ----------------------------------------------
        // ADD RECEIVED QUANTITY TO STOCK
        // ----------------------------------------------

        rawMaterial.quantity += stockQuantity;

        rawMaterial.availableQuantity = Number(rawMaterial.quantity) - Number(rawMaterial.reservedQuantity || 0);

        // ----------------------------------------------
        // UPDATE LATEST COST
        // ----------------------------------------------

        const receiptPurchaseUnitPrice =
          Number(item.unitPrice) > 0
            ? Number(item.unitPrice)
            : Number(rawMaterial.costPerUnit || 0) * conversionFactor;
        const receiptUnitPrice = Number((receiptPurchaseUnitPrice / conversionFactor).toFixed(6));

        rawMaterial.costPerUnit =
          receiptUnitPrice;

        // ----------------------------------------------
        // SAVE RAW MATERIAL
        // ----------------------------------------------

        await rawMaterial.save({
          session,
        });

        // ----------------------------------------------
        // POST GOODS RECEIPT TO THE RAW-MATERIAL LEDGER
        // ----------------------------------------------
        const currentInventory = await Inventory.findOne({ rawMaterial: rawMaterial._id }).session(session);
        const before = currentInventory?.quantity ?? 0;
        const after = Number((before + stockQuantity).toFixed(6));
        const previousValue = before * (currentInventory?.averageCostPerUnit ?? 0);
        const averageCost = after > 0
          ? Number(((previousValue + stockQuantity * receiptUnitPrice) / after).toFixed(6))
          : 0;
        const minimumStock = rawMaterial.minimumStock ?? 0;
        const status = after <= 0 ? "Out of Stock" : after <= minimumStock ? "Low Stock" : "Available";

        const inventory = currentInventory
          ? await Inventory.findByIdAndUpdate(currentInventory._id, {
              $inc: { quantity: stockQuantity, availableQuantity: stockQuantity },
              $set: { averageCostPerUnit: averageCost, status, lastTransactionAt: new Date() },
            }, { new: true, session })
          : await Inventory.create([{
              rawMaterial: rawMaterial._id,
              rawMaterialName: rawMaterial.name,
              rawMaterialCode: rawMaterial.code,
              unit: rawMaterial.unit,
              quantity: after,
              reservedQuantity: 0,
              availableQuantity: after,
              minimumStock,
              averageCostPerUnit: averageCost,
              status,
              lastTransactionAt: new Date(),
            }], { session }).then(([created]) => created);

        if (!inventory) throw new Error("Unable to post the goods receipt to inventory.");

        await InventoryTransaction.create([{
          inventory: inventory._id,
          rawMaterial: rawMaterial._id,
          rawMaterialName: rawMaterial.name,
          rawMaterialCode: rawMaterial.code,
          type: "Purchase",
          quantity: stockQuantity,
          unit: rawMaterial.unit,
          unitCost: receiptUnitPrice,
          totalCost: Number((stockQuantity * receiptUnitPrice).toFixed(2)),
          quantityBefore: before,
          quantityAfter: after,
          referenceType: "PurchaseOrder",
          referenceId: currentPurchaseOrder._id,
          purchaseOrder: currentPurchaseOrder._id,
          transactionDate: new Date(),
        }], { session });
      }

      // ------------------------------------------------
      // CHANGE PURCHASE ORDER STATUS
      // ------------------------------------------------

      currentPurchaseOrder.status =
        "received";

      await currentPurchaseOrder.save({
        session,
      });

      // ------------------------------------------------
      // COMMIT TRANSACTION
      // ------------------------------------------------

      await session.commitTransaction();

      return currentPurchaseOrder;
    } catch (error) {
      // ------------------------------------------------
      // ROLLBACK
      // ------------------------------------------------

      await session.abortTransaction();

      throw error;
    } finally {
      // ------------------------------------------------
      // CLOSE SESSION
      // ------------------------------------------------

      await session.endSession();
    }
  }

  // ===================================================
  // NORMAL STATUS UPDATE
  // ===================================================

  purchaseOrder.status =
    status as
      | "draft"
      | "pending_approval"
      | "approved"
      | "partially_received"
      | "received"
      | "cancelled";

  await purchaseOrder.save();

  return purchaseOrder;
};

// =====================================================
// DELETE PURCHASE ORDER
// =====================================================

export const deletePurchaseOrder = async (
  id: string
) => {
  const purchaseOrder = await PurchaseOrder.findById(id);
  if (!purchaseOrder) return null;
  if (purchaseOrder.status !== "draft") {
    throw new Error("Only draft purchase orders can be deleted. Cancel an unapproved order instead.");
  }
  await purchaseOrder.deleteOne();

  return purchaseOrder;
};
