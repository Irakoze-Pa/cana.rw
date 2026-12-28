import mongoose, { Schema, Types } from "mongoose";

export const invoiceStatuses = [
  "draft",
  "issued",
  "partially_paid",
  "paid",
  "written_off",
  "void",
] as const;
export type InvoiceStatus = (typeof invoiceStatuses)[number];

const invoiceLineSchema = new Schema(
  {
    productName: { type: String, required: true },
    productCode: { type: String, default: "" },
    quantity: { type: Number, required: true },
    unit: { type: String, required: true },
    unitPrice: { type: Number, required: true },
    total: { type: Number, required: true },
    netTotal: { type: Number, min: 0, default: 0 },
    vatRate: { type: Number, min: 0, default: 18 },
    vatAmount: { type: Number, min: 0, default: 0 },
  },
  { _id: false },
);
const invoiceSchema = new Schema(
  {
    invoiceNumber: { type: String, required: true, unique: true, index: true },
    salesOrder: {
      type: Schema.Types.ObjectId,
      ref: "SalesOrder",
      required: true,
      unique: true,
    },
    customer: {
      type: Schema.Types.ObjectId,
      ref: "User",
      index: true,
    },
    lines: { type: [invoiceLineSchema], required: true },
    subtotal: { type: Number, required: true },
    tax: { type: Number, default: 0 },
    total: { type: Number, required: true },
    amountPaid: { type: Number, default: 0 },
    writtenOffAmount: { type: Number, default: 0, min: 0 },
    writtenOffAt: Date,
    writeOffReason: { type: String, trim: true, default: "" },
    balance: { type: Number, required: true },
    status: { type: String, enum: invoiceStatuses, default: "draft" },
    issueDate: { type: Date, default: Date.now },
    dueDate: Date,
    notes: { type: String, default: "" },
  },
  { timestamps: true },
);
const paymentSchema = new Schema(
  {
    receiptNumber: { type: String, required: true, unique: true, index: true },
    allocationGroup: { type: String, trim: true, default: "", index: true },
    invoice: { type: Schema.Types.ObjectId, ref: "Invoice", index: true },
    openingBalance: {
      type: Schema.Types.ObjectId,
      ref: "CustomerOpeningBalance",
      index: true,
    },
    customer: { type: Schema.Types.ObjectId, ref: "User", required: true },
    amount: { type: Number, required: true, min: 0.01 },
    method: {
      type: String,
      enum: ["cash", "bank_transfer", "bank_cheque", "mobile_money", "card", "other"],
      required: true,
    },
    treasuryAccount: {
      type: Schema.Types.ObjectId,
      ref: "TreasuryAccount",
      index: true,
    },
    reference: { type: String, trim: true, default: "" },
    chequeNumber: { type: String, trim: true, default: "" },
    bankName: { type: String, trim: true, default: "" },
    chequeDate: Date,
    chequeStatus: { type: String, enum: ["received", "due", "deposited", "cleared", "bounced", "cancelled"], default: "cleared", index: true },
    depositedAt: Date,
    clearedAt: Date,
    statusHistory: [{ status: { type: String, required: true }, at: { type: Date, default: Date.now }, note: { type: String, trim: true, default: "" } }],
    notes: { type: String, trim: true, default: "" },
    receivedAt: { type: Date, default: Date.now },
    receivedBy: { type: Schema.Types.ObjectId, ref: "User" },
    status: {
      type: String,
      enum: ["pending", "received", "void"],
      default: "received",
      index: true,
    },
    voidReason: { type: String, trim: true, default: "" },
    voidedAt: Date,
    voidedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
const billingSequenceSchema = new Schema({
  _id: { type: String, required: true },
  value: { type: Number, required: true, default: 0 },
}, { versionKey: false, collection: "billing_sequences" });
const openingBalanceSchema = new Schema(
  {
    openingNumber: { type: String, required: true, unique: true, index: true },
    customer: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    amount: { type: Number, required: true, min: 0.01 },
    amountPaid: { type: Number, default: 0, min: 0 },
    balance: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ["open", "partially_paid", "paid", "void"],
      default: "open",
      index: true,
    },
    openingDate: { type: Date, required: true },
    dueDate: Date,
    description: { type: String, required: true, trim: true },
    notes: { type: String, trim: true, default: "" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

export interface InvoiceLine {
  productName: string;
  productCode?: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  total: number;
}
export interface InvoiceDoc extends mongoose.Document {
  _id: Types.ObjectId;
  invoiceNumber: string;
  salesOrder: Types.ObjectId;
  customer: Types.ObjectId;
  lines: InvoiceLine[];
  subtotal: number;
  tax: number;
  total: number;
  amountPaid: number;
  writtenOffAmount?: number;
  writtenOffAt?: Date;
  writeOffReason?: string;
  balance: number;
  status: InvoiceStatus;
  issueDate: Date;
  dueDate?: Date;
  notes?: string;
}
export const Invoice =
  mongoose.models.Invoice ||
  mongoose.model<InvoiceDoc>("Invoice", invoiceSchema);
export const Payment =
  mongoose.models.Payment || mongoose.model("Payment", paymentSchema);
export const BillingSequence =
  mongoose.models.BillingSequence || mongoose.model("BillingSequence", billingSequenceSchema);
export const CustomerOpeningBalance =
  mongoose.models.CustomerOpeningBalance ||
  mongoose.model("CustomerOpeningBalance", openingBalanceSchema);
