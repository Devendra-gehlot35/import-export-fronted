"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  Calendar,
  CreditCard,
  FileText,
  Package,
  Plus,
  Save,
  ShoppingCart,
  Trash2,
  Truck,
  User,
  Warehouse as WarehouseIcon,
} from "lucide-react";
import { getProductsApi } from "@/lib/api/product.api";
import type { Product } from "@/features/products/product.types";
import { getSalesChannelsApi } from "@/lib/api/salesChannel.api";
import type { SalesChannel } from "@/features/sales-channels/sales-channel.types";
import { getWarehousesApi } from "@/lib/api/warehouse.api";
import type { Warehouse } from "@/features/warehouses/warehouse.types";
import { createInvoiceApi, updateInvoiceApi } from "@/lib/api/invoice.api";
import { getDefaultTaxRate } from "@/features/settings/tax-settings.data";
import { useFormDraft } from "@/lib/hooks/use-form-draft";
import type {
  Invoice,
  InvoiceLineItem,
  InvoicePaymentStatus,
  InvoiceStatus,
  PaymentMethod,
} from "./invoice.types";

const formatIsoToInputDate = (dateVal?: any): string => {
  if (!dateVal) return "";
  try {
    if (typeof dateVal === "string") {
      const match = dateVal.trim().match(/^(\d{4}-\d{2}-\d{2})/);
      if (match) return match[1];
    }
    const d = new Date(dateVal);
    if (!isNaN(d.getTime())) {
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${year}-${month}-${day}`;
    }
  } catch {
    // fallback
  }
  return "";
};

const getTodayIso = () => formatIsoToInputDate(new Date());

const getDefaultDueDate = (baseDateStr?: string) => {
  try {
    const base = baseDateStr ? new Date(baseDateStr) : new Date();
    if (!isNaN(base.getTime())) {
      base.setDate(base.getDate() + 30);
      return formatIsoToInputDate(base);
    }
  } catch {
    // fallback
  }
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return formatIsoToInputDate(d);
};

const getProductChannelPrice = (prod?: Product, channelName?: string): number => {
  if (!prod) return 0;
  if (!channelName || !prod.salesChannels || !Array.isArray(prod.salesChannels)) {
    return Number(prod.sellingPrice || 0);
  }
  const match = prod.salesChannels.find((sc: any) => {
    if (typeof sc === "object" && sc !== null) {
      const pName = (sc.platform || sc.name || "").trim().toLowerCase();
      return pName === channelName.trim().toLowerCase();
    }
    return false;
  });
  if (
    match &&
    typeof match === "object" &&
    match.sellingPrice !== undefined &&
    match.sellingPrice !== null &&
    !isNaN(Number(match.sellingPrice)) &&
    Number(match.sellingPrice) > 0
  ) {
    return Number(match.sellingPrice);
  }
  return Number(prod.sellingPrice || 0);
};

interface InvoiceFormProps {
  mode: "create" | "edit";
  invoice?: Invoice;
}

export function InvoiceForm({ mode, invoice }: InvoiceFormProps) {
  const router = useRouter();
  const isEdit = mode === "edit";

  // Dynamic dropdown lists
  const [productsList, setProductsList] = useState<Product[]>([]);
  const [salesChannelsList, setSalesChannelsList] = useState<SalesChannel[]>([]);
  const [warehousesList, setWarehousesList] = useState<Warehouse[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Line items (Initialized from invoice if editing, otherwise empty until catalog loads)
  const [items, setItems] = useState<InvoiceLineItem[]>(invoice?.items ?? []);

  useEffect(() => {
    async function loadAuxData() {
      try {
        const [prodRes, chanRes, whRes] = await Promise.all([
          getProductsApi({ limit: 100 }),
          getSalesChannelsApi({ limit: 100 }),
          getWarehousesApi({ limit: 100 }),
        ]);
        if (chanRes.success && chanRes.data) setSalesChannelsList(chanRes.data);
        if (whRes.success && whRes.data) setWarehousesList(whRes.data);
        if (prodRes.success && prodRes.data) {
          setProductsList(prodRes.data);
          // If creating a new invoice, initialize the first row with the real product's exact channel-specific price
          if (!invoice && prodRes.data.length > 0) {
            const first = prodRes.data[0];
            const defaultTax = typeof window !== "undefined" ? getDefaultTaxRate() : 8.25;
            const currentChannel = chanRes.success && chanRes.data ? chanRes.data[0] : undefined;
            const actualPrice = getProductChannelPrice(first, currentChannel?.name);
            const actualTax = Number(first.taxRate ?? defaultTax);
            setItems([
              {
                id: Date.now(),
                productId: first.id,
                sku: first.sku,
                productName: first.name,
                quantity: 1,
                unitPrice: actualPrice,
                discount: 0,
                taxRate: actualTax,
                lineTotal: Math.round(actualPrice * (1 + actualTax / 100) * 100) / 100,
              },
            ]);
          }
        }
      } catch (err) {
        console.error("Failed to load invoice form dependencies", err);
      }
    }
    loadAuxData();
  }, []);

  const [invoiceNumber, setInvoiceNumber] = useState(
    invoice?.invoiceNumber ?? "",
  );
  const [salesChannelId, setSalesChannelId] = useState<number>(
    invoice?.salesChannelId ?? 1,
  );
  const activeChannel = salesChannelsList.find(
    (c) => c.id === Number(salesChannelId),
  );
  const [externalOrderId, setExternalOrderId] = useState(
    invoice?.externalOrderId ?? "",
  );
  const [invoiceDate, setInvoiceDate] = useState(() => {
    return invoice?.invoiceDate
      ? formatIsoToInputDate(invoice.invoiceDate)
      : getTodayIso();
  });
  const [dueDate, setDueDate] = useState(() => {
    if (invoice?.dueDate) return formatIsoToInputDate(invoice.dueDate);
    if (invoice?.invoiceDate) return getDefaultDueDate(invoice.invoiceDate);
    return getDefaultDueDate();
  });

  // Buyer details
  const [buyerName, setBuyerName] = useState(
    invoice?.buyerName ?? "Walk-in Customer",
  );
  const [buyerEmail, setBuyerEmail] = useState(invoice?.buyerEmail ?? "");
  const [buyerPhone, setBuyerPhone] = useState(invoice?.buyerPhone ?? "");
  const [billingAddress, setBillingAddress] = useState(
    invoice?.billingAddress ?? "",
  );
  const [shippingAddress, setShippingAddress] = useState(
    invoice?.shippingAddress ?? "",
  );

  // Warehouse selection
  const [warehouseId, setWarehouseId] = useState<number>(
    invoice?.warehouseId ?? (warehousesList[0]?.id || 1),
  );

  // Status & payment
  const [status, setStatus] = useState<InvoiceStatus>(
    invoice?.status ?? "ISSUED",
  );
  const [paymentStatus, setPaymentStatus] = useState<InvoicePaymentStatus>(
    invoice?.paymentStatus ?? "PAID",
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    invoice?.paymentMethod ?? "BANK_TRANSFER",
  );
  const [shippingCharges, setShippingCharges] = useState(
    invoice?.shippingCharges !== undefined
      ? String(invoice.shippingCharges)
      : "0",
  );
  const [amountPaid, setAmountPaid] = useState(
    invoice?.amountPaid !== undefined ? String(invoice.amountPaid) : "0",
  );
  const [paymentTerms, setPaymentTerms] = useState(
    invoice?.termsAndConditions ?? "Due on Receipt. Standard 30 days.",
  );
  const [notes, setNotes] = useState(invoice?.notes ?? "");

  const initialTax = typeof window !== "undefined" ? getDefaultTaxRate() : 8.25;

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [feedbackMessage, setFeedbackMessage] = useState("");

  const { hasSavedDraft, readDraft, saveDraft, clearDraft } = useFormDraft<any>(
    "sundara_draft_invoice_create",
    !isEdit
  );
  const [draftHydrated, setDraftHydrated] = useState(false);

  // Restore auto-saved localStorage draft on mount in create mode
  useEffect(() => {
    if (isEdit) {
      setDraftHydrated(true);
      return;
    }
    const saved = readDraft();
    if (saved) {
      if (saved.salesChannelId) setSalesChannelId(saved.salesChannelId);
      if (saved.externalOrderId !== undefined) setExternalOrderId(saved.externalOrderId);
      if (saved.invoiceDate) setInvoiceDate(saved.invoiceDate);
      if (saved.dueDate) setDueDate(saved.dueDate);
      if (saved.buyerName) setBuyerName(saved.buyerName);
      if (saved.buyerEmail !== undefined) setBuyerEmail(saved.buyerEmail);
      if (saved.buyerPhone !== undefined) setBuyerPhone(saved.buyerPhone);
      if (saved.billingAddress !== undefined) setBillingAddress(saved.billingAddress);
      if (saved.shippingAddress !== undefined) setShippingAddress(saved.shippingAddress);
      if (saved.warehouseId) setWarehouseId(saved.warehouseId);
      if (saved.status) setStatus(saved.status);
      if (saved.paymentStatus) setPaymentStatus(saved.paymentStatus);
      if (saved.paymentMethod) setPaymentMethod(saved.paymentMethod);
      if (saved.shippingCharges !== undefined) setShippingCharges(saved.shippingCharges);
      if (saved.amountPaid !== undefined) setAmountPaid(saved.amountPaid);
      if (saved.paymentTerms !== undefined) setPaymentTerms(saved.paymentTerms);
      if (saved.notes !== undefined) setNotes(saved.notes);
      if (Array.isArray(saved.items) && saved.items.length > 0) setItems(saved.items);
    }
    setDraftHydrated(true);
  }, [isEdit, readDraft]);

  // Auto-save form changes to localStorage in create mode
  useEffect(() => {
    if (isEdit || !draftHydrated) return;
    saveDraft({
      salesChannelId,
      externalOrderId,
      invoiceDate,
      dueDate,
      buyerName,
      buyerEmail,
      buyerPhone,
      billingAddress,
      shippingAddress,
      warehouseId,
      status,
      paymentStatus,
      paymentMethod,
      shippingCharges,
      amountPaid,
      paymentTerms,
      notes,
      items,
    });
  }, [
    isEdit,
    draftHydrated,
    saveDraft,
    salesChannelId,
    externalOrderId,
    invoiceDate,
    dueDate,
    buyerName,
    buyerEmail,
    buyerPhone,
    billingAddress,
    shippingAddress,
    warehouseId,
    status,
    paymentStatus,
    paymentMethod,
    shippingCharges,
    amountPaid,
    paymentTerms,
    notes,
    items,
  ]);

  const handleDiscardDraft = () => {
    clearDraft();
    setExternalOrderId("");
    setInvoiceDate(getTodayIso());
    setDueDate(getDefaultDueDate());
    setBuyerName("Walk-in Customer");
    setBuyerEmail("");
    setBuyerPhone("");
    setBillingAddress("");
    setShippingAddress("");
    setShippingCharges("0");
    setAmountPaid("0");
    setNotes("");
  };

  // Keep date & header state synchronized if invoice prop updates
  useEffect(() => {
    if (invoice) {
      if (invoice.invoiceDate) {
        setInvoiceDate(formatIsoToInputDate(invoice.invoiceDate));
      }
      if (invoice.dueDate) {
        setDueDate(formatIsoToInputDate(invoice.dueDate));
      } else if (invoice.invoiceDate) {
        setDueDate(getDefaultDueDate(invoice.invoiceDate));
      }
      if (invoice.invoiceNumber) {
        setInvoiceNumber(invoice.invoiceNumber);
      }
      if (invoice.buyerName) {
        setBuyerName(invoice.buyerName);
      }
      if (invoice.buyerEmail !== undefined) {
        setBuyerEmail(invoice.buyerEmail || "");
      }
      if (invoice.buyerPhone !== undefined) {
        setBuyerPhone(invoice.buyerPhone || "");
      }
      if (invoice.billingAddress !== undefined) {
        setBillingAddress(invoice.billingAddress || "");
      }
      if (invoice.shippingAddress !== undefined) {
        setShippingAddress(invoice.shippingAddress || "");
      }
      if (invoice.warehouseId) {
        setWarehouseId(Number(invoice.warehouseId));
      }
      if (invoice.status) {
        setStatus(invoice.status);
      }
      if (invoice.paymentStatus) {
        setPaymentStatus(invoice.paymentStatus);
      }
      if (invoice.paymentMethod) {
        setPaymentMethod(invoice.paymentMethod);
      }
      if (invoice.shippingCharges !== undefined) {
        setShippingCharges(String(invoice.shippingCharges));
      }
      if (invoice.amountPaid !== undefined) {
        setAmountPaid(String(invoice.amountPaid));
      }
      if (invoice.salesChannelId) {
        setSalesChannelId(Number(invoice.salesChannelId));
      }
    }
  }, [invoice]);

  const calculateLineTotal = (
    qty: number,
    price: number,
    disc: number,
    tax: number,
  ) => {
    const base = Math.max(0, qty * price - disc);
    const taxAmt = base * (tax / 100);
    return Math.round((base + taxAmt) * 100) / 100;
  };

  const handleChannelChange = (newChannelId: number) => {
    setSalesChannelId(newChannelId);
    const targetChannel = salesChannelsList.find((c) => c.id === newChannelId);
    if (!targetChannel) return;

    setItems((prevItems) =>
      prevItems.map((item) => {
        const prod = productsList.find((p) => p.id === item.productId);
        if (!prod) return item;
        const newPrice = getProductChannelPrice(prod, targetChannel.name);
        const lineTotal = calculateLineTotal(
          item.quantity,
          newPrice,
          item.discount,
          item.taxRate,
        );
        return {
          ...item,
          unitPrice: newPrice,
          lineTotal,
        };
      })
    );
  };

  const getAvailableStock = (productId: number) => {
    const prod = productsList.find((p) => p.id === productId);
    const currentDbStock = prod ? Number(prod.stock ?? 0) : 0;
    if (mode === "edit" && invoice?.items && Array.isArray(invoice.items)) {
      const originallyInvoicedQty = invoice.items
        .filter((orig: any) => Number(orig.productId) === Number(productId))
        .reduce((sum: number, orig: any) => sum + (Number(orig.quantity) || 0), 0);
      return currentDbStock + originallyInvoicedQty;
    }
    return currentDbStock;
  };

  const handleProductSelect = (index: number, pId: number) => {
    const selectedProd = productsList.find((p) => p.id === Number(pId));
    if (!selectedProd) return;

    const defaultTax = typeof window !== "undefined" ? getDefaultTaxRate() : 8.25;
    const activeChan = salesChannelsList.find((c) => c.id === Number(salesChannelId));
    const actualPrice = getProductChannelPrice(selectedProd, activeChan?.name);
    const actualTax = Number(selectedProd.taxRate ?? defaultTax);
    const maxStock = getAvailableStock(selectedProd.id);

    setItems((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        const initialQty = maxStock > 0 ? Math.min(item.quantity, maxStock) : item.quantity;
        const lineTotal = calculateLineTotal(
          initialQty,
          actualPrice,
          item.discount,
          actualTax,
        );
        return {
          ...item,
          productId: selectedProd.id,
          sku: selectedProd.sku,
          productName: selectedProd.name,
          quantity: initialQty,
          unitPrice: actualPrice,
          taxRate: actualTax,
          lineTotal,
        };
      }),
    );
  };

  const updateItem = (
    index: number,
    field: "quantity" | "unitPrice" | "discount" | "taxRate",
    value: number,
  ) => {
    setItems((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        let finalValue = value;
        if (field === "quantity") {
          const maxStock = getAvailableStock(item.productId);
          if (maxStock > 0 && value > maxStock) {
            finalValue = maxStock;
          }
        }
        const updated = { ...item, [field]: finalValue };
        const lineTotal = calculateLineTotal(
          updated.quantity,
          updated.unitPrice,
          updated.discount,
          updated.taxRate,
        );
        return { ...updated, lineTotal };
      }),
    );
  };

  const addItem = () => {
    const firstProd = productsList[0];
    const defaultTax = typeof window !== "undefined" ? getDefaultTaxRate() : 8.25;
    const activeChan = salesChannelsList.find((c) => c.id === Number(salesChannelId));
    const actualPrice = firstProd ? getProductChannelPrice(firstProd, activeChan?.name) : 0;
    const rate = firstProd ? Number(firstProd.taxRate ?? defaultTax) : defaultTax;

    const newItem: InvoiceLineItem = {
      id: Date.now(),
      productId: firstProd?.id || 0,
      sku: firstProd?.sku || "",
      productName: firstProd?.name || "Select Product",
      quantity: 1,
      unitPrice: actualPrice,
      discount: 0,
      taxRate: rate,
      lineTotal: Math.round(actualPrice * (1 + rate / 100) * 100) / 100,
    };
    setItems((prev) => [...prev, newItem]);
  };

  const removeItem = (index: number) => {
    setItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  // Calculations
  const subtotal = items.reduce(
    (sum, item) => sum + item.quantity * item.unitPrice,
    0,
  );
  const discountTotal = items.reduce((sum, item) => sum + item.discount, 0);
  const taxTotal = items.reduce((sum, item) => {
    const base = Math.max(0, item.quantity * item.unitPrice - item.discount);
    return sum + base * (item.taxRate / 100);
  }, 0);
  const shippingNum = Number(shippingCharges) || 0;
  const grandTotal = Math.round(
    (subtotal - discountTotal + taxTotal + shippingNum) * 100,
  ) / 100;
  const amountPaidNum = Math.max(0, Number(amountPaid) || 0);
  const balanceDue = Math.max(
    0,
    Math.round((grandTotal - amountPaidNum) * 100) / 100,
  );

  // Helper to mark fully paid
  const handleMarkFullPaid = () => {
    setPaymentStatus("PAID");
    setAmountPaid(String(grandTotal));
  };

  // Helper to mark pending
  const handleMarkPending = () => {
    setPaymentStatus("PENDING");
    setAmountPaid("0");
  };

  const handleAmountPaidChange = (newVal: string) => {
    setAmountPaid(newVal);
    const num = parseFloat(newVal) || 0;
    if (num >= grandTotal && grandTotal > 0) {
      setPaymentStatus("PAID");
    } else if (num > 0) {
      setPaymentStatus("PARTIALLY_PAID");
    } else {
      setPaymentStatus("PENDING");
    }
  };

  const validateForm = () => {
    const errs: Record<string, string> = {};
    if (!buyerName.trim()) errs.buyerName = "Buyer name is required.";
    if (mode === "edit" && !invoiceNumber.trim()) {
      errs.invoiceNumber = "Invoice number is required.";
    }
    if (!invoiceDate) errs.invoiceDate = "Invoice date is required.";
    if (items.length === 0) errs.items = "At least one item is required.";

    const invalidItem = items.some((i) => i.quantity <= 0);
    if (invalidItem) errs.items = "All line items must have quantity >= 1.";

    const stockIssue = items.find((i) => {
      const stock = getAvailableStock(i.productId);
      return i.quantity > stock || stock <= 0;
    });
    if (stockIssue) {
      const stock = getAvailableStock(stockIssue.productId);
      if (stock <= 0) {
        errs.items = `"${stockIssue.productName}" is out of stock (0 available). Cannot create invoice.`;
      } else {
        errs.items = `Quantity for "${stockIssue.productName}" exceeds stock. Only ${stock} available in inventory.`;
      }
    }

    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const submitInvoice = async (overrideStatus?: InvoiceStatus) => {
    if (!validateForm()) {
      setFeedbackMessage("");
      return;
    }

    const finalStatus = overrideStatus || status;
    const selectedChannel = salesChannelsList.find((c) => c.id === Number(salesChannelId));
    const selectedWarehouse = warehousesList.find((w) => w.id === Number(warehouseId));

    const payload = {
      ...(mode === "edit" && invoiceNumber.trim() ? { invoiceNumber: invoiceNumber.trim() } : {}),
      invoiceDate,
      dueDate,
      salesChannelId: Number(salesChannelId),
      salesChannelName: selectedChannel?.name || "Direct",
      externalOrderId: externalOrderId.trim(),
      buyerName: buyerName.trim(),
      buyerEmail: buyerEmail.trim(),
      buyerPhone: buyerPhone.trim(),
      billingAddress: billingAddress.trim(),
      shippingAddress: shippingAddress.trim(),
      warehouseId: Number(warehouseId),
      warehouseName: selectedWarehouse?.name || "No Warehouse",
      items,
      subtotal,
      discountTotal,
      taxTotal,
      shippingCharges: shippingNum,
      additionalCharges: 0,
      grandTotal,
      amountPaid: amountPaidNum,
      balanceDue,
      paymentStatus,
      paymentMethod,
      status: finalStatus,
      notes: notes.trim(),
      termsAndConditions: paymentTerms.trim(),
    };

    setIsSubmitting(true);
    try {
      if (isEdit && invoice?.id) {
        const res = await updateInvoiceApi(invoice.id, payload);
        if (res.success) {
          router.push("/invoices");
        } else {
          setFeedbackMessage(res.message || "Failed to update invoice");
        }
      } else {
        const res = await createInvoiceApi(payload);
        if (res.success) {
          clearDraft();
          router.push("/invoices");
        } else {
          setFeedbackMessage(res.message || "Failed to create invoice");
        }
      }
    } catch (err: any) {
      setFeedbackMessage(err?.message || "An error occurred while saving invoice");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    await submitInvoice();
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Top Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <Link
            href="/invoices"
            className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-white text-[var(--muted)] transition hover:bg-[var(--muted-background)]"
            aria-label="Back to invoices"
          >
            <ArrowLeft size={18} />
          </Link>

          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              {isEdit ? "Edit Invoice" : "Create New Invoice"}
            </h1>
            <p className="mt-1 text-sm text-[var(--muted)]">
              {isEdit
                ? `Update draft billing information for ${invoice?.invoiceNumber}.`
                : "Billing workflow supporting Walk-in retail, online marketplaces, and commercial buyers."}
            </p>
          </div>
        </div>
      </div>

      {feedbackMessage && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
        >
          {feedbackMessage}
        </div>
      )}

      <form id="invoice-form" onSubmit={handleSubmit} className="space-y-6">
        {/* Step 1: Sales Source & Warehouse */}
        <section className="rounded-xl border border-[var(--border)] bg-white p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-[var(--border-light)] pb-3">
            <ShoppingCart size={18} className="text-[var(--primary)]" />
            <h2 className="text-sm font-semibold">Step 1: Sales Channel & Origin Warehouse</h2>
          </div>

          <div className="grid gap-5 sm:grid-cols-4">
            <div>
              <label className="mb-1.5 block text-sm font-medium" htmlFor="channel-select">
                Sales Channel
              </label>
              <select
                id="channel-select"
                className="form-input"
                value={salesChannelId}
                onChange={(e) => handleChannelChange(Number(e.target.value))}
              >
                {salesChannelsList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.type})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium" htmlFor="ext-order">
                Order ID / Ref # <span className="text-xs font-normal text-slate-400">(Optional)</span>
              </label>
              <input
                id="ext-order"
                className="form-input font-mono"
                value={externalOrderId}
                onChange={(e) => setExternalOrderId(e.target.value)}
                placeholder="e.g. AMZ-99120 (optional for shop sales)"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium" htmlFor="origin-wh">
                Fulfillment Warehouse
              </label>
              <select
                id="origin-wh"
                className="form-input"
                value={warehouseId}
                onChange={(e) => setWarehouseId(Number(e.target.value))}
              >
                {warehousesList.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.warehouseCode})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium" htmlFor="inv-status">
                Document Status
              </label>
              <select
                id="inv-status"
                className="form-input"
                value={status}
                onChange={(e) => setStatus(e.target.value as InvoiceStatus)}
              >
                <option value="ISSUED">ISSUED (Finalized & stock deducted once)</option>
                <option value="DRAFT">DRAFT (Editable, does not affect stock)</option>
                <option value="CANCELLED">CANCELLED</option>
              </select>
            </div>
          </div>
        </section>

        {/* Step 2: Buyer & Billing Details */}
        <section className="rounded-xl border border-[var(--border)] bg-white p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-[var(--border-light)] pb-3">
            <User size={18} className="text-[var(--primary)]" />
            <h2 className="text-sm font-semibold">Step 2: Buyer & Contact Information</h2>
          </div>

          <div className="grid gap-5 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-sm font-medium" htmlFor="buyer-name">
                Buyer Name <span className="text-[var(--danger)]">*</span>
              </label>
              <input
                id="buyer-name"
                className="form-input"
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                placeholder="Walk-in Customer or Company Name"
                required
              />
              {errors.buyerName && (
                <p className="mt-1 text-xs text-[var(--danger)]">{errors.buyerName}</p>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium" htmlFor="buyer-email">
                Buyer Email
              </label>
              <input
                id="buyer-email"
                type="email"
                className="form-input"
                value={buyerEmail}
                onChange={(e) => setBuyerEmail(e.target.value)}
                placeholder="buyer@example.com"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium" htmlFor="buyer-phone">
                Phone Number
              </label>
              <input
                id="buyer-phone"
                type="tel"
                className="form-input"
                value={buyerPhone}
                onChange={(e) => setBuyerPhone(e.target.value)}
                placeholder="(555) 000-0000"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-sm font-medium" htmlFor="billing-address">
                Billing Address
              </label>
              <input
                id="billing-address"
                className="form-input"
                value={billingAddress}
                onChange={(e) => setBillingAddress(e.target.value)}
                placeholder="Street address, City, State ZIP"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium" htmlFor="shipping-address">
                Shipping Address
              </label>
              <input
                id="shipping-address"
                className="form-input"
                value={shippingAddress}
                onChange={(e) => setShippingAddress(e.target.value)}
                placeholder="Leave blank if same as billing"
              />
            </div>

            {mode === "edit" && (
              <div>
                <label className="mb-1.5 block text-sm font-medium" htmlFor="inv-num">
                  Invoice #
                </label>
                <input
                  id="inv-num"
                  className="form-input font-mono uppercase bg-[var(--muted-background)]/60 cursor-not-allowed font-semibold text-[var(--foreground)]"
                  value={invoiceNumber}
                  readOnly
                  disabled
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-sm font-medium" htmlFor="inv-date">
                Invoice Date <span className="text-[var(--danger)]">*</span>
              </label>
              <input
                id="inv-date"
                type="date"
                className="form-input"
                value={invoiceDate}
                onChange={(e) => setInvoiceDate(e.target.value)}
                required
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium" htmlFor="due-date">
                Due Date <span className="text-[var(--danger)]">*</span>
              </label>
              <input
                id="due-date"
                type="date"
                className="form-input"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                required
              />
            </div>
          </div>
        </section>

        {/* Step 3: Product Line Items */}
        <section className="rounded-xl border border-[var(--border)] bg-white">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 text-[var(--primary)]">
                <Package size={18} />
              </div>
              <div>
                <h2 className="text-sm font-semibold">Step 3: Line Items & Live Catalog Pricing</h2>
                <p className="mt-0.5 text-xs text-[var(--muted)]">
                  Add products from catalog. Stock availability checked against destination warehouse.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={addItem}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--muted-background)]"
            >
              <Plus size={14} /> Add Product
            </button>
          </div>

          <div className="overflow-x-auto p-5">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="border-b border-[var(--border-light)] text-xs uppercase tracking-wide text-[var(--muted)]">
                <tr>
                  <th className="pb-3 font-medium">Product / SKU</th>
                  <th className="pb-3 font-medium w-24">Qty</th>
                  <th className="pb-3 font-medium w-32">Unit Price ($)</th>
                  <th className="pb-3 font-medium w-28">Discount ($)</th>
                  <th className="pb-3 font-medium w-24">Tax (%)</th>
                  <th className="pb-3 text-right font-medium w-32">Line Total</th>
                  <th className="pb-3 text-right font-medium w-12"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-light)]">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-xs text-[var(--muted)]">
                      No line items added yet. Click &quot;+ Add Product&quot; to select items from the live catalog.
                    </td>
                  </tr>
                ) : (
                  items.map((item, index) => (
                  <tr key={item.id}>
                    <td className="py-3 pr-3">
                      <select
                        className="form-input"
                        value={item.productId}
                        onChange={(e) =>
                          handleProductSelect(index, Number(e.target.value))
                        }
                      >
                        {productsList.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.sku}) — Stock: {getAvailableStock(p.id)}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="py-3 pr-3">
                      {(() => {
                        const availableStock = getAvailableStock(item.productId);
                        const isExceeded = item.quantity > availableStock;
                        const isAtMax = availableStock > 0 && item.quantity >= availableStock;
                        const isOutOfStock = availableStock <= 0;

                        return (
                          <div>
                            <input
                              type="number"
                              min="1"
                              max={availableStock > 0 ? availableStock : 1}
                              className={`form-input ${
                                isExceeded || isOutOfStock
                                  ? "border-rose-500 bg-rose-50/50 text-rose-900 focus:border-rose-600 focus:ring-rose-200"
                                  : isAtMax
                                  ? "border-amber-400 bg-amber-50/30"
                                  : ""
                              }`}
                              value={item.quantity}
                              onChange={(e) => {
                                const val = parseInt(e.target.value) || 0;
                                updateItem(
                                  index,
                                  "quantity",
                                  Math.max(1, val),
                                );
                              }}
                            />
                            {isOutOfStock ? (
                              <span className="mt-1 block text-[10px] font-semibold text-rose-600">
                                ⚠️ Out of stock (0 available)
                              </span>
                            ) : isExceeded ? (
                              <span className="mt-1 block text-[10px] font-semibold text-rose-600">
                                ⚠️ Only {availableStock} left in stock!
                              </span>
                            ) : isAtMax ? (
                              <span className="mt-1 block text-[10px] font-semibold text-rose-600">
                                Max stock limit ({availableStock} left)
                              </span>
                            ) : availableStock <= 3 ? (
                              <span className="mt-1 block text-[10px] font-medium text-amber-600">
                                Low stock: {availableStock} left
                              </span>
                            ) : (
                              <span className="mt-1 block text-[10px] text-[var(--muted)]">
                                {availableStock} in stock
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </td>

                    <td className="py-3 pr-3">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="form-input"
                        value={item.unitPrice}
                        onChange={(e) =>
                          updateItem(
                            index,
                            "unitPrice",
                            Math.max(0, parseFloat(e.target.value) || 0),
                          )
                        }
                      />
                    </td>

                    <td className="py-3 pr-3">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="form-input"
                        value={item.discount}
                        onChange={(e) =>
                          updateItem(
                            index,
                            "discount",
                            Math.max(0, parseFloat(e.target.value) || 0),
                          )
                        }
                      />
                    </td>

                    <td className="py-3 pr-3">
                      <input
                        type="number"
                        min="0"
                        step="0.25"
                        className="form-input"
                        value={item.taxRate}
                        onChange={(e) =>
                          updateItem(
                            index,
                            "taxRate",
                            Math.max(0, parseFloat(e.target.value) || 0),
                          )
                        }
                      />
                    </td>

                    <td className="py-3 text-right font-medium">
                      ${item.lineTotal.toLocaleString("en-US", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </td>

                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => removeItem(index)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-red-50 hover:text-[var(--danger)]"
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))
              )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Step 4 & 5: Payment & Totals */}
        <div className="grid gap-6 sm:grid-cols-2">
          <section className="rounded-xl border border-[var(--border)] bg-white p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border-light)] pb-2.5">
              <h2 className="text-sm font-semibold">Step 4: Payment Details & Status</h2>
              <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                Printed on Invoice PDF
              </span>
            </div>

            {/* Document Status & Payment Status */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Invoice Status
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as InvoiceStatus)}
                  className="form-input text-xs"
                >
                  <option value="ISSUED">Issued (Active Billing)</option>
                  <option value="DRAFT">Draft (Under Review)</option>
                  <option value="CANCELLED">Cancelled / Void</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Payment Status
                </label>
                <select
                  value={paymentStatus}
                  onChange={(e) => {
                    const nextSt = e.target.value as InvoicePaymentStatus;
                    setPaymentStatus(nextSt);
                    if (nextSt === "PAID") setAmountPaid(String(grandTotal));
                    if (nextSt === "PENDING") setAmountPaid("0");
                  }}
                  className="form-input text-xs font-medium"
                >
                  <option value="PAID">PAID (Full Settlement)</option>
                  <option value="PARTIALLY_PAID">PARTIALLY PAID</option>
                  <option value="PENDING">PENDING (Unpaid / Credit)</option>
                  <option value="OVERDUE">OVERDUE</option>
                </select>
              </div>
            </div>

            {/* Payment Mode / Method */}
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Payment Method / Received Via
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="form-input text-xs"
              >
                <option value="BANK_TRANSFER">Bank Wire / Transfer (NEFT / IMPS / Wire)</option>
                <option value="CASH">Cash / Storefront Currency</option>
                <option value="CREDIT_CARD">Credit / Debit Card</option>
                <option value="UPI">UPI / Instant QR Payment</option>
                <option value="CHECK">Company / Personal Check</option>
              </select>
            </div>

            {/* Payment Terms Presets & Textarea */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-700" htmlFor="payment-terms">
                  Payment Terms & Conditions
                </label>
                <span className="text-[11px] text-[var(--muted)]">Click preset to populate</span>
              </div>

              {/* Presets Pills */}
              <div className="mb-2 flex flex-wrap gap-1.5">
                {[
                  { label: "Due on Receipt", val: "Due on Receipt. Payment expected immediately upon invoice issuance." },
                  { label: "Net 15", val: "Net 15 Days. Payment is due within 15 calendar days from billing date." },
                  { label: "Net 30", val: "Payment is due within 30 days of invoice date. Bank wire or ACH accepted." },
                  { label: "50% Advance", val: "50% advance deposit received. Balance due upon delivery and inspection." },
                  { label: "Cash on Delivery", val: "Cash on Delivery (COD). Full payment required upon delivery." },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setPaymentTerms(preset.val)}
                    className="rounded-lg border border-[var(--border)] bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700 transition hover:bg-white hover:border-[var(--primary)]"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <textarea
                id="payment-terms"
                rows={3}
                className="h-20 w-full resize-none rounded-xl border border-[var(--border)] bg-white p-2.5 text-xs outline-none transition focus:border-[var(--primary)]"
                value={paymentTerms}
                onChange={(e) => setPaymentTerms(e.target.value)}
                placeholder="Payment due within 30 days..."
              />
            </div>
          </section>

          <section className="rounded-xl border border-[var(--border)] bg-white p-5 space-y-3">
            <h2 className="text-sm font-semibold">Invoice Calculation</h2>

            <div className="flex items-center justify-between text-sm">
              <span className="text-[var(--muted)]">Subtotal</span>
              <span className="font-medium">${subtotal.toFixed(2)}</span>
            </div>

            <div className="flex items-center justify-between text-sm">
              <span className="text-[var(--muted)]">Discounts</span>
              <span className="font-medium text-emerald-700">-${discountTotal.toFixed(2)}</span>
            </div>

            <div className="flex items-center justify-between text-sm">
              <span className="text-[var(--muted)]">Sales Tax</span>
              <span className="font-medium">${taxTotal.toFixed(2)}</span>
            </div>

            <div className="flex items-center justify-between text-sm">
              <span className="text-[var(--muted)]">Shipping / Delivery Fee</span>
              <div className="w-28">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  className="form-input h-8 text-right text-xs"
                  value={shippingCharges}
                  onChange={(e) => setShippingCharges(e.target.value)}
                />
              </div>
            </div>

            <div className="border-t border-[var(--border-light)] pt-3 flex items-center justify-between text-base font-semibold">
              <span>Grand Total</span>
              <span className="text-[var(--primary)]">${grandTotal.toFixed(2)}</span>
            </div>

            <div className="flex items-center justify-between text-sm border-t border-[var(--border-light)] pt-2">
              <div>
                <span className="text-slate-800 font-medium">Amount Collected</span>
                <div className="mt-1 flex gap-1">
                  <button
                    type="button"
                    onClick={handleMarkFullPaid}
                    className="rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    Full Paid
                  </button>
                  <button
                    type="button"
                    onClick={handleMarkPending}
                    className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-200"
                  >
                    Zero / Pending
                  </button>
                </div>
              </div>
              <div className="w-28">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  className="form-input h-8 text-right text-xs"
                  value={amountPaid}
                  onChange={(e) => handleAmountPaidChange(e.target.value)}
                />
              </div>
            </div>

            <div className="flex items-center justify-between text-sm font-medium">
              <span className="text-[var(--muted)]">Balance Remaining</span>
              <span className={balanceDue > 0 ? "text-amber-800" : "text-emerald-800"}>
                ${balanceDue.toFixed(2)}
              </span>
            </div>

            <div className="rounded-lg bg-[var(--muted-background)] p-2.5 text-xs">
              <span className="text-[var(--muted)]">Status: </span>
              <span className="font-semibold text-emerald-900">{paymentStatus}</span>
            </div>
          </section>
        </div>

        {/* Bottom Actions - NO DOWNLOAD BUTTON HERE AS REQUESTED */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-white p-4">
          <div className="text-xs text-[var(--muted)]">
            {!isEdit && "Auto-saved locally on refresh/back"}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/invoices"
              className="inline-flex h-10 items-center justify-center rounded-lg border border-[var(--border)] bg-white px-4 text-sm font-medium transition hover:bg-[var(--muted-background)]"
            >
              Cancel
            </Link>

            {!isEdit && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => submitInvoice("DRAFT")}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-[var(--primary)] bg-emerald-50/70 px-4 text-sm font-medium text-[var(--primary)] transition hover:bg-emerald-100/70 disabled:opacity-50"
              >
                <Save size={15} />
                Save as Draft
              </button>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[var(--primary)] px-5 text-sm font-medium text-white! transition hover:bg-[var(--primary-dark)] disabled:opacity-50"
            >
              <Save size={16} />
              {isSubmitting ? "Saving..." : isEdit ? "Save Changes" : "Save / Finalize Invoice"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
