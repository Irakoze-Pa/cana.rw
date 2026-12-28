export const RW_STANDARD_VAT_RATE = 18;

export type VatTreatment = "standard" | "zero_rated" | "exempt" | "out_of_scope";

export function normalizeVatTreatment(value: unknown): VatTreatment {
  return value === "zero_rated" || value === "exempt" || value === "out_of_scope"
    ? value
    : "standard";
}

export function vatRateFor(treatment: VatTreatment, requestedRate?: unknown) {
  if (treatment !== "standard") return 0;
  const rate = Number(requestedRate);
  return Number.isFinite(rate) && rate > 0 && rate <= 100
    ? rate
    : RW_STANDARD_VAT_RATE;
}

export function calculateVatOnNet(netAmount: number, treatment: VatTreatment, rate: number) {
  if (treatment !== "standard" || !Number.isFinite(netAmount) || netAmount <= 0) return 0;
  return Number((netAmount * rate / 100).toFixed(2));
}

export function extractVatFromGross(grossAmount: number, treatment: VatTreatment, rate: number) {
  if (treatment !== "standard" || !Number.isFinite(grossAmount) || grossAmount <= 0) return 0;
  return Number((grossAmount * rate / (100 + rate)).toFixed(2));
}

export function roundMoney(value: number) {
  return Number(value.toFixed(2));
}
