// =========================================================
// SUPPLIER SUMMARY
// =========================================================

export interface SupplierSummary {
  _id: string;
  name: string;
  code?: string;
}

export interface ProductSummary {
  _id: string;
  name: string;
  code?: string;
  status?: "Active" | "Inactive";
}

// =========================================================
// RAW MATERIAL
// =========================================================

export interface RawMaterial {
  _id: string;

  name: string;
  code: string;
  category: string;

  unit: string;

  /** Unit used to purchase the material; stock and production keep using unit. */
  purchaseUnit?: string;

  /** Stock units created by one purchase unit (for example kg per litre). */
  purchaseToStockFactor?: number;

  /** Supplier package capacities in the same base unit, used to derive pack counts. */
  packSizes?: number[];

  /**
   * Current physical stock.
   */
  quantity: number;

  /**
   * Quantity reserved for production/orders.
   */
  reservedQuantity: number;

  /**
   * Quantity available for use.
   *
   * availableQuantity =
   * quantity - reservedQuantity
   */
  availableQuantity: number;

  /**
   * Minimum stock level.
   */
  minimumStock: number;

  /**
   * Current/replacement purchase price. Retained for compatibility with
   * existing forms; new code should prefer currentPurchasePrice.
   */
  costPerUnit: number;

  currentPurchasePrice?: number;

  currentPriceSource?:
    | "supplier_offer"
    | "inventory_average"
    | "material_setup"
    | "unpriced";

  currentSupplier?: SupplierSummary;

  currentPriceUpdatedAt?: string;

  /** Product-specific sticker/label stock item. */
  appliesToProduct?: string | ProductSummary | null;

  /** Weighted-average stock cost used for inventory valuation. */
  inventoryAverageCostPerUnit?: number;

  valuationCostPerUnit?: number;

  valuationCostSource?: string;

  /**
   * Populated supplier.
   */
  supplier?: SupplierSummary;

  status: "Active" | "Inactive";

  /**
   * Virtual fields from backend.
   */
  isLowStock?: boolean;

  isOutOfStock?: boolean;

  createdAt?: string;

  updatedAt?: string;
}

// =========================================================
// CREATE RAW MATERIAL
// =========================================================

export interface CreateRawMaterialData {
  name: string;

  code?: string;

  category: string;

  unit: string;
  purchaseUnit?: string;
  purchaseToStockFactor?: number;
  packSizes?: number[];

  /**
   * Initial stock.
   */
  quantity?: number;

  /**
   * Initial reserved quantity.
   *
   * Usually this should remain 0 when creating
   * a new raw material.
   */
  reservedQuantity?: number;

  /**
   * Normally calculated by backend.
   *
   * Frontend does not need to send this.
   */
  availableQuantity?: number;

  minimumStock?: number;

  /** Set from supplier offers or a goods-received note, not material setup. */
  costPerUnit?: number;

  appliesToProduct?: string | null;

  status?: "Active" | "Inactive";
}

// =========================================================
// UPDATE RAW MATERIAL
// =========================================================

export interface UpdateRawMaterialData {
  name?: string;

  code?: string;

  category?: string;

  unit?: string;
  purchaseUnit?: string;
  purchaseToStockFactor?: number;
  packSizes?: number[];

  /**
   * Current physical stock.
   *
   * Later Inventory will control this value.
   */
  quantity?: number;

  /**
   * Reserved stock.
   */
  reservedQuantity?: number;

  /**
   * Normally calculated by backend.
   */
  availableQuantity?: number;

  minimumStock?: number;

  /** Set from supplier offers or a goods-received note, not material setup. */
  costPerUnit?: number;

  appliesToProduct?: string | null;

  status?: "Active" | "Inactive";
}
