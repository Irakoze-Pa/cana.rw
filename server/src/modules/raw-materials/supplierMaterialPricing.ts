import { normalizeVatTreatment, vatRateFor } from "../../utils/vat";

type SupplierOfferPrice = {
  unitPrice?: number;
  priceUnit?: string;
  packSize?: number;
  vatTreatment?: string;
  vatRate?: number;
  priceIncludesVat?: boolean;
  inputVatRecoverable?: boolean;
};

export function supplierOfferQuotedPricePerStockUnit(
  offer: SupplierOfferPrice,
  stockUnit: string,
  purchaseUnit: string,
  purchaseToStockFactor: number,
) {
  const price = Number(offer.unitPrice || 0);
  const priceUnit = String(offer.priceUnit || stockUnit).trim().toLowerCase();
  const stock = stockUnit.trim().toLowerCase();
  const purchase = purchaseUnit.trim().toLowerCase();
  const factor = Number(purchaseToStockFactor || 0);
  if (!Number.isFinite(price) || price < 0) return 0;
  if (priceUnit === "pack") {
    const packSize = Number(offer.packSize || 0);
    return packSize > 0 ? price / packSize : 0;
  }
  if (priceUnit === stock) return price;
  if (priceUnit === purchase && factor > 0) return price / factor;
  return 0;
}

export function supplierOfferQuotedPricePerPurchaseUnit(
  offer: SupplierOfferPrice,
  stockUnit: string,
  purchaseUnit: string,
  purchaseToStockFactor: number,
) {
  return supplierOfferQuotedPricePerStockUnit(
    offer,
    stockUnit,
    purchaseUnit,
    purchaseToStockFactor,
  ) * Number(purchaseToStockFactor || 0);
}

export function supplierOfferPricePerStockUnit(
  offer: SupplierOfferPrice,
  stockUnit: string,
  purchaseUnit: string,
  purchaseToStockFactor: number,
) {
  const quotedPrice = supplierOfferQuotedPricePerStockUnit(
    offer,
    stockUnit,
    purchaseUnit,
    purchaseToStockFactor,
  );
  const treatment = normalizeVatTreatment(offer.vatTreatment);
  const rate = vatRateFor(treatment, offer.vatRate);
  const netPrice = offer.priceIncludesVat && rate > 0
    ? quotedPrice / (1 + rate / 100)
    : quotedPrice;
  const grossPrice = offer.priceIncludesVat
    ? quotedPrice
    : quotedPrice * (1 + rate / 100);
  return offer.inputVatRecoverable ? netPrice : grossPrice;
}
