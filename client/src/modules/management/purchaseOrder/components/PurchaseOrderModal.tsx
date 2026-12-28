import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";

import {
  X,
  Plus,
  Trash2,
  PackageOpen,
  CalendarDays,
  Truck,
  FileText,
  Loader2,
} from "lucide-react";
import { authenticatedFetch } from "@/services/api";

// =====================================================
// API
// =====================================================

const API_URL = (import.meta.env.VITE_API_URL || "/api/v1");

// =====================================================
// TYPES
// =====================================================

interface Supplier {
  _id: string;
  name: string;
  code: string;
  status?: "Active" | "Inactive";
}

interface RawMaterialSupplier {
  _id: string;
  name: string;
  code: string;
}

interface RawMaterial {
  _id: string;
  name: string;
  code: string;
  category: string;
  unit: string;
  purchaseUnit?: string;
  purchaseToStockFactor?: number;
  quantity: number;
  minimumStock?: number;
  costPerUnit: number;
  supplier:
    | string
    | RawMaterialSupplier
    | null
    | undefined;
  status?: "Active" | "Inactive";
}
interface SupplierMaterialOffer { supplier: string | Supplier; rawMaterial: string | RawMaterial; unitPrice: number; priceUnit?: string; packSize?: number; vatTreatment?: string; vatRate?: number; priceIncludesVat?: boolean; inputVatRecoverable?: boolean; status?: "Active" | "Inactive"; }

interface PurchaseOrderItemForm {
  rawMaterial: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  total: number;
  vatTreatment?: string;
  vatRate?: number;
  priceIncludesVat?: boolean;
  inputVatRecoverable?: boolean;
  netTotal?: number;
  taxAmount?: number;
}

export interface PurchaseOrderFormData {
  supplier: string;
  orderDate: string;
  expectedDeliveryDate?: string;

  items: PurchaseOrderItemForm[];

  subtotal: number;
  tax: number;
  total: number;

  notes?: string;
}

interface PurchaseOrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialData?: PurchaseOrderFormData | null;
  onSubmit: (
    data: PurchaseOrderFormData
  ) => Promise<void> | void;
}

// =====================================================
// EMPTY ITEM
// =====================================================

const createEmptyItem = (): PurchaseOrderItemForm => ({
  rawMaterial: "",
  quantity: 1,
  unit: "",
  unitPrice: 0,
  total: 0,
  vatTreatment: "standard",
  vatRate: 18,
  priceIncludesVat: false,
  inputVatRecoverable: false,
  netTotal: 0,
  taxAmount: 0,
});

const formatWeight = (quantity: number, unit: string) => {
  const value = Number(quantity || 0);
  if (unit.trim().toLowerCase() !== "kg") return `${value} ${unit || ""}`.trim();
  return `${value.toLocaleString("en-RW", { maximumFractionDigits: 2 })} kg · ${(value / 1000).toLocaleString("en-RW", { maximumFractionDigits: 3 })} t`;
};

const calculateLineAmounts = (quantity: number, unitPrice: number, treatment = "standard", rateValue = 18, includesVat = false) => {
  const quoted = Math.max(0, Number(quantity || 0) * Number(unitPrice || 0));
  const rate = treatment === "standard" ? Math.max(0, Number(rateValue || 0)) : 0;
  const taxAmount = rate > 0
    ? Number((includesVat ? quoted * rate / (100 + rate) : quoted * rate / 100).toFixed(2))
    : 0;
  const netTotal = includesVat ? Number((quoted - taxAmount).toFixed(2)) : Number(quoted.toFixed(2));
  const total = includesVat ? Number(quoted.toFixed(2)) : Number((netTotal + taxAmount).toFixed(2));
  return { netTotal, taxAmount, total };
};

// =====================================================
// COMPONENT
// =====================================================

function PurchaseOrderModal({
  isOpen,
  onClose,
  initialData = null,
  onSubmit,
}: PurchaseOrderModalProps) {
  // ===================================================
  // STATE
  // ===================================================

  const [suppliers, setSuppliers] = useState<Supplier[]>(
    []
  );

  const [rawMaterials, setRawMaterials] = useState<
    RawMaterial[]
  >([]);
  const [offers, setOffers] = useState<SupplierMaterialOffer[]>([]);

  const [supplier, setSupplier] = useState("");

  const [orderDate, setOrderDate] = useState(
    new Date().toISOString().split("T")[0]
  );

  const [expectedDeliveryDate, setExpectedDeliveryDate] =
    useState("");

  const [notes, setNotes] = useState("");

  const [items, setItems] = useState<
    PurchaseOrderItemForm[]
  >([createEmptyItem()]);


  const [loadingSuppliers, setLoadingSuppliers] =
    useState(false);

  const [loadingRawMaterials, setLoadingRawMaterials] =
    useState(false);

  const [isSubmitting, setIsSubmitting] =
    useState(false);

  // ===================================================
  // FETCH SUPPLIERS
  // ===================================================

  const fetchSuppliers = async () => {
    try {
      setLoadingSuppliers(true);

      const response = await authenticatedFetch(
        `${API_URL}/suppliers`
      );

      if (!response.ok) {
        throw new Error(
          `Failed to load suppliers. Status: ${response.status}`
        );
      }

      const result = await response.json();

      const supplierData = Array.isArray(result?.data)
        ? result.data
        : [];

      setSuppliers(supplierData);
    } catch (error) {
      console.error(
        "Fetch Suppliers Error:",
        error
      );

      setSuppliers([]);
    } finally {
      setLoadingSuppliers(false);
    }
  };

  // ===================================================
  // FETCH RAW MATERIALS
  // ===================================================

  const fetchRawMaterials = async () => {
    try {
      setLoadingRawMaterials(true);

      const response = await authenticatedFetch(
        `${API_URL}/raw-materials`
      );

      if (!response.ok) {
        throw new Error(
          `Failed to load raw materials. Status: ${response.status}`
        );
      }

      const result = await response.json();

      const materialData = Array.isArray(result?.data)
        ? result.data
        : [];

      setRawMaterials(materialData);
    } catch (error) {
      console.error(
        "Fetch Raw Materials Error:",
        error
      );

      setRawMaterials([]);
    } finally {
      setLoadingRawMaterials(false);
    }
  };

  const fetchOffers = async () => {
    try {
      const response = await authenticatedFetch(`${API_URL}/supplier-materials`);
      const result = await response.json();
      setOffers(Array.isArray(result?.data) ? result.data : []);
    } catch { setOffers([]); }
  };

  // ===================================================
  // LOAD DATA WHEN MODAL OPENS
  // ===================================================

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    fetchSuppliers();
    fetchRawMaterials();
    fetchOffers();
    if (initialData) {
      setSupplier(initialData.supplier);
      setOrderDate(initialData.orderDate);
      setExpectedDeliveryDate(initialData.expectedDeliveryDate || "");
      setNotes(initialData.notes || "");
      setItems(initialData.items.map((item) => ({ vatTreatment: "standard", vatRate: 18, priceIncludesVat: false, inputVatRecoverable: false, ...item })));
    } else {
      resetForm();
    }
  }, [isOpen, initialData]);

  // ===================================================
  // AVAILABLE RAW MATERIALS
  // ===================================================

  const availableRawMaterials = useMemo(() => {
    if (!supplier) {
      return [];
    }

    const offeredMaterialIds = new Set(offers.filter((offer) => {
      const offerSupplier = typeof offer.supplier === "string" ? offer.supplier : offer.supplier._id;
      return offerSupplier === supplier && offer.status !== "Inactive";
    }).map((offer) => typeof offer.rawMaterial === "string" ? offer.rawMaterial : offer.rawMaterial._id));
    return rawMaterials.filter((material) => material.status !== "Inactive" && offeredMaterialIds.has(material._id));
  }, [rawMaterials, supplier, offers]);

  // ===================================================
  // SUBTOTAL
  // ===================================================

  const subtotal = useMemo(() => items.reduce((sum, item) => sum + Number(item.netTotal ?? item.total ?? 0), 0), [items]);

  const tax = useMemo(() => items.reduce((sum, item) => sum + Number(item.taxAmount || 0), 0), [items]);

  // ===================================================
  // GRAND TOTAL
  // ===================================================

  const grandTotal = useMemo(() => {
    return subtotal + tax;
  }, [subtotal, tax]);

  // ===================================================
  // ADD ITEM
  // ===================================================

  const addItem = () => {
    if (!supplier) {
      return;
    }

    setItems((previousItems) => [
      ...previousItems,
      createEmptyItem(),
    ]);
  };

  // ===================================================
  // REMOVE ITEM
  // ===================================================

  const removeItem = (index: number) => {
    setItems((previousItems) => {
      if (previousItems.length === 1) {
        return previousItems;
      }

      return previousItems.filter(
        (_, itemIndex) => itemIndex !== index
      );
    });
  };

  // ===================================================
  // SELECT RAW MATERIAL
  // ===================================================

  const handleRawMaterialChange = (
    index: number,
    rawMaterialId: string
  ) => {
    const selectedMaterial =
      availableRawMaterials.find(
        (material) =>
          material._id === rawMaterialId
      );

    setItems((previousItems) =>
      previousItems.map((item, itemIndex) => {
        if (itemIndex !== index) {
          return item;
        }

        if (!selectedMaterial) {
          return {
            ...item,
            rawMaterial: "",
            unit: "",
            unitPrice: 0,
            total: 0,
          };
        }

        const quantity =
          Number(item.quantity) > 0
            ? Number(item.quantity)
            : 1;

        const approvedOffer = offers.find((offer) => {
          const offerSupplier = typeof offer.supplier === "string" ? offer.supplier : offer.supplier._id;
          const offerMaterial = typeof offer.rawMaterial === "string" ? offer.rawMaterial : offer.rawMaterial._id;
          return offerSupplier === supplier && offerMaterial === selectedMaterial._id && offer.status !== "Inactive";
        });
        const purchaseUnit = String(selectedMaterial.purchaseUnit || selectedMaterial.unit);
        const stockUnit = String(selectedMaterial.unit);
        const factor = purchaseUnit.toLowerCase() === stockUnit.toLowerCase() ? 1 : Number(selectedMaterial.purchaseToStockFactor || 0);
        const offerUnit = String(approvedOffer?.priceUnit || stockUnit);
        const rawUnitPrice = Number(approvedOffer?.unitPrice ?? selectedMaterial.costPerUnit ?? 0);
        const unitPrice = offerUnit.toLowerCase() === purchaseUnit.toLowerCase()
          ? rawUnitPrice
          : offerUnit.toLowerCase() === stockUnit.toLowerCase() && factor > 0
            ? rawUnitPrice * factor
            : offerUnit.toLowerCase() === "pack" && Number(approvedOffer?.packSize) > 0
              ? rawUnitPrice / Number(approvedOffer?.packSize) * factor
            : 0;
        const vatTreatment = approvedOffer?.vatTreatment || "standard";
        const vatRate = Number(approvedOffer?.vatRate ?? 18);
        const priceIncludesVat = Boolean(approvedOffer?.priceIncludesVat);
        const amounts = calculateLineAmounts(quantity, unitPrice, vatTreatment, vatRate, priceIncludesVat);

        return {
          ...item,
          rawMaterial: selectedMaterial._id,
          unit: purchaseUnit,
          unitPrice,
          vatTreatment,
          vatRate,
          priceIncludesVat,
          inputVatRecoverable: Boolean(approvedOffer?.inputVatRecoverable),
          ...amounts,
        };
      })
    );
  };

  // ===================================================
  // UPDATE QUANTITY
  // ===================================================

  const handleQuantityChange = (
    index: number,
    value: number
  ) => {
    const quantity = Math.max(
      0,
      Number(value || 0)
    );

    setItems((previousItems) =>
      previousItems.map((item, itemIndex) => {
        if (itemIndex !== index) {
          return item;
        }

        const amounts = calculateLineAmounts(quantity, item.unitPrice, item.vatTreatment, item.vatRate, item.priceIncludesVat);
        return {
          ...item,
          quantity,
          ...amounts,
        };
      })
    );
  };

  // ===================================================
  // UPDATE UNIT PRICE
  // ===================================================

  const handleUnitPriceChange = (
    index: number,
    value: number
  ) => {
    const unitPrice = Math.max(
      0,
      Number(value || 0)
    );

    setItems((previousItems) =>
      previousItems.map((item, itemIndex) => {
        if (itemIndex !== index) {
          return item;
        }

        const amounts = calculateLineAmounts(item.quantity, unitPrice, item.vatTreatment, item.vatRate, item.priceIncludesVat);
        return {
          ...item,
          unitPrice,
          ...amounts,
        };
      })
    );
  };

  // ===================================================
  // SUPPLIER CHANGE
  // ===================================================

  const handleSupplierChange = (
    value: string
  ) => {
    setSupplier(value);

    // Important:
    // When supplier changes, remove previously
    // selected raw materials.
    setItems([createEmptyItem()]);
  };

  // ===================================================
  // RESET FORM
  // ===================================================

  const resetForm = () => {
    setSupplier("");

    setOrderDate(
      new Date()
        .toISOString()
        .split("T")[0]
    );

    setExpectedDeliveryDate("");

    setNotes("");


    setItems([createEmptyItem()]);
  };

  // ===================================================
  // SUBMIT
  // ===================================================

  const handleSubmit = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    // -------------------------------------------------
    // SUPPLIER VALIDATION
    // -------------------------------------------------

    if (!supplier) {
      alert("Please select a supplier.");
      return;
    }

    // -------------------------------------------------
    // ITEM VALIDATION
    // -------------------------------------------------

    if (items.length === 0) {
      alert(
        "Please add at least one raw material."
      );
      return;
    }

    const invalidItem = items.some((item) => !item.rawMaterial || Number(item.quantity) <= 0);
    const missingConversion = items.some((item) => {
      const material = rawMaterials.find((candidate) => candidate._id === item.rawMaterial);
      return Boolean(material && String(material.purchaseUnit || material.unit).toLowerCase() !== String(material.unit).toLowerCase() && Number(material.purchaseToStockFactor || 0) <= 0);
    });

    if (invalidItem) {
      alert(
        "Please select a raw material and enter a valid quantity."
      );
      return;
    }
    if (missingConversion) {
      alert("Set the verified purchase-to-stock conversion in raw-material setup before ordering this material.");
      return;
    }

    // -------------------------------------------------
    // DUPLICATE MATERIAL VALIDATION
    // -------------------------------------------------

    const materialIds = items.map(
      (item) => item.rawMaterial
    );

    const hasDuplicates =
      new Set(materialIds).size !==
      materialIds.length;

    if (hasDuplicates) {
      alert(
        "You cannot add the same raw material more than once."
      );
      return;
    }

    // -------------------------------------------------
    // FORM DATA
    // -------------------------------------------------

    const formData: PurchaseOrderFormData = {
      supplier,

      orderDate,

      expectedDeliveryDate:
        expectedDeliveryDate || undefined,

      items: items.map((item) => ({
        rawMaterial: item.rawMaterial,
        quantity: Number(item.quantity),
        unit: item.unit,
        unitPrice: Number(item.unitPrice),
        total: Number(item.total),
        vatTreatment: item.vatTreatment,
        vatRate: item.vatRate,
        priceIncludesVat: item.priceIncludesVat,
        inputVatRecoverable: item.inputVatRecoverable,
        netTotal: item.netTotal,
        taxAmount: item.taxAmount,
      })),

      subtotal: Number(subtotal),

      tax: Number(tax),

      total: Number(grandTotal),

      notes:
        notes.trim() || undefined,
    };

    // -------------------------------------------------
      // CREATE OR UPDATE PURCHASE ORDER
    // -------------------------------------------------

    try {
      setIsSubmitting(true);

      await onSubmit(formData);

      resetForm();

      onClose();
    } catch (error) {
      console.error(
          "Save Purchase Order Error:",
        error
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // ===================================================
  // CLOSE
  // ===================================================

  const handleClose = () => {
    if (isSubmitting) {
      return;
    }

    onClose();
  };

  // ===================================================
  // FORMAT CURRENCY
  // ===================================================

  const formatCurrency = (
    amount: number
  ) => {
    return new Intl.NumberFormat(
      "en-RW",
      {
        style: "currency",
        currency: "RWF",
        maximumFractionDigits: 0,
      }
    ).format(amount);
  };

  // ===================================================
  // CHECK IF MATERIAL ALREADY SELECTED
  // ===================================================

  const isMaterialAlreadySelected = (
    materialId: string,
    currentIndex: number
  ) => {
    return items.some(
      (item, index) =>
        index !== currentIndex &&
        item.rawMaterial === materialId
    );
  };

  // ===================================================
  // DO NOT RENDER
  // ===================================================

  if (!isOpen) {
    return null;
  }

  // ===================================================
  // UI
  // ===================================================

  return (
    <div
      className="
        fixed
        inset-0
        z-[100]
        flex
        items-center
        justify-center
        bg-black/40
        p-4
        backdrop-blur-sm
      "
    >
      <div
        className="
          flex
          max-h-[92vh]
          w-full
          max-w-6xl
          flex-col
          overflow-hidden
          rounded-2xl
          bg-white
          shadow-2xl
        "
      >
        {/* =================================================
            HEADER
        ================================================= */}

        <div
          className="
            flex
            shrink-0
            items-center
            justify-between
            border-b
            border-gray-200
            px-6
            py-4
          "
        >
          <div className="flex items-center gap-3">
            <div
              className="
                flex
                h-10
                w-10
                items-center
                justify-center
                rounded-xl
                bg-red-50
                text-red-600
              "
            >
              <PackageOpen size={20} />
            </div>

            <div>
              <h2
                className="
                  text-lg
                  font-bold
                  tracking-tight
                  text-gray-900
                "
              >
                {initialData ? "Edit Purchase Order" : "Create Purchase Order"}
              </h2>

              <p className="text-xs text-gray-500">
                {initialData ? "Update the draft order before approval" : "Purchase raw materials from a supplier"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            disabled={isSubmitting}
            className="
              flex
              h-9
              w-9
              items-center
              justify-center
              rounded-lg
              text-gray-500
              transition
              hover:bg-gray-100
              hover:text-gray-900
              disabled:cursor-not-allowed
              disabled:opacity-50
            "
          >
            <X size={20} />
          </button>
        </div>

        {/* =================================================
            FORM
        ================================================= */}

        <form
          onSubmit={handleSubmit}
          className="
            flex
            min-h-0
            flex-1
            flex-col
          "
        >
          {/* =================================================
              CONTENT
          ================================================= */}

          <div
            className="
              flex-1
              overflow-y-auto
              px-6
              py-6
            "
          >
            {/* =================================================
                BASIC INFORMATION
            ================================================= */}

            <div
              className="
                grid
                grid-cols-1
                gap-5
                md:grid-cols-3
              "
            >
              {/* SUPPLIER */}

              <div>
                <label
                  className="
                    mb-2
                    block
                    text-sm
                    font-semibold
                    text-gray-700
                  "
                >
                  Supplier
                </label>

                <div className="relative">
                  <Truck
                    size={17}
                    className="
                      absolute
                      left-3
                      top-1/2
                      -translate-y-1/2
                      text-gray-400
                    "
                  />

                  <select
                    value={supplier}
                    onChange={(event) =>
                      handleSupplierChange(
                        event.target.value
                      )
                    }
                    disabled={
                      loadingSuppliers ||
                      isSubmitting
                    }
                    className="
                      h-11
                      w-full
                      appearance-none
                      rounded-xl
                      border
                      border-gray-200
                      bg-white
                      pl-10
                      pr-3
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
                      {loadingSuppliers
                        ? "Loading suppliers..."
                        : "Select supplier"}
                    </option>

                    {suppliers
                      .filter(
                        (item) =>
                          item.status !==
                          "Inactive"
                      )
                      .map((item) => (
                        <option
                          key={item._id}
                          value={item._id}
                        >
                          {item.name} ({item.code})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {/* ORDER DATE */}

              <div>
                <label
                  className="
                    mb-2
                    block
                    text-sm
                    font-semibold
                    text-gray-700
                  "
                >
                  Order Date
                </label>

                <div className="relative">
                  <CalendarDays
                    size={17}
                    className="
                      absolute
                      left-3
                      top-1/2
                      -translate-y-1/2
                      text-gray-400
                    "
                  />

                  <input
                    type="date"
                    value={orderDate}
                    onChange={(event) =>
                      setOrderDate(
                        event.target.value
                      )
                    }
                    disabled={isSubmitting}
                    className="
                      h-11
                      w-full
                      rounded-xl
                      border
                      border-gray-200
                      bg-white
                      pl-10
                      pr-3
                      text-sm
                      text-gray-900
                      outline-none
                      focus:border-red-500
                      focus:ring-2
                      focus:ring-red-100
                    "
                  />
                </div>
              </div>

              {/* EXPECTED DELIVERY */}

              <div>
                <label
                  className="
                    mb-2
                    block
                    text-sm
                    font-semibold
                    text-gray-700
                  "
                >
                  Expected Delivery
                </label>

                <div className="relative">
                  <CalendarDays
                    size={17}
                    className="
                      absolute
                      left-3
                      top-1/2
                      -translate-y-1/2
                      text-gray-400
                    "
                  />

                  <input
                    type="date"
                    value={
                      expectedDeliveryDate
                    }
                    onChange={(event) =>
                      setExpectedDeliveryDate(
                        event.target.value
                      )
                    }
                    disabled={isSubmitting}
                    className="
                      h-11
                      w-full
                      rounded-xl
                      border
                      border-gray-200
                      bg-white
                      pl-10
                      pr-3
                      text-sm
                      text-gray-900
                      outline-none
                      focus:border-red-500
                      focus:ring-2
                      focus:ring-red-100
                    "
                  />
                </div>
              </div>
            </div>

            {/* =================================================
                MATERIALS HEADER
            ================================================= */}

            <div
              className="
                mt-8
                flex
                flex-col
                gap-3
                sm:flex-row
                sm:items-center
                sm:justify-between
              "
            >
              <div>
                <h3
                  className="
                    text-sm
                    font-bold
                    text-gray-900
                  "
                >
                  Raw Materials
                </h3>

                <p className="mt-0.5 text-xs text-gray-500">
                  Only active materials configured for this supplier are available. Their supplier prices are applied automatically.
                </p>
              </div>

              <button
                type="button"
                onClick={addItem}
                disabled={
                  !supplier ||
                  isSubmitting ||
                  availableRawMaterials.length === 0
                }
                className="
                  inline-flex
                  items-center
                  justify-center
                  gap-2
                  rounded-lg
                  border
                  border-gray-200
                  bg-white
                  px-3
                  py-2
                  text-sm
                  font-semibold
                  text-gray-700
                  transition
                  hover:border-red-200
                  hover:bg-red-50
                  hover:text-red-600
                  disabled:cursor-not-allowed
                  disabled:opacity-50
                "
              >
                <Plus size={17} />
                Add Material
              </button>
            </div>

            {/* =================================================
                NO SUPPLIER
            ================================================= */}

            {!supplier && (
              <div
                className="
                  mt-4
                  rounded-xl
                  border
                  border-dashed
                  border-gray-300
                  bg-gray-50
                  p-6
                  text-center
                "
              >
                <Truck
                  size={24}
                  className="mx-auto text-gray-400"
                />

                <p className="mt-2 text-sm font-medium text-gray-700">
                  Select a supplier first
                </p>

                <p className="mt-1 text-xs text-gray-500">
                  Available raw materials will appear after
                  selecting a supplier.
                </p>
              </div>
            )}

            {/* =================================================
                LOADING MATERIALS
            ================================================= */}

            {supplier &&
              loadingRawMaterials && (
                <div
                  className="
                    mt-4
                    flex
                    items-center
                    justify-center
                    rounded-xl
                    border
                    border-gray-200
                    bg-gray-50
                    p-8
                  "
                >
                  <div className="flex items-center gap-2 text-sm text-gray-500">
                    <Loader2
                      size={18}
                      className="animate-spin"
                    />
                    Loading raw materials...
                  </div>
                </div>
              )}

            {/* =================================================
                NO MATERIALS
            ================================================= */}

            {supplier &&
              !loadingRawMaterials &&
              availableRawMaterials.length ===
                0 && (
                <div
                  className="
                    mt-4
                    rounded-xl
                    border
                    border-dashed
                    border-gray-300
                    bg-gray-50
                    p-6
                    text-center
                  "
                >
                  <PackageOpen
                    size={24}
                    className="mx-auto text-gray-400"
                  />

                  <p className="mt-2 text-sm font-medium text-gray-700">
                    No active supplier materials configured
                  </p>

                  <p className="mt-1 text-xs text-gray-500">
                    Add active material offers for this supplier in Supplier material offers, then return to create this order.
                  </p>
                </div>
              )}

            {/* =================================================
                ITEMS TABLE
            ================================================= */}

            {supplier &&
              !loadingRawMaterials &&
              availableRawMaterials.length > 0 && (
                <div
                  className="
                    mt-4
                    overflow-hidden
                    rounded-xl
                    border
                    border-gray-200
                  "
                >
                  {/* TABLE HEADER */}

                  <div
                    className="
                      hidden
                      grid-cols-[2fr_1fr_1fr_44px]
                      gap-3
                      bg-gray-50
                      px-4
                      py-3
                      text-xs
                      font-semibold
                      uppercase
                      tracking-wide
                      text-gray-500
                      md:grid
                    "
                  >
                    <span>Raw Material</span>
                    <span>Quantity</span>
                    <span>Unit</span>
                    <span />
                  </div>

                  {/* ITEMS */}

                  <div className="divide-y divide-gray-100">
                    {items.map(
                      (item, index) => (
                        <div
                          key={`po-item-${index}`}
                          className="
                            grid
                            grid-cols-1
                            gap-3
                            px-4
                            py-4
                            md:grid-cols-[2fr_1fr_1fr_44px]
                            md:items-center
                          "
                        >
                          {/* MATERIAL */}

                          <div>
                            <label
                              className="
                                mb-1.5
                                block
                                text-xs
                                font-medium
                                text-gray-500
                                md:hidden
                              "
                            >
                              Raw Material
                            </label>

                            <select
                              value={
                                item.rawMaterial
                              }
                              onChange={(event) =>
                                handleRawMaterialChange(
                                  index,
                                  event.target.value
                                )
                              }
                              disabled={
                                loadingRawMaterials ||
                                isSubmitting
                              }
                              className="
                                h-10
                                w-full
                                rounded-lg
                                border
                                border-gray-200
                                bg-white
                                px-3
                                text-sm
                                text-gray-900
                                outline-none
                                focus:border-red-500
                                focus:ring-2
                                focus:ring-red-100
                                disabled:bg-gray-50
                              "
                            >
                              <option value="">
                                Select raw material
                              </option>

                              {availableRawMaterials.map(
                                (material) => {
                                  const alreadySelected =
                                    isMaterialAlreadySelected(
                                      material._id,
                                      index
                                    );

                                  return (
                                    <option
                                      key={
                                        material._id
                                      }
                                      value={
                                        material._id
                                      }
                                      disabled={
                                        alreadySelected
                                      }
                                    >
                                      {material.name} (
                                      {
                                        material.code
                                      }
                                      )
                                      {alreadySelected
                                        ? " - Already selected"
                                        : ""}
                                    </option>
                                  );
                                }
                              )}
                            </select>
                          </div>

                          {/* QUANTITY */}

                          <div>
                            <label
                              className="
                                mb-1.5
                                block
                                text-xs
                                font-medium
                                text-gray-500
                                md:hidden
                              "
                            >
                              Quantity
                            </label>

                            <input
                              type="number"
                              min="0.01"
                              step="0.01"
                              value={
                                item.quantity
                              }
                              onChange={(event) =>
                                handleQuantityChange(
                                  index,
                                  Number(
                                    event.target.value
                                  )
                                )
                              }
                              disabled={
                                isSubmitting
                              }
                              className="
                                h-10
                                w-full
                                rounded-lg
                                border
                                border-gray-200
                                px-3
                                text-sm
                                outline-none
                                focus:border-red-500
                                focus:ring-2
                                focus:ring-red-100
                              "
                            />

                            {item.rawMaterial && Number(item.quantity) > 0 && (() => {
                              const material = availableRawMaterials.find((candidate) => candidate._id === item.rawMaterial);
                              if (!material) return null;
                              const stockUnit = String(material.unit || "kg");
                              const purchaseUnit = String(material.purchaseUnit || stockUnit);
                              const factor = purchaseUnit.toLowerCase() === stockUnit.toLowerCase() ? 1 : Number(material.purchaseToStockFactor || 0);
                              if (factor <= 0) return <p className="mt-1.5 text-xs font-semibold text-amber-700">Set the verified {purchaseUnit} to {stockUnit} conversion in material setup.</p>;
                              return <p className="mt-1.5 text-xs font-medium text-slate-500">Stock posting: {formatWeight(Number(item.quantity) * factor, stockUnit)}</p>;
                            })()}
                          </div>

                          {/* UNIT */}

                          <div>
                            <label
                              className="
                                mb-1.5
                                block
                                text-xs
                                font-medium
                                text-gray-500
                                md:hidden
                              "
                            >
                              Unit
                            </label>

                            <div
                              className="
                                flex
                                h-10
                                items-center
                                rounded-lg
                                bg-gray-50
                                px-3
                                text-sm
                                font-medium
                                text-gray-700
                              "
                            >
                              {item.unit === "kg" ? "kg (1 t = 1,000 kg)" : item.unit || "-"}
                            </div>
                          </div>

                          {/* UNIT PRICE */}

                          <div className="hidden">
                            <label
                              className="
                                mb-1.5
                                block
                                text-xs
                                font-medium
                                text-gray-500
                                md:hidden
                              "
                            >
                              Reference Price
                            </label>

                            <div className="flex h-10 items-center rounded-lg bg-gray-50 px-3 text-sm font-medium text-gray-700">
                              {item.rawMaterial ? formatCurrency(item.unitPrice) : "Automatic"}
                            </div>
                          </div>

                          {/* TOTAL */}

                          <div className="hidden">
                            <label
                              className="
                                mb-1.5
                                block
                                text-xs
                                font-medium
                                text-gray-500
                                md:hidden
                              "
                            >
                              Total
                            </label>

                            <div
                              className="
                                flex
                                h-10
                                items-center
                                rounded-lg
                                bg-gray-50
                                px-3
                                text-sm
                                font-semibold
                                text-gray-900
                              "
                            >
                              {formatCurrency(
                                Number(
                                  item.total || 0
                                )
                              )}
                            </div>
                          </div>

                          {/* DELETE */}

                          <div className="flex items-center">
                            <button
                              type="button"
                              onClick={() =>
                                removeItem(index)
                              }
                              disabled={
                                items.length ===
                                  1 ||
                                isSubmitting
                              }
                              title="Remove item"
                              className="
                                flex
                                h-10
                                w-10
                                items-center
                                justify-center
                                rounded-lg
                                text-gray-400
                                transition
                                hover:bg-red-50
                                hover:text-red-600
                                disabled:cursor-not-allowed
                                disabled:opacity-30
                              "
                            >
                              <Trash2 size={17} />
                            </button>
                          </div>
                        </div>
                      )
                    )}
                  </div>
                </div>
              )}

            {/* =================================================
                NOTES + TOTAL
            ================================================= */}

            <div
              className="
                mt-6
                grid
                grid-cols-1
                gap-6
                md:grid-cols-2
              "
            >
              {/* NOTES */}

              <div>
                <label
                  className="
                    mb-2
                    block
                    text-sm
                    font-semibold
                    text-gray-700
                  "
                >
                  Notes
                </label>

                <div className="relative">
                  <FileText
                    size={17}
                    className="
                      absolute
                      left-3
                      top-3
                      text-gray-400
                    "
                  />

                  <textarea
                    value={notes}
                    onChange={(event) =>
                      setNotes(
                        event.target.value
                      )
                    }
                    placeholder="Additional notes..."
                    rows={4}
                    disabled={isSubmitting}
                    className="
                      w-full
                      resize-none
                      rounded-xl
                      border
                      border-gray-200
                      px-10
                      py-2.5
                      text-sm
                      outline-none
                      focus:border-red-500
                      focus:ring-2
                      focus:ring-red-100
                    "
                  />
                </div>
              </div>

              {/* TOTAL */}

              <div className="hidden">
                <div
                  className="
                    w-full
                    max-w-sm
                    rounded-xl
                    bg-gray-50
                    p-5
                  "
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-gray-500">
                      Total Items
                    </span>

                    <span className="text-sm font-semibold text-gray-900">
                      {items.length}
                    </span>
                  </div>

                  <div
                    className="
                      mt-3
                      flex
                      items-center
                      justify-between
                      border-t
                      border-gray-200
                      pt-3
                    "
                  >
                    <span className="text-sm font-medium text-gray-600">
                      Subtotal
                    </span>

                    <span className="text-sm font-semibold text-gray-900">
                      {formatCurrency(
                        subtotal
                      )}
                    </span>
                  </div>

                  {/* TAX */}

                  <div className="mt-3 flex items-center justify-between">
                    <span className="text-sm font-medium text-gray-600">
                      Pricing & tax
                    </span>

                    <span className="text-right text-xs font-medium text-gray-500">
                      VAT is calculated from each supplier offer; actual delivery invoice is confirmed at receipt.
                    </span>
                  </div>

                  {/* GRAND TOTAL */}

                  <div
                    className="
                      mt-3
                      flex
                      items-center
                      justify-between
                      border-t
                      border-gray-200
                      pt-3
                    "
                  >
                    <span className="text-sm font-semibold text-gray-700">
                      Grand Total
                    </span>

                    <span className="text-xl font-bold text-gray-900">
                      {formatCurrency(
                        grandTotal
                      )}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* =================================================
              FOOTER
          ================================================= */}

          <div
            className="
              flex
              shrink-0
              items-center
              justify-end
              gap-3
              border-t
              border-gray-200
              bg-gray-50
              px-6
              py-4
            "
          >
            <button
              type="button"
              onClick={handleClose}
              disabled={isSubmitting}
              className="
                rounded-xl
                border
                border-gray-200
                bg-white
                px-5
                py-2.5
                text-sm
                font-semibold
                text-gray-700
                transition
                hover:bg-gray-100
                disabled:opacity-50
              "
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={
                isSubmitting ||
                !supplier ||
                items.length === 0
              }
              className="
                inline-flex
                items-center
                justify-center
                gap-2
                rounded-xl
                bg-red-600
                px-5
                py-2.5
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
              {isSubmitting && (
                <Loader2
                  size={16}
                  className="animate-spin"
                />
              )}

              {isSubmitting
                ? "Creating..."
                : initialData ? "Save Changes" : "Create Purchase Order"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default PurchaseOrderModal;
