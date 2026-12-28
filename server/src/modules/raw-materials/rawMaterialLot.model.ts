import mongoose, { Schema, Types } from "mongoose";

export const lotStatuses = ["available", "quarantined", "expired", "consumed"] as const;
export type LotStatus = (typeof lotStatuses)[number];
export interface RawMaterialLotDoc extends mongoose.Document {
  _id: Types.ObjectId;
  grnNumber?: string;
  lotNumber: string;
  rawMaterial: Types.ObjectId;
  supplier: Types.ObjectId;
  purchaseOrder?: Types.ObjectId;
  receivedQuantity: number;
  availableQuantity: number;
  unit: string;
  receivedPurchaseQuantity?: number;
  purchaseUnit?: string;
  receivedPackQuantity?: number;
  receivedPackSize?: number;
  conversionFactorToStockUnit?: number;
  purchaseUnitCost?: number;
  unitCost: number;
  supplierPayableAmount?: number;
  vatTreatment?: "standard" | "zero_rated" | "exempt" | "out_of_scope";
  vatRate?: number;
  supplierPriceIncludesVat?: boolean;
  vatAmount?: number;
  recoverableVatAmount?: number;
  inputVatRecoverable?: boolean;
  vatInvoiceNumber?: string;
  vatInvoiceDate?: Date;
  receivedAt: Date;
  expiresAt?: Date;
  status: LotStatus;
  excludeFromSupplierPayable?: boolean;
  payableExclusionReason?: string;
  notes?: string;
}

const schema = new Schema<RawMaterialLotDoc>(
  {
    grnNumber: { type: String, unique: true, sparse: true, uppercase: true, trim: true, index: true },
    lotNumber: { type: String, required: true, unique: true, uppercase: true, trim: true, index: true },
    rawMaterial: { type: Schema.Types.ObjectId, ref: "RawMaterial", required: true, index: true },
    supplier: { type: Schema.Types.ObjectId, ref: "Supplier", required: true },
    purchaseOrder: { type: Schema.Types.ObjectId, ref: "PurchaseOrder", index: true },
    receivedQuantity: { type: Number, required: true, min: 0.0001 },
    availableQuantity: { type: Number, required: true, min: 0 },
    unit: { type: String, required: true, trim: true },
    receivedPurchaseQuantity: { type: Number, min: 0 },
    purchaseUnit: { type: String, trim: true, default: "" },
    receivedPackQuantity: { type: Number, min: 0 },
    receivedPackSize: { type: Number, min: 0 },
    conversionFactorToStockUnit: { type: Number, min: 0 },
    purchaseUnitCost: { type: Number, min: 0 },
    unitCost: { type: Number, required: true, min: 0 },
    supplierPayableAmount: { type: Number, min: 0 },
    vatTreatment: { type: String, enum: ["standard", "zero_rated", "exempt", "out_of_scope"], default: "standard" },
    vatRate: { type: Number, min: 0, default: 18 },
    supplierPriceIncludesVat: { type: Boolean, default: false },
    vatAmount: { type: Number, min: 0, default: 0 },
    recoverableVatAmount: { type: Number, min: 0, default: 0 },
    inputVatRecoverable: { type: Boolean, default: false },
    vatInvoiceNumber: { type: String, trim: true, default: "" },
    vatInvoiceDate: Date,
    receivedAt: { type: Date, required: true, default: Date.now },
    expiresAt: Date,
    status: { type: String, enum: lotStatuses, default: "available", index: true },
    excludeFromSupplierPayable: { type: Boolean, default: false, index: true },
    payableExclusionReason: { type: String, trim: true, default: "" },
    notes: { type: String, trim: true, default: "" },
  },
  { timestamps: true },
);
schema.index({ rawMaterial: 1, status: 1, expiresAt: 1 });
export default mongoose.models.RawMaterialLot || mongoose.model<RawMaterialLotDoc>("RawMaterialLot", schema);
