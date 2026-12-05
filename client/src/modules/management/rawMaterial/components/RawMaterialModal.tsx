import {
  AlertCircle,
  Loader2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { authenticatedFetch } from "@/services/api";

import type { ProductSummary, RawMaterial } from "../types/rawMaterial.types";

import {
  createRawMaterial,
  updateRawMaterial,
} from "../services/rawMaterialService";

interface RawMaterialModalProps {
  isOpen: boolean;
  material?: RawMaterial | null;
  onClose: () => void;
  onSuccess?: () => void;
}

interface FormData {
  name: string;
  category: string;
  unit: string;
  purchaseUnit: string;
  purchaseToStockFactor: string;
  packSizes: string;
  quantity: string;
  minimumStock: string;
  costPerUnit: string;
  appliesToProduct: string;
  status: "Active" | "Inactive";
}

const API_BASE_URL = import.meta.env.VITE_API_URL || "/api/v1";

const initialForm: FormData = {
  name: "",
  category: "",
  unit: "kg",
  purchaseUnit: "kg",
  purchaseToStockFactor: "1",
  packSizes: "",
  quantity: "0",
  minimumStock: "0",
  costPerUnit: "0",
  appliesToProduct: "",
  status: "Active",
};

function RawMaterialModal({
  isOpen,
  material,
  onClose,
  onSuccess,
}: RawMaterialModalProps) {
  const [loading, setLoading] = useState(false);

  const [error, setError] = useState("");

  const [formData, setFormData] =
    useState<FormData>(initialForm);
  const [products, setProducts] = useState<ProductSummary[]>([]);

  const isEditMode = Boolean(material);
  const hasRecordedStock =
    Number(material?.quantity ?? 0) > 0 ||
    Number(material?.reservedQuantity ?? 0) > 0;

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const loadProducts = async () => {
      try {
        const response = await authenticatedFetch(`${API_BASE_URL}/products`);
        if (!response.ok) throw new Error("Could not load finished products.");
        const result = await response.json();
        const data = Array.isArray(result?.data) ? result.data : Array.isArray(result) ? result : [];
        if (!cancelled) setProducts(data.filter((product: ProductSummary) => product.status !== "Inactive"));
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Could not load finished products.");
      }
    };
    void loadProducts();
    return () => { cancelled = true; };
  }, [isOpen]);

  // =====================================================
  // LOAD MATERIAL WHEN EDITING
  // =====================================================

  useEffect(() => {
    if (!isOpen) return;

    if (material) {
      setFormData({
        name: material.name ?? "",

        category:
          material.category ?? "",

        unit:
          material.unit ?? "",

        purchaseUnit: material.purchaseUnit || material.unit || "",

        purchaseToStockFactor: String(material.purchaseToStockFactor ?? 1),

        packSizes: (material.packSizes || []).join(", "),

        quantity:
          material.quantity !== undefined
            ? String(material.quantity)
            : "",

        minimumStock:
          material.minimumStock !== undefined
            ? String(material.minimumStock)
            : "",

        costPerUnit:
          material.costPerUnit !== undefined
            ? String(material.costPerUnit)
            : "0",

        appliesToProduct: typeof material.appliesToProduct === "string"
          ? material.appliesToProduct
          : material.appliesToProduct?._id || "",

        status:
          material.status ?? "Active",
      });
    } else {
      setFormData({
        ...initialForm,
      });
    }

    setError("");
  }, [isOpen, material]);

  // =====================================================
  // HANDLE CHANGE
  // =====================================================

  const handleChange = (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLSelectElement
    >
  ) => {
    const { name, value } = e.target;

    setFormData((prev) => {
      // Keep packaging operationally separate from paint-making inputs.
      // These defaults only help a new record; staff can always choose another category.
      if (name === "name" && !prev.category) {
        const normalized = value.toLowerCase();
        const category = /sticker|label/.test(normalized)
          ? "Packaging · Labels & branding"
          : /indobo|bucket|container|can|lid|pack/.test(normalized)
            ? "Packaging · Containers & packs"
            : prev.category;
        const unit = /sticker|label/.test(normalized) ? "pcs" : prev.unit;
        return { ...prev, name: value, category, unit, ...(unit === "pcs" ? { purchaseUnit: "pcs", purchaseToStockFactor: "1" } : {}) };
      }
      if (name === "unit") {
        const followsStockUnit = !prev.purchaseUnit || prev.purchaseUnit === prev.unit;
        return {
          ...prev,
          unit: value,
          ...(followsStockUnit ? { purchaseUnit: value, purchaseToStockFactor: "1" } : {}),
        };
      }
      if (name === "purchaseUnit") {
        return {
          ...prev,
          purchaseUnit: value,
          purchaseToStockFactor: value === prev.unit ? "1" : (prev.purchaseToStockFactor === "1" ? "" : prev.purchaseToStockFactor),
        };
      }
      if (name === "name" && /sticker|label/i.test(value)) {
        const category = /^Packaging\s*[·-]\s*Labels\s*&\s*branding$/i.test(prev.category)
          ? prev.category
          : "Packaging · Labels & branding";
        return { ...prev, name: value, category, unit: "pcs", purchaseUnit: "pcs", purchaseToStockFactor: "1" };
      }
      if (name === "category" && value === "Packaging · Labels & branding") {
        return { ...prev, category: value, name: prev.name || "Sticker", unit: "pcs", purchaseUnit: "pcs", purchaseToStockFactor: "1" };
      }
      if (name === "appliesToProduct") {
        const product = products.find((item) => item._id === value);
        const currentName = prev.name.trim();
        const nextName = product && /^stickers?(?:\s*[·-]\s*.*)?$/i.test(currentName)
          ? `Sticker · ${product.name}`
          : prev.name;
        return { ...prev, appliesToProduct: value, name: nextName };
      }
      return { ...prev, [name]: value };
    });
  };

  // =====================================================
  // VALIDATION
  // =====================================================

  const validateForm = () => {
    if (!formData.name.trim()) {
      return "Material name is required.";
    }

    if (!formData.category) {
      return "Please select a category.";
    }

    if (
      !isEditMode &&
      /^Packaging\s*[·-]\s*Labels\s*&\s*branding$/i.test(formData.category) &&
      /sticker|label/i.test(formData.name) &&
      !formData.appliesToProduct
    ) {
      return "Choose the product for this sticker so its stock and cost stay separate.";
    }

    if (!formData.unit) {
      return "Please select a unit.";
    }

    if (!formData.purchaseUnit) return "Please select the unit used to purchase this material.";
    const purchaseToStockFactor = Number(formData.purchaseToStockFactor);
    if (formData.purchaseUnit.toLowerCase() !== formData.unit.toLowerCase() && (!Number.isFinite(purchaseToStockFactor) || purchaseToStockFactor <= 0)) {
      return `Enter how many ${formData.unit} are in one ${formData.purchaseUnit}.`;
    }

    const quantity = Number(
      formData.quantity || 0
    );

    const minimumStock = Number(
      formData.minimumStock || 0
    );

    const costPerUnit = Number(
      formData.costPerUnit || 0
    );
    const packSizes = formData.packSizes.trim() ? formData.packSizes.split(",").map((value) => Number(value.trim())) : [];

    if (
      !Number.isFinite(quantity) ||
      quantity < 0
    ) {
      return "Quantity must be a valid number greater than or equal to 0.";
    }

    if (
      !Number.isFinite(minimumStock) ||
      minimumStock < 0
    ) {
      return "Minimum stock must be a valid number greater than or equal to 0.";
    }

    if (!isEditMode && quantity > 0 && (!Number.isFinite(costPerUnit) || costPerUnit < 0)) {
      return "Opening stock unit cost must be a valid number greater than or equal to 0.";
    }

    if (packSizes.some((size) => !Number.isFinite(size) || size <= 0)) return "Use comma-separated package sizes greater than zero.";

    return null;
  };

  // =====================================================
  // SUBMIT
  // =====================================================

  const handleSubmit = async (
    e: React.FormEvent
  ) => {
    e.preventDefault();

    const validationError = validateForm();

    if (validationError) {
      setError(validationError);
      return;
    }

    try {
      setLoading(true);
      setError("");

      // Codes are generated once and kept stable for lots, supplier offers,
      // formulas and inventory traceability.
      const code = material?.code;

      const quantity = Number(
        formData.quantity || 0
      );

      const minimumStock = Number(
        formData.minimumStock || 0
      );

      const costPerUnit = Number(
        formData.costPerUnit || 0
      );

      const payload = {
        name: formData.name.trim(),

        ...(code ? { code } : {}),

        category:
          formData.category.trim(),

        unit: formData.unit,

        purchaseUnit: formData.purchaseUnit,

        purchaseToStockFactor: formData.purchaseUnit.toLowerCase() === formData.unit.toLowerCase() ? 1 : Number(formData.purchaseToStockFactor),

        packSizes: formData.packSizes.trim() ? formData.packSizes.split(",").map((value) => Number(value.trim())) : [],

        ...(!isEditMode ? { quantity } : {}),

        minimumStock,

        // Only opening stock needs an initial valuation. After creation the
        // inventory weighted-average cost is updated by actual receipts.
        ...(!isEditMode ? { costPerUnit: quantity > 0 ? costPerUnit : 0 } : {}),

        appliesToProduct: formData.appliesToProduct || null,

        status:
          formData.status,
      };

      if (
        isEditMode &&
        material?._id
      ) {
        await updateRawMaterial(
          material._id,
          payload
        );
      } else {
        await createRawMaterial(
          payload
        );
      }

      onSuccess?.();

      onClose();
    } catch (error) {
      console.error(
        "Failed to save raw material:",
        error
      );

      setError(
        error instanceof Error
          ? error.message
          : "Something went wrong while saving the raw material."
      );
    } finally {
      setLoading(false);
    }
  };

  // =====================================================
  // MODAL
  // =====================================================

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="
        fixed
        inset-0
        z-50
        flex
        items-center
        justify-center
        bg-black/50
        p-4
        backdrop-blur-[2px]
      "
    >
      <div
        className="
          w-full
          max-w-3xl
          overflow-hidden
          rounded-2xl
          bg-white
          shadow-2xl
        "
      >
        {/* ================================================= */}
        {/* HEADER */}
        {/* ================================================= */}

        <div
          className="
            flex
            items-center
            justify-between
            border-b
            border-gray-100
            px-6
            py-5
          "
        >
          <div>
            <h2
              className="
                text-xl
                font-bold
                tracking-tight
                text-gray-900
              "
            >
              {isEditMode
                ? "Edit Raw Material"
                : "Add Raw Material"}
            </h2>

            <p
              className="
                mt-1
                text-sm
                text-gray-500
              "
            >
              {isEditMode
                ? "Update master data and planning levels. Stock and lots remain controlled by Inventory."
                : "Create the material master. Supplier pricing is recorded separately when materials are sourced or received."}
            </p>
            {isEditMode && material?.code && (
              <p className="mt-2 inline-flex rounded-md bg-gray-100 px-2 py-1 text-xs font-semibold text-gray-600">
                Material code: {material.code}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="
              rounded-xl
              p-2
              text-gray-400
              transition
              hover:bg-gray-100
              hover:text-gray-900
              disabled:cursor-not-allowed
              disabled:opacity-50
            "
            aria-label="Close modal"
          >
            <X size={20} />
          </button>
        </div>

        {/* ================================================= */}
        {/* ERROR */}
        {/* ================================================= */}

        {error && (
          <div
            className="
              mx-6
              mt-5
              flex
              items-start
              gap-3
              rounded-xl
              border
              border-red-200
              bg-red-50
              px-4
              py-3
              text-sm
              font-medium
              text-red-600
            "
          >
            <AlertCircle
              size={18}
              className="mt-0.5 shrink-0"
            />

            <span>{error}</span>
          </div>
        )}

        {/* ================================================= */}
        {/* FORM */}
        {/* ================================================= */}

        <form onSubmit={handleSubmit}>
          <div
            className="
              max-h-[65vh]
              overflow-y-auto
              px-6
              py-6
            "
          >
            <div
              className="
                grid
                grid-cols-1
                gap-5
                md:grid-cols-2
              "
            >
              {/* ================================================= */}
              {/* NAME */}
              {/* ================================================= */}

              <div className="md:col-span-2">
                <label
                  htmlFor="name"
                  className="
                    mb-2
                    block
                    text-sm
                    font-semibold
                    text-gray-700
                  "
                >
                  Material Name
                </label>

                <input
                  id="name"
                  name="name"
                  type="text"
                  value={formData.name}
                  onChange={handleChange}
                  placeholder="e.g. Titanium Dioxide"
                  required
                  disabled={loading}
                  className="
                    w-full
                    rounded-xl
                    border
                    border-gray-200
                    px-4
                    py-3
                    text-sm
                    text-gray-900
                    outline-none
                    transition
                    placeholder:text-gray-400
                    focus:border-red-500
                    focus:ring-2
                    focus:ring-red-100
                    disabled:bg-gray-50
                  "
                />
              </div>

              {/* ================================================= */}
              {/* CATEGORY */}
              {/* ================================================= */}

              <div>
                <label
                  htmlFor="category"
                  className="
                    mb-2
                    block
                    text-sm
                    font-semibold
                    text-gray-700
                  "
                >
                  Category
                </label>

                <select
                  id="category"
                  name="category"
                  value={formData.category}
                  onChange={handleChange}
                  required
                  disabled={loading}
                  className="
                    w-full
                    rounded-xl
                    border
                    border-gray-200
                    bg-white
                    px-4
                    py-3
                    text-sm
                    text-gray-900
                    outline-none
                    transition
                    focus:border-red-500
                    focus:ring-2
                    focus:ring-red-100
                    disabled:bg-gray-50
                  "
                >
                  <option value="">
                    Select category
                  </option>

                  <optgroup label="Production ingredients">
                    <option value="Pigment">Pigment</option>
                    <option value="Resin">Resin</option>
                    <option value="Filler">Filler</option>
                    <option value="Additive">Additive</option>
                    <option value="Solvent">Solvent</option>
                    <option value="Water">Water</option>
                  </optgroup>
                  <optgroup label="Packaging & dispatch">
                    <option value="Packaging · Containers & packs">Packaging · Containers & packs</option>
                    <option value="Packaging · Labels & branding">Packaging · Labels & branding</option>
                    <option value="Packaging · Closures & accessories">Packaging · Closures & accessories</option>
                  </optgroup>
                  <optgroup label="Operations">
                    <option value="Consumable">Consumable</option>
                    <option value="Other">Other</option>
                  </optgroup>
                </select>
              </div>

              {/^Packaging\s*[·-]\s*Labels\s*&\s*branding$/i.test(formData.category) && (
                <div className="md:col-span-2">
                  <label htmlFor="appliesToProduct" className="mb-2 block text-sm font-semibold text-gray-700">
                    Sticker for product
                  </label>
                  <select
                    id="appliesToProduct"
                    name="appliesToProduct"
                    value={formData.appliesToProduct}
                    onChange={handleChange}
                    disabled={loading}
                    className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 outline-none transition focus:border-red-500 focus:ring-2 focus:ring-red-100 disabled:bg-gray-50"
                  >
                    <option value="">{isEditMode ? "Shared / legacy sticker" : "Select finished product"}</option>
                    {products.map((product) => (
                      <option key={product._id} value={product._id}>{product.name}{product.code ? ` · ${product.code}` : ""}</option>
                    ))}
                  </select>
                  <p className="mt-1.5 text-xs text-gray-500">
                    Product-linked stickers get their own supplier offers, stock balance, and production cost. Keep existing shared stock unchanged until it is physically counted and adjusted.
                  </p>
                </div>
              )}

              {/* ================================================= */}
              {/* UNIT */}
              {/* ================================================= */}

              <div>
                <label
                  htmlFor="unit"
                  className="
                    mb-2
                    block
                    text-sm
                    font-semibold
                    text-gray-700
                  "
                >
                  Base Unit
                </label>

                <select
                  id="unit"
                  name="unit"
                  value={formData.unit}
                  onChange={handleChange}
                  required
                  disabled={loading || hasRecordedStock}
                  className="
                    w-full
                    rounded-xl
                    border
                    border-gray-200
                    bg-white
                    px-4
                    py-3
                    text-sm
                    text-gray-900
                    outline-none
                    transition
                    focus:border-red-500
                    focus:ring-2
                    focus:ring-red-100
                    disabled:bg-gray-50
                  "
                >
                  <option value="">
                    Select unit
                  </option>

                  <option value="kg">
                    Kilogram (kg)
                  </option>

                  <option value="L">
                    Liter (L)
                  </option>

                  <option value="pcs">
                    Pieces
                  </option>

                  <option value="drum">
                    Drum
                  </option>

                  <option value="bag">
                    Bag
                  </option>
                </select>
              </div>

              <div>
                <label htmlFor="purchaseUnit" className="mb-2 block text-sm font-semibold text-gray-700">
                  Purchase Unit
                </label>
                <select
                  id="purchaseUnit"
                  name="purchaseUnit"
                  value={formData.purchaseUnit}
                  onChange={handleChange}
                  required
                  disabled={loading}
                  className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 outline-none transition focus:border-red-500 focus:ring-2 focus:ring-red-100 disabled:bg-gray-50"
                >
                  <option value="kg">Kilogram (kg)</option>
                  <option value="L">Litre (L)</option>
                  <option value="pcs">Pieces</option>
                  <option value="drum">Drum</option>
                  <option value="bag">Bag</option>
                </select>
                {formData.purchaseUnit.toLowerCase() !== formData.unit.toLowerCase() && (
                  <div className="mt-3">
                    <label htmlFor="purchaseToStockFactor" className="mb-2 block text-sm font-semibold text-gray-700">
                      Stock units per {formData.purchaseUnit}
                    </label>
                    <input
                      id="purchaseToStockFactor"
                      name="purchaseToStockFactor"
                      type="number"
                      min="0.000001"
                      step="0.000001"
                      value={formData.purchaseToStockFactor}
                      onChange={handleChange}
                      required
                      disabled={loading}
                      placeholder={`Example: ${formData.purchaseUnit === "L" && formData.unit === "kg" ? "supplier density in kg/L" : `how many ${formData.unit} per ${formData.purchaseUnit}`}`}
                      className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-red-500 focus:ring-2 focus:ring-red-100 disabled:bg-gray-50"
                    />
                    <p className="mt-1.5 text-xs text-gray-500">
                      Stock and production use {formData.unit}. Purchases and supplier prices use {formData.purchaseUnit}. Enter the verified conversion so receipts post correctly.
                    </p>
                  </div>
                )}
              </div>

              {/* ================================================= */}
              {/* CURRENT QUANTITY */}
              {/* ================================================= */}

              <div>
                <label
                  htmlFor="quantity"
                  className="
                    mb-2
                    block
                    text-sm
                    font-semibold
                    text-gray-700
                  "
                >
                  Opening Quantity
                </label>

                <input
                  id="quantity"
                  name="quantity"
                  type="number"
                  min="0"
                  step="0.01"
                  value={formData.quantity}
                  onChange={handleChange}
                  placeholder="0"
                  required
                  disabled={loading || isEditMode}
                  className="
                    w-full
                    rounded-xl
                    border
                    border-gray-200
                    px-4
                    py-3
                    text-sm
                    text-gray-900
                    outline-none
                    transition
                    placeholder:text-gray-400
                    focus:border-red-500
                    focus:ring-2
                    focus:ring-red-100
                    disabled:bg-gray-50
                  "
                />

              </div>

              <div>
                <label htmlFor="packSizes" className="mb-2 block text-sm font-semibold text-gray-700">Package size(s) ({formData.unit || "unit"})</label>
                <input id="packSizes" name="packSizes" value={formData.packSizes} onChange={handleChange} placeholder="Example: 25 or 195, 220, 240" disabled={loading} className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-red-500 focus:ring-2 focus:ring-red-100 disabled:bg-gray-50" />
                <p className="mt-1.5 text-xs text-gray-500">Separate alternative supplier packs with commas. Stock is always controlled in the base unit.</p>
              </div>

              {/* ================================================= */}
              {/* MINIMUM STOCK */}
              {/* ================================================= */}

              <div>
                <label
                  htmlFor="minimumStock"
                  className="
                    mb-2
                    block
                    text-sm
                    font-semibold
                    text-gray-700
                  "
                >
                  Minimum Stock
                </label>

                <input
                  id="minimumStock"
                  name="minimumStock"
                  type="number"
                  min="0"
                  step="0.01"
                  value={formData.minimumStock}
                  onChange={handleChange}
                  placeholder="0"
                  required
                  disabled={loading}
                  className="
                    w-full
                    rounded-xl
                    border
                    border-gray-200
                    px-4
                    py-3
                    text-sm
                    text-gray-900
                    outline-none
                    transition
                    placeholder:text-gray-400
                    focus:border-red-500
                    focus:ring-2
                    focus:ring-red-100
                    disabled:bg-gray-50
                  "
                />

              </div>

              {/* ================================================= */}
              {/* REFERENCE PRICE */}
              {/* ================================================= */}

              {!isEditMode && Number(formData.quantity || 0) > 0 && <div>
                <label
                  htmlFor="costPerUnit"
                  className="mb-2 block text-sm font-semibold text-gray-700"
                >
                  Opening stock cost (RWF / {formData.unit || "unit"})
                </label>

                <input
                  id="costPerUnit"
                  name="costPerUnit"
                  type="number"
                  min="0"
                  step="0.01"
                  value={formData.costPerUnit}
                  onChange={handleChange}
                  placeholder="0"
                  required
                  disabled={loading}
                  className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-red-500 focus:ring-2 focus:ring-red-100 disabled:bg-gray-50"
                />

                <p className="mt-1.5 text-xs text-gray-500">
                  Used only to value the opening quantity. Future cost is calculated from received lots.
                </p>
              </div>
              }

              {/* ================================================= */}
              {/* STATUS */}
              {/* ================================================= */}

              <div>
                <label
                  htmlFor="status"
                  className="
                    mb-2
                    block
                    text-sm
                    font-semibold
                    text-gray-700
                  "
                >
                  Status
                </label>

                <select
                  id="status"
                  name="status"
                  value={formData.status}
                  onChange={handleChange}
                  disabled={loading}
                  className="
                    w-full
                    rounded-xl
                    border
                    border-gray-200
                    bg-white
                    px-4
                    py-3
                    text-sm
                    text-gray-900
                    outline-none
                    transition
                    focus:border-red-500
                    focus:ring-2
                    focus:ring-red-100
                    disabled:bg-gray-50
                  "
                >
                  <option value="Active">
                    Active
                  </option>

                  <option value="Inactive">
                    Inactive
                  </option>
                </select>
              </div>

              {/* ================================================= */}
              {/* STOCK INFORMATION */}
              {/* ================================================= */}

              {isEditMode && material && (
                <div
                  className="
                    md:col-span-2
                    rounded-2xl
                    border
                    border-gray-100
                    bg-gray-50
                    p-4
                  "
                >
                  <div className="mb-4">
                    <h3 className="text-sm font-semibold text-gray-900">
                      Stock Information
                    </h3>

                    <Link to="/management/inventory" className="mt-2 inline-flex text-xs font-semibold text-red-600 hover:text-red-700">
                      Open Raw-material Store →
                    </Link>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {/* AVAILABLE */}

                    <div className="rounded-xl border border-gray-100 bg-white p-4">
                      <p className="text-xs font-medium text-gray-500">
                        Available
                      </p>

                      <p className="mt-1 text-lg font-bold text-gray-900">
                        {material.availableQuantity ??
                          Math.max(
                            0,
                            (material.quantity ?? 0) -
                              (material.reservedQuantity ??
                                0)
                          )}{" "}
                        <span className="text-xs font-medium text-gray-400">
                          {material.unit}
                        </span>
                      </p>
                    </div>

                    <div className="rounded-xl border border-gray-100 bg-white p-4">
                      <p className="text-xs font-medium text-gray-500">
                        Minimum level
                      </p>

                      <p className="mt-1 text-lg font-bold text-gray-900">
                        {material.minimumStock ?? 0}{" "}
                        <span className="text-xs font-medium text-gray-400">
                          {material.unit}
                        </span>
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* ================================================= */}
          {/* FOOTER */}
          {/* ================================================= */}

          <div
            className="
              flex
              justify-end
              gap-3
              border-t
              border-gray-100
              bg-gray-50/50
              px-6
              py-5
            "
          >
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="
                rounded-xl
                border
                border-gray-200
                bg-white
                px-5
                py-3
                text-sm
                font-semibold
                text-gray-700
                transition
                hover:bg-gray-50
                disabled:cursor-not-allowed
                disabled:opacity-50
              "
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={loading}
              className="
                flex
                items-center
                gap-2
                rounded-xl
                bg-red-600
                px-5
                py-3
                text-sm
                font-semibold
                text-white
                shadow-sm
                transition
                hover:bg-red-700
                disabled:cursor-not-allowed
                disabled:opacity-60
              "
            >
              {loading && (
                <Loader2
                  size={17}
                  className="animate-spin"
                />
              )}

              {loading
                ? "Saving..."
                : isEditMode
                  ? "Update Material"
                  : "Add Material"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default RawMaterialModal;
