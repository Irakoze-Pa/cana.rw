import mongoose from "mongoose";
import RawMaterial from "./rawMaterial.model";
import { createInventory } from "../inventory/inventory.service";
import Inventory from "../inventory/inventory.model";
import InventoryTransaction from "../inventory/inventoryTransaction.model";
import RawMaterialLot from "./rawMaterialLot.model";
import SupplierMaterial from "./supplierMaterial.model";
import Formula from "../formula/formula.model";
import RawMaterialConsumption from "../production/materialConsumption/materialConsumption.model";
import { resolveCurrentMaterialPrices } from "./materialPrice.service";
import Product from "../product/product.model";

export interface CreateRawMaterialData {
  name: string;
  code?: string;
  category: string;
  unit: string;
  purchaseUnit?: string;
  purchaseToStockFactor?: number;
  packSizes?: number[];

  quantity?: number;
  reservedQuantity?: number;
  availableQuantity?: number;

  minimumStock?: number;

  costPerUnit?: number;

  supplier?: string;

  appliesToProduct?: string | null;

  status?: "Active" | "Inactive";
}

export interface UpdateRawMaterialData {
  name?: string;
  code?: string;
  category?: string;
  unit?: string;
  purchaseUnit?: string;
  purchaseToStockFactor?: number;
  packSizes?: number[];

  quantity?: number;
  reservedQuantity?: number;
  availableQuantity?: number;

  minimumStock?: number;

  costPerUnit?: number;

  supplier?: string;

  appliesToProduct?: string | null;

  status?: "Active" | "Inactive";
}

/**
 * =========================================================
 * HELPER
 * =========================================================
 *
 * Calculates the quantity that is actually available.
 *
 * availableQuantity =
 * quantity - reservedQuantity
 *
 * Example:
 *
 * quantity         = 500
 * reservedQuantity = 100
 * available        = 400
 */
const calculateAvailableQuantity = (
  quantity: number,
  reservedQuantity: number
) => {
  if (reservedQuantity > quantity) {
    throw new Error(
      "Reserved quantity cannot be greater than current quantity"
    );
  }

  return Math.max(
    0,
    quantity - reservedQuantity
  );
};

const normalizePackSizes = (sizes?: number[]) => [...new Set((sizes || []).map(Number).filter((size) => Number.isFinite(size) && size > 0))].sort((left, right) => left - right);

const normalizePurchaseSettings = (
  stockUnit: string,
  purchaseUnit?: string,
  purchaseToStockFactor?: number,
) => {
  const normalizedStockUnit = stockUnit.trim();
  const normalizedPurchaseUnit = String(purchaseUnit || normalizedStockUnit).trim();
  if (!normalizedPurchaseUnit) throw new Error("Select a purchase unit.");
  if (normalizedPurchaseUnit.toLowerCase() === normalizedStockUnit.toLowerCase()) {
    return { purchaseUnit: normalizedPurchaseUnit, purchaseToStockFactor: 1 };
  }
  const factor = Number(purchaseToStockFactor);
  if (!Number.isFinite(factor) || factor <= 0) {
    throw new Error(`Enter how many ${normalizedStockUnit} are in one ${normalizedPurchaseUnit}.`);
  }
  return { purchaseUnit: normalizedPurchaseUnit, purchaseToStockFactor: factor };
};

const isStickerMaterial = (name: string, category: string) =>
  /^Packaging\s*[·-]\s*Labels\s*&\s*branding$/i.test(category) && /sticker|label/i.test(name);

async function resolveStickerProduct(
  productId: string | null | undefined,
  name: string,
  category: string,
  requireProduct: boolean,
) {
  const isLabelPackaging = /^Packaging\s*[·-]\s*Labels\s*&\s*branding$/i.test(category);
  if (!isStickerMaterial(name, category)) {
    if (productId && isLabelPackaging) throw new Error("Name this product-linked stock item as a sticker or label so production can identify it automatically.");
    return undefined;
  }
  if (!productId) {
    if (requireProduct) {
      throw new Error("Select the finished product this sticker belongs to. Each product must have its own sticker stock item.");
    }
    return undefined;
  }
  if (!mongoose.Types.ObjectId.isValid(productId)) {
    throw new Error("Select a valid finished product for this sticker.");
  }
  const product = await Product.findById(productId).select("name status").lean();
  if (!product || product.status !== "Active") {
    throw new Error("Select an active finished product for this sticker.");
  }
  return product;
}

async function ensureStickerProductIsUnambiguous(productId: string, excludeId?: string) {
  const filter: Record<string, unknown> = {
    appliesToProduct: productId,
    category: "Packaging · Labels & branding",
    name: /sticker|label/i,
    status: "Active",
  };
  if (excludeId) filter._id = { $ne: excludeId };
  const existing = await RawMaterial.findOne(filter).select("name code").lean();
  if (existing) {
    throw new Error(`An active sticker stock item is already linked to this product (${existing.name}, ${existing.code}). Edit that item or deactivate it before adding another.`);
  }
}

function formatProductStickerName(name: string, productName: string) {
  const trimmed = name.trim();
  if (trimmed.toLowerCase().includes(productName.toLowerCase())) return trimmed;
  const label = /^stickers?$/i.test(trimmed)
    ? "Sticker"
    : /^stickers?\s*[·-]/i.test(trimmed)
      ? trimmed.split(/[·-]/, 1)[0].trim()
      : trimmed;
  return `${label} · ${productName}`;
}

/** Repairs legacy balances so the material master always obeys: available = current - reserved. */
const reconcileAvailableQuantities = async () => {
  await RawMaterial.updateMany({}, [
    {
      $set: {
        availableQuantity: {
          $max: [0, { $subtract: [{ $ifNull: ["$quantity", 0] }, { $ifNull: ["$reservedQuantity", 0] }] }],
        },
      },
    },
  ], { updatePipeline: true });
};

/**
 * Separate operational packaging from paint ingredients. Older registers used
 * a generic “Other” or “Packaging” value, which made containers and stickers
 * appear beside pigments in purchasing and stock reports.
 */
const classifyLegacyPackaging = async () => {
  const generic = { $in: ["Other", "Packaging", ""] };
  await Promise.all([
    RawMaterial.updateMany(
      { category: generic, name: /sticker|label/i },
      { $set: { category: "Packaging · Labels & branding", unit: "pcs" } },
    ),
    RawMaterial.updateMany(
      { category: generic, name: /indobo|bucket|container|can|lid|pack/i },
      { $set: { category: "Packaging · Containers & packs" } },
    ),
  ]);
};

/** Whiting is purchased and controlled in standard 50 kg bags. */
const standardizeWhitingPackaging = async () => {
  const whitingMaterials = await RawMaterial.find({ name: /whiting/i }).select("_id").lean();
  if (!whitingMaterials.length) return;
  const ids = whitingMaterials.map((material) => material._id);
  await Promise.all([
    RawMaterial.updateMany(
      { _id: { $in: ids } },
      { $set: { unit: "kg", packSizes: [50] } },
    ),
    Inventory.updateMany(
      { rawMaterial: { $in: ids } },
      { $set: { unit: "kg" } },
    ),
  ]);
};

/**
 * =========================================================
 * CREATE RAW MATERIAL
 * =========================================================
 */
export const createRawMaterial = async (
  data: CreateRawMaterialData
) => {
  const requestedCode = data.code?.trim().toUpperCase();
  const year = new Date().getFullYear();
  const existingCodes = await RawMaterial.find({ code: new RegExp(`^RM-${year}-\\d+$`) }).select("code").lean();
  const nextSequence = existingCodes.reduce((highest, material) => {
    const sequence = Number(String(material.code).split("-").pop());
    return Number.isFinite(sequence) ? Math.max(highest, sequence) : highest;
  }, 0) + 1;
  const code = requestedCode || `RM-${year}-${String(nextSequence).padStart(5, "0")}`;

  const product = await resolveStickerProduct(
    data.appliesToProduct,
    data.name,
    data.category,
    true,
  );
  if (product && data.appliesToProduct) {
    await ensureStickerProductIsUnambiguous(data.appliesToProduct);
  }
  const materialName = product
    ? formatProductStickerName(data.name, product.name)
    : data.name.trim();

  /**
   * Check duplicate material code
   */
  const existingMaterial =
    await RawMaterial.findOne({
      code,
    });

  if (existingMaterial) {
    throw new Error(
      "Raw material code already exists"
    );
  }

  /**
   * Normalize quantity
   */
  const quantity =
    Number(data.quantity ?? 0);

  /**
   * Normalize reserved quantity
   */
  const reservedQuantity =
    Number(
      data.reservedQuantity ?? 0
    );

  /**
   * Validate quantities
   */
  if (quantity < 0) {
    throw new Error(
      "Quantity cannot be negative"
    );
  }

  if (reservedQuantity < 0) {
    throw new Error(
      "Reserved quantity cannot be negative"
    );
  }

  const stockUnit = isStickerMaterial(data.name, data.category)
    ? "pcs"
    : /whiting/i.test(data.name)
      ? "kg"
      : data.unit.trim();
  const purchaseSettings = normalizePurchaseSettings(
    stockUnit,
    data.purchaseUnit,
    data.purchaseToStockFactor,
  );

  /**
   * Calculate available quantity
   */
  const availableQuantity =
    calculateAvailableQuantity(
      quantity,
      reservedQuantity
    );

  /**
   * Create raw material
   */
  const rawMaterial =
    await RawMaterial.create({
      name: materialName,

      code,

      category:
        data.category.trim(),

      unit: stockUnit,

      ...purchaseSettings,

      packSizes: /whiting/i.test(data.name) ? [50] : normalizePackSizes(data.packSizes),

      quantity,

      reservedQuantity,

      availableQuantity,

      minimumStock:
        Number(
          data.minimumStock ?? 0
        ),

      costPerUnit:
        Number(data.costPerUnit ?? 0),

      ...(data.supplier ? { supplier: data.supplier } : {}),

      ...(product && data.appliesToProduct ? { appliesToProduct: data.appliesToProduct } : {}),

      status:
        data.status ?? "Active",
    });

  // Every new material receives a ledger record. Its opening quantity is
  // posted as an auditable opening-balance transaction instead of becoming an
  // orphaned stock number in master data.
  await createInventory({
    rawMaterial: rawMaterial._id.toString(),
    openingQuantity: quantity,
    openingCostPerUnit: Number(data.costPerUnit ?? 0),
    notes: "Opening balance created with raw material master data.",
  });

  /**
   * Return populated material
   */
  return await RawMaterial.findById(
    rawMaterial._id
  ).populate(
    "supplier",
    "name code"
  ).populate("appliesToProduct", "name code");
};

/**
 * =========================================================
 * GET ALL RAW MATERIALS
 * =========================================================
 */
export const getRawMaterials =
  async () => {
    await Promise.all([reconcileAvailableQuantities(), classifyLegacyPackaging(), standardizeWhitingPackaging()]);
    const materials = await RawMaterial.find()
      .populate(
        "supplier",
        "name code"
      )
      .populate("appliesToProduct", "name code")
      .sort({
        createdAt: -1,
      });

    // The inventory ledger is the single source of truth for quantities.
    // Setup owns the material configuration; this keeps its stock display in
    // lockstep with the Raw-material store without copying balances in UI.
    const materialIds = materials.map((material) => material._id);
    const [inventoryRecords, currentPrices] = await Promise.all([
      Inventory.find({ rawMaterial: { $in: materialIds } })
        .select("rawMaterial quantity reservedQuantity availableQuantity averageCostPerUnit updatedAt")
        .lean(),
      resolveCurrentMaterialPrices(materialIds),
    ]);
    const inventoryByMaterialId = new Map(
      inventoryRecords.map((inventory) => [
        inventory.rawMaterial.toString(),
        inventory,
      ])
    );

    return materials.map((material) => {
      const inventory = inventoryByMaterialId.get(material._id.toString());
      const inventoryCost = Number(inventory?.averageCostPerUnit || 0);
      const currentPrice = currentPrices.get(material._id.toString());
      const currentPurchasePrice = Number(currentPrice?.unitPrice || 0);
      const valuationCost = Number(inventory?.quantity || 0) > 0
        ? inventoryCost
        : currentPurchasePrice;

      return {
        ...material.toObject(),
        quantity: Number(inventory?.quantity || 0),
        reservedQuantity: Number(inventory?.reservedQuantity || 0),
        availableQuantity: Number(inventory?.availableQuantity || 0),
        // `costPerUnit` remains for existing clients, but now has one meaning
        // everywhere: the current/replacement price resolved for production.
        costPerUnit: currentPurchasePrice,
        currentPurchasePrice,
        currentPriceSource: currentPrice?.source || "unpriced",
        currentSupplier: currentPrice?.supplier
          ? { _id: currentPrice.supplier, name: currentPrice.supplierName || "Supplier" }
          : undefined,
        currentPriceUpdatedAt: currentPrice?.offerUpdatedAt,
        inventoryAverageCostPerUnit: inventoryCost,
        valuationCostPerUnit: valuationCost,
        valuationCostSource:
          Number(inventory?.quantity || 0) > 0 && inventoryCost > 0
            ? "inventory_weighted_average"
            : currentPurchasePrice > 0
              ? currentPrice?.source || "current_price"
              : "unpriced",
      };
    });
  };

/**
 * =========================================================
 * GET RAW MATERIAL BY ID
 * =========================================================
 */
export const getRawMaterialById =
  async (id: string) => {
    await Promise.all([reconcileAvailableQuantities(), standardizeWhitingPackaging()]);
    const [material, inventory, currentPrices] = await Promise.all([
      RawMaterial.findById(id).populate("supplier", "name code").populate("appliesToProduct", "name code"),
      Inventory.findOne({ rawMaterial: id })
        .select("quantity reservedQuantity availableQuantity averageCostPerUnit updatedAt")
        .lean(),
      resolveCurrentMaterialPrices([id]),
    ]);
    if (!material) return material;
    const inventoryCost = Number(inventory?.averageCostPerUnit || 0);
    const currentPrice = currentPrices.get(String(material._id));
    const currentPurchasePrice = Number(currentPrice?.unitPrice || 0);
    const valuationCost = Number(inventory?.quantity || 0) > 0
      ? inventoryCost
      : currentPurchasePrice;
    return {
      ...material.toObject(),
      quantity: Number(inventory?.quantity || 0),
      reservedQuantity: Number(inventory?.reservedQuantity || 0),
      availableQuantity: Number(inventory?.availableQuantity || 0),
      costPerUnit: currentPurchasePrice,
      currentPurchasePrice,
      currentPriceSource: currentPrice?.source || "unpriced",
      currentSupplier: currentPrice?.supplier
        ? { _id: currentPrice.supplier, name: currentPrice.supplierName || "Supplier" }
        : undefined,
      currentPriceUpdatedAt: currentPrice?.offerUpdatedAt,
      inventoryAverageCostPerUnit: inventoryCost,
      valuationCostPerUnit: valuationCost,
      valuationCostSource:
        Number(inventory?.quantity || 0) > 0 && inventoryCost > 0
          ? "inventory_weighted_average"
          : currentPurchasePrice > 0
            ? currentPrice?.source || "current_price"
            : "unpriced",
    };
  };

/**
 * =========================================================
 * UPDATE RAW MATERIAL
 * =========================================================
 */
export const updateRawMaterial =
  async (
    id: string,
    data: UpdateRawMaterialData
  ) => {
    /**
     * Find existing material first.
     */
    const existingRawMaterial =
      await RawMaterial.findById(id);

    if (!existingRawMaterial) {
      throw new Error(
        "Raw material not found"
      );
    }

    const effectiveName = data.name?.trim() || existingRawMaterial.name;
    const effectiveCategory = data.category?.trim() || existingRawMaterial.category;
    const hasStickerProductUpdate = Object.prototype.hasOwnProperty.call(data, "appliesToProduct");
    const nextStickerProductId = hasStickerProductUpdate
      ? (data.appliesToProduct || undefined)
      : existingRawMaterial.appliesToProduct?.toString();
    const stickerProduct = await resolveStickerProduct(
      nextStickerProductId,
      effectiveName,
      effectiveCategory,
      false,
    );
    if (isStickerMaterial(effectiveName, effectiveCategory)) data.unit = "pcs";
    const currentStickerProductId = existingRawMaterial.appliesToProduct?.toString();
    if (
      hasStickerProductUpdate &&
      nextStickerProductId !== currentStickerProductId &&
      (nextStickerProductId || currentStickerProductId)
    ) {
      const [inventory, linkedFormula, linkedConsumption, linkedLot, linkedOffer, linkedTransaction] = await Promise.all([
        Inventory.findOne({ rawMaterial: existingRawMaterial._id }).select("quantity reservedQuantity").lean(),
        Formula.exists({ "items.rawMaterial": existingRawMaterial._id }),
        RawMaterialConsumption.exists({ "items.rawMaterial": existingRawMaterial._id }),
        RawMaterialLot.exists({ rawMaterial: existingRawMaterial._id }),
        SupplierMaterial.exists({ rawMaterial: existingRawMaterial._id }),
        InventoryTransaction.exists({ rawMaterial: existingRawMaterial._id }),
      ]);
      if (
        Number(inventory?.quantity || 0) > 0 || Number(inventory?.reservedQuantity || 0) > 0 ||
        linkedFormula || linkedConsumption || linkedLot || linkedOffer || linkedTransaction
      ) {
        throw new Error("This sticker already has stock or transaction history. Keep it unchanged and create a separate product sticker item, then move stock with an audited adjustment.");
      }
      if (stickerProduct && nextStickerProductId) {
        await ensureStickerProductIsUnambiguous(nextStickerProductId, id);
      }
    }
    if (currentStickerProductId && !stickerProduct) {
      throw new Error("This product sticker cannot be renamed or recategorized as another material. Create a separate raw-material item for the other use.");
    }
    if (/whiting/i.test(effectiveName)) {
      data.unit = "kg";
      data.packSizes = [50];
    }

    const stockUnit = data.unit?.trim() || existingRawMaterial.unit;
    const purchaseSettings = normalizePurchaseSettings(
      stockUnit,
      data.purchaseUnit ?? existingRawMaterial.purchaseUnit,
      data.purchaseToStockFactor ?? existingRawMaterial.purchaseToStockFactor,
    );

    if (data.quantity !== undefined) {
      const inventory = await Inventory.findOne({ rawMaterial: existingRawMaterial._id });
      if (inventory) {
        throw new Error("Stock is controlled by Inventory. Use a stock adjustment or goods receipt instead of editing quantity here.");
      }
    }

    /**
     * Normalize code
     */
    if (data.code) {
      data.code =
        data.code
          .trim()
          .toUpperCase();

      /**
       * Check duplicate code
       */
      const existingMaterial =
        await RawMaterial.findOne({
          code: data.code,
          _id: {
            $ne: id,
          },
        });

      if (existingMaterial) {
        throw new Error(
          "Raw material code already exists"
        );
      }
    }

    /**
     * Determine final quantity.
     *
     * If quantity is not included in update,
     * keep existing quantity.
     */
    const quantity =
      data.quantity !== undefined
        ? Number(data.quantity)
        : existingRawMaterial.quantity;

    /**
     * Determine final reserved quantity.
     */
    const reservedQuantity =
      data.reservedQuantity !==
      undefined
        ? Number(
            data.reservedQuantity
          )
        : existingRawMaterial.reservedQuantity;

    /**
     * Validate quantity
     */
    if (quantity < 0) {
      throw new Error(
        "Quantity cannot be negative"
      );
    }

    /**
     * Validate reserved quantity
     */
    if (reservedQuantity < 0) {
      throw new Error(
        "Reserved quantity cannot be negative"
      );
    }

    /**
     * Calculate available quantity
     */
    const availableQuantity =
      calculateAvailableQuantity(
        quantity,
        reservedQuantity
      );

    /**
     * Build update object.
     */
    const updateData: Record<
      string,
      unknown
    > = {
      ...data,

      ...purchaseSettings,

      quantity,

      reservedQuantity,

      availableQuantity,
    };

    // Cost is calculated by inventory receipts and adjustments. Ignore stale
    // clients attempting to update it through Materials Setup.
    delete updateData.costPerUnit;
    if (hasStickerProductUpdate) {
      updateData.appliesToProduct = stickerProduct?._id || null;
    }

    /**
     * Normalize common string fields.
     */
    if (data.name !== undefined) {
      updateData.name = stickerProduct
        ? formatProductStickerName(data.name, stickerProduct.name)
        : data.name.trim();
    }

    if (
      data.category !== undefined
    ) {
      updateData.category =
        data.category.trim();
    }

    if (data.unit !== undefined) {
      updateData.unit =
        data.unit.trim();
    }

    if (data.packSizes !== undefined) updateData.packSizes = normalizePackSizes(data.packSizes);

    /**
     * Update material.
     */
    const updatedRawMaterial = await RawMaterial.findByIdAndUpdate(
      id,
      updateData,
      {
        returnDocument: "after",
        runValidators: true,
      }
    ).populate(
      "supplier",
      "name code"
    ).populate("appliesToProduct", "name code");

    // Keep the operational inventory snapshot aligned when a material is
    // renamed, reactivated, or its unit/minimum level changes in setup.
    // Quantity itself continues to be controlled only by inventory movements.
    if (updatedRawMaterial) {
      const inventory = await Inventory.findOne({
        rawMaterial: updatedRawMaterial._id,
      });
      if (inventory) {
        const quantity = Number(inventory.quantity || 0);
        const minimumStock = Number(updatedRawMaterial.minimumStock || 0);
        const status =
          updatedRawMaterial.status !== "Active"
            ? "Inactive"
            : quantity <= 0
              ? "Out of Stock"
              : quantity <= minimumStock
                ? "Low Stock"
                : "Available";
        await Inventory.updateOne(
          { _id: inventory._id },
          {
            $set: {
              rawMaterialName: updatedRawMaterial.name,
              rawMaterialCode: updatedRawMaterial.code,
              unit: updatedRawMaterial.unit,
              minimumStock,
              status,
            },
          }
        );
      }
    }

    return updatedRawMaterial;
  };

/**
 * =========================================================
 * DELETE RAW MATERIAL
 * =========================================================
 */
export const deleteRawMaterial =
  async (id: string, purgeTestData = false) => {
    const rawMaterial =
      await RawMaterial.findById(
        id
      );

    if (!rawMaterial) {
      throw new Error(
        "Raw material not found"
      );
    }

    const [formulaUsage, consumptionUsage] =
      await Promise.all([
        Formula.exists({ "items.rawMaterial": rawMaterial._id }),
        RawMaterialConsumption.exists({ "items.rawMaterial": rawMaterial._id }),
      ]);

    if (formulaUsage || consumptionUsage) {
      throw new Error(
        "This raw material is used by a formula or production consumption and must be retained for traceability. Archive it instead."
      );
    }

    if (!purgeTestData) {
      const [inventory, lotCount, offerCount, transactionCount] = await Promise.all([
        Inventory.exists({ rawMaterial: rawMaterial._id }),
        RawMaterialLot.countDocuments({ rawMaterial: rawMaterial._id }),
        SupplierMaterial.countDocuments({ rawMaterial: rawMaterial._id }),
        InventoryTransaction.countDocuments({ rawMaterial: rawMaterial._id }),
      ]);

      if (rawMaterial.quantity > 0 || rawMaterial.reservedQuantity > 0 || inventory || lotCount || offerCount || transactionCount) {
        throw new Error(
          "This raw material has stock or linked setup records. Use the explicit test-data purge option only for unused setup records."
        );
      }
    } else {
      await Promise.all([
        RawMaterialLot.deleteMany({ rawMaterial: rawMaterial._id }),
        SupplierMaterial.deleteMany({ rawMaterial: rawMaterial._id }),
        InventoryTransaction.deleteMany({ rawMaterial: rawMaterial._id }),
        Inventory.deleteMany({ rawMaterial: rawMaterial._id }),
      ]);
    }

    if (rawMaterial.reservedQuantity > 0 && !purgeTestData) {
      throw new Error(
        "Cannot delete a raw material with reserved stock."
      );
    }

    return await RawMaterial.findByIdAndDelete(
      id
    );
  };
