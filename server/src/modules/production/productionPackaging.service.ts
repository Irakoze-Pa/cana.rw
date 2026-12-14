import mongoose from "mongoose";
import Product from "../product/product.model";
import RawMaterial from "../raw-materials/rawMaterial.model";

export const PRODUCTION_PACKAGING_NAMES = [
  "Imifuka",
  "Utudobo",
  "Indobo",
  "Stickers",
] as const;

const STICKER_CATEGORY = "Packaging · Labels & branding";
const normalize = (value: unknown) => String(value || "").trim().toLowerCase();

export function packagingNamesForProduct(productName: string) {
  const name = normalize(productName);
  // Wall Plaster is packed in bags and does not use product stickers.
  if (name.includes("plaster")) return ["Imifuka"];
  if (name.includes("wood glue")) return ["Utudobo", "Stickers"];
  return ["Indobo", "Stickers"];
}

export function isProductionPackagingName(name: string) {
  return PRODUCTION_PACKAGING_NAMES.some((item) => normalize(item) === normalize(name));
}

export function isProductionPackagingMaterial(material: { name?: string; category?: string }) {
  return isProductionPackagingName(String(material.name || "")) ||
    (/^Packaging\b/i.test(String(material.category || "")) && /sticker|label/i.test(String(material.name || "")));
}

/**
 * Resolve pack materials for one finished product. Sticker stock is required
 * only for products that use a product-specific label. Historical shared
 * sticker stock is left intact and is never silently assigned to a product.
 */
export async function getPackagingMaterialsForProduct(productName: string, productId?: string) {
  const allPackaging = await RawMaterial.find({
    $or: [
      { name: { $in: [...PRODUCTION_PACKAGING_NAMES] } },
      { category: STICKER_CATEGORY },
    ],
  })
    .select("name code unit status category appliesToProduct costPerUnit")
    .lean();
  const requiredNames = packagingNamesForProduct(productName);
  const required: any[] = [];
  const missing: string[] = [];

  for (const name of requiredNames.filter((item) => item !== "Stickers")) {
    const material = allPackaging.find((item: any) =>
      normalize(item.name) === normalize(name) && !item.appliesToProduct && item.status === "Active",
    );
    if (material) required.push(material);
    else missing.push(name);
  }

  if (requiredNames.includes("Stickers")) {
    const productStickers = productId
      ? allPackaging.filter((item: any) =>
          String(item.appliesToProduct?._id || item.appliesToProduct || "") === String(productId) &&
          item.status === "Active" &&
          /sticker|label/i.test(String(item.name || "")),
        )
      : [];
    if (productStickers.length > 1) {
      throw new Error(`More than one active sticker material is linked to ${productName}. Keep one active sticker SKU for this product.`);
    }

    const sticker = productStickers[0];
    if (sticker) required.push(sticker);
    else missing.push(`Sticker · ${productName}`);
  }

  if (missing.length) {
    throw new Error(`Activate the required packaging material(s): ${missing.join(", ")}.`);
  }
  return { allPackaging, required };
}

export async function synchronizeFormulaPackaging(input: {
  productId: string;
  batchSize: number;
  outputs?: Array<{ product: string | mongoose.Types.ObjectId; packs?: number }>;
  items: any[];
}) {
  const outputs = Array.isArray(input.outputs) && input.outputs.length
    ? input.outputs.map((output) => ({ productId: String(output.product), packs: Number(output.packs || 0) }))
    : (() => {
        // The no-output-list form is a normal single-product formula.
        return [{ productId: input.productId, packs: 0 }];
      })();
  const productIds = [...new Set(outputs.map((output) => output.productId))];
  if (productIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
    throw new Error("One or more formula output products are invalid.");
  }
  const products = await Product.find({ _id: { $in: productIds } })
    .select("name packSizeKg status")
    .lean();
  if (products.length !== productIds.length) throw new Error("One or more formula output products were not found.");

  const packagingByMaterial = new Map<string, { material: any; quantity: number; appliesToProduct?: string }>();
  let allPackaging: any[] = [];
  for (const output of outputs) {
    const product: any = products.find((item: any) => String(item._id) === output.productId);
    if (!product || product.status !== "Active") throw new Error("Select active finished products for formula outputs.");
    const packs = output.packs > 0
      ? output.packs
      : Number(input.batchSize || 0) / Number(product.packSizeKg || 0);
    const wholePacks = Math.round(packs);
    if (!Number.isFinite(packs) || packs <= 0 || Math.abs(packs - wholePacks) > 0.001) {
      throw new Error(`${product.name} output must make a whole number of packs before packaging can be calculated.`);
    }

    const resolved = await getPackagingMaterialsForProduct(product.name, output.productId);
    allPackaging = [...allPackaging, ...resolved.allPackaging];
    for (const material of resolved.required) {
      const id = String(material._id);
      const productSticker = Boolean(material.appliesToProduct) &&
        String(material.appliesToProduct?._id || material.appliesToProduct) === output.productId;
      const existing = packagingByMaterial.get(id);
      if (existing) {
        existing.quantity += wholePacks;
      } else {
        packagingByMaterial.set(id, {
          material,
          quantity: wholePacks,
          ...(productSticker ? { appliesToProduct: output.productId } : {}),
        });
      }
    }
  }

  const packagingIds = new Set(allPackaging.map((item: any) => String(item._id)));
  const productionItems = (input.items || []).filter(
    (item: any) => !packagingIds.has(String(item.rawMaterial?._id || item.rawMaterial)),
  );
  const packagingItems = [...packagingByMaterial.values()].map(({ material, quantity, appliesToProduct }) => ({
    rawMaterial: String(material._id),
    ...(appliesToProduct ? { appliesToProduct } : {}),
    quantity,
    unit: material.unit || "pcs",
    wastePercentage: 0,
    notes: `Automatic packaging · 1 ${material.name} per finished pack`,
  }));

  return {
    items: [...productionItems, ...packagingItems],
    packCount: packagingItems.reduce((sum, item) => sum + item.quantity, 0),
    packagingNames: packagingItems.map((item) => {
      const material = packagingByMaterial.get(item.rawMaterial)?.material;
      return material?.name || "Packaging";
    }),
  };
}
