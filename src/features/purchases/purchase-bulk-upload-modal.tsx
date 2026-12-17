"use client";

import { useEffect, useState } from "react";
import * as XLSX from "xlsx";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  Loader2,
  Upload,
  X,
} from "lucide-react";

import type { Product } from "@/features/products/product.types";
import type { PurchaseStatus } from "@/features/purchases/purchase.types";
import type { Supplier } from "@/features/suppliers/supplier.types";
import type { Warehouse } from "@/features/warehouses/warehouse.types";
import { getProductsApi } from "@/lib/api/product.api";
import { bulkCreatePurchaseApi } from "@/lib/api/purchase.api";
import { getSuppliersApi } from "@/lib/api/supplier.api";
import { getWarehousesApi } from "@/lib/api/warehouse.api";

export const PO_EXCEL_COLUMNS = [
  { key: "sku", header: "SKU *", required: true, defaultVal: "—", note: "Must match an existing Product SKU in catalog" },
  { key: "quantity", header: "Quantity *", required: true, defaultVal: "1", note: "Order quantity (min 1)" },
  { key: "unitCost", header: "Unit Cost", required: false, defaultVal: "Catalog Cost", note: "Purchase cost per unit ($). Uses product Cost Price if blank" },
  { key: "discount", header: "Discount", required: false, defaultVal: "0", note: "Line discount amount ($)" },
  { key: "taxRate", header: "Tax Rate (%)", required: false, defaultVal: "Product Tax", note: "Tax % (0-100). Uses product Tax Rate if blank" },
] as const;

export function downloadPurchaseExcelTemplate(products: Product[]) {
  const wb = XLSX.utils.book_new();

  const sample1 = products[0];
  const sample2 = products[1] || sample1;

  const sampleRows = [
    {
      "SKU *": sample1?.sku || "SF-CH-101",
      "Quantity *": 10,
      "Unit Cost": sample1 ? Number(sample1.costPrice || 0) : 45,
      Discount: 0,
      "Tax Rate (%)": sample1 ? Number(sample1.taxRate ?? 8.25) : 8.25,
    },
    ...(sample2 && sample2.sku !== sample1?.sku
      ? [
          {
            "SKU *": sample2.sku,
            "Quantity *": 5,
            "Unit Cost": Number(sample2.costPrice || 0),
            Discount: 0,
            "Tax Rate (%)": Number(sample2.taxRate ?? 8.25),
          },
        ]
      : []),
  ];

  const wsItems = XLSX.utils.json_to_sheet(sampleRows);
  wsItems["!cols"] = [
    { wch: 18 },
    { wch: 12 },
    { wch: 14 },
    { wch: 12 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, wsItems, "PO Items");

  const guideRows = PO_EXCEL_COLUMNS.map((col, idx) => ({
    "Column #": idx + 1,
    "Column Header": col.header,
    Required: col.required ? "YES" : "NO",
    "Default Value": col.defaultVal,
    Description: col.note,
  }));
  const wsGuide = XLSX.utils.json_to_sheet(guideRows);
  wsGuide["!cols"] = [
    { wch: 10 },
    { wch: 16 },
    { wch: 10 },
    { wch: 16 },
    { wch: 52 },
  ];
  XLSX.utils.book_append_sheet(wb, wsGuide, "Format Guide");

  if (products.length > 0) {
    const catalogRows = products.map((p) => ({
      SKU: p.sku,
      "Product Name": p.name,
      "Current Cost ($)": Number(p.costPrice || 0),
      "Current Stock": p.stock,
      "Tax Rate (%)": Number(p.taxRate ?? 8.25),
    }));
    const wsCatalog = XLSX.utils.json_to_sheet(catalogRows);
    wsCatalog["!cols"] = [
      { wch: 16 },
      { wch: 38 },
      { wch: 16 },
      { wch: 14 },
      { wch: 14 },
    ];
    XLSX.utils.book_append_sheet(wb, wsCatalog, "Catalog SKUs");
  }

  XLSX.writeFile(wb, "Sundara_PO_Bulk_Template.xlsx");
}

function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[\*\(\)%]/g, "").replace(/\s+/g, " ").trim();
}

function getRowField(row: Record<string, any>, aliases: string[]): any {
  for (const key of Object.keys(row)) {
    const norm = normalizeHeader(key);
    if (aliases.includes(norm)) {
      return row[key];
    }
  }
  return undefined;
}

interface ParsedPoRow {
  rowNumber: number;
  sku: string;
  productId?: number;
  productName: string;
  quantity: number;
  unitCost: number;
  discount: number;
  taxRate: number;
  lineTotal: number;
  error?: string;
}

interface PurchaseBulkUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function PurchaseBulkUploadModal({
  isOpen,
  onClose,
  onSuccess,
}: PurchaseBulkUploadModalProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);

  const [supplierId, setSupplierId] = useState<number>(0);
  const [warehouseId, setWarehouseId] = useState<number>(0);
  const [status, setStatus] = useState<PurchaseStatus>("ORDERED");
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState("");
  const [additionalCharges, setAdditionalCharges] = useState("0");

  const [fileName, setFileName] = useState("");
  const [previewRows, setPreviewRows] = useState<ParsedPoRow[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showFormatGuide, setShowFormatGuide] = useState(true);
  const [createdPoNum, setCreatedPoNum] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    Promise.all([
      getProductsApi({ limit: "all" }),
      getSuppliersApi({ limit: "all" }),
      getWarehousesApi({ limit: "all" }),
    ])
      .then(([prodRes, suppRes, whRes]) => {
        if (prodRes.success && prodRes.data) setProducts(prodRes.data);
        if (suppRes.success && suppRes.data && suppRes.data.length > 0) {
          setSuppliers(suppRes.data);
          setSupplierId((prev) => prev || suppRes.data![0].id);
        }
        if (whRes.success && whRes.data && whRes.data.length > 0) {
          setWarehouses(whRes.data);
          setWarehouseId((prev) => prev || whRes.data![0].id);
        }
      })
      .catch(() => {});
  }, [isOpen]);

  const handleClose = () => {
    setFileName("");
    setPreviewRows([]);
    setParseError(null);
    setCreatedPoNum(null);
    onClose();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setParseError(null);
    setCreatedPoNum(null);
    setFileName(file.name);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array" });
      const firstSheet = workbook.SheetNames[0];
      if (!firstSheet) {
        setParseError("Excel file has no sheets.");
        return;
      }

      const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(
        workbook.Sheets[firstSheet],
        { defval: "" }
      );
      if (rawRows.length === 0) {
        setParseError("No data rows found in the uploaded sheet.");
        setPreviewRows([]);
        return;
      }

      const parsed: ParsedPoRow[] = rawRows.map((row, idx) => {
        const rowNumber = idx + 2;
        const sku = String(getRowField(row, ["sku", "product sku", "code"]) ?? "")
          .trim()
          .toUpperCase();
        const qty = Math.floor(
          Number(getRowField(row, ["quantity", "qty"]) || 0)
        );
        const unitCostRaw = getRowField(row, ["unit cost", "cost", "cost price"]);
        const discount = Number(getRowField(row, ["discount"]) || 0);
        const taxRaw = getRowField(row, ["tax rate", "tax", "tax %"]);

        const matchedProd = products.find(
          (p) => p.sku.trim().toUpperCase() === sku
        );

        const unitCost =
          unitCostRaw !== "" && unitCostRaw !== undefined
            ? Number(unitCostRaw)
            : Number(matchedProd?.costPrice || 0);
        const taxRate =
          taxRaw !== "" && taxRaw !== undefined
            ? Number(taxRaw)
            : Number(matchedProd?.taxRate ?? 8.25);

        const base = Math.max(0, qty * unitCost - discount);
        const lineTotal =
          Math.round((base + base * (taxRate / 100)) * 100) / 100;

        let error: string | undefined;
        if (!sku) {
          error = "SKU is required";
        } else if (!matchedProd) {
          error = `SKU '${sku}' not found in Products catalog`;
        } else if (isNaN(qty) || qty < 1) {
          error = "Quantity must be at least 1";
        } else if (isNaN(unitCost) || unitCost < 0) {
          error = "Unit Cost cannot be negative";
        } else if (isNaN(discount) || discount < 0) {
          error = "Discount cannot be negative";
        } else if (isNaN(taxRate) || taxRate < 0 || taxRate > 100) {
          error = "Tax Rate must be 0-100";
        }

        return {
          rowNumber,
          sku,
          productId: matchedProd?.id,
          productName: matchedProd?.name || "Unknown Product",
          quantity: isNaN(qty) ? 0 : qty,
          unitCost: isNaN(unitCost) ? 0 : unitCost,
          discount: isNaN(discount) ? 0 : discount,
          taxRate: isNaN(taxRate) ? 8.25 : taxRate,
          lineTotal: isNaN(lineTotal) ? 0 : lineTotal,
          error,
        };
      });

      setPreviewRows(parsed);
      setShowFormatGuide(false);
    } catch (err: any) {
      setParseError(err?.message || "Failed to parse Excel/CSV file.");
      setPreviewRows([]);
    } finally {
      e.target.value = "";
    }
  };

  const validRows = previewRows.filter((r) => !r.error && r.productId);
  const invalidRows = previewRows.filter((r) => Boolean(r.error));
  const extraNum = Math.max(0, Number(additionalCharges) || 0);
  const itemsTotal = validRows.reduce((s, r) => s + r.lineTotal, 0);
  const estimatedGrandTotal = Math.round((itemsTotal + extraNum) * 100) / 100;

  const handleSubmit = async () => {
    if (validRows.length === 0) return;
    if (!supplierId || !warehouseId) {
      setParseError("Please select both Supplier and Target Warehouse.");
      return;
    }

    setIsSubmitting(true);
    setParseError(null);
    try {
      const res = await bulkCreatePurchaseApi({
        supplierId,
        warehouseId,
        status,
        supplierInvoiceNumber: supplierInvoiceNumber.trim() || undefined,
        additionalCharges: extraNum,
        items: validRows.map((r) => ({
          productId: r.productId,
          sku: r.sku,
          productName: r.productName,
          quantity: r.quantity,
          unitCost: r.unitCost,
          discount: r.discount,
          taxRate: r.taxRate,
          lineTotal: r.lineTotal,
        })),
      });

      if (res.success && res.data) {
        setCreatedPoNum(res.data.purchaseNumber);
        onSuccess();
      } else {
        setParseError(res.message || "Failed to create Purchase Order.");
      }
    } catch (err: any) {
      setParseError(err?.message || "Server error creating Purchase Order.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      onClick={handleClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-light)] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-[var(--primary)]">
              <FileSpreadsheet size={20} />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-[var(--foreground)]">
                Bulk Upload Purchase Order (Excel / CSV)
              </h2>
              <p className="text-xs text-[var(--muted)]">
                Upload 10-30+ SKU line items via Excel and link directly to Supplier & Warehouse.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--muted-background)]"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Header Fields: Supplier, Warehouse, Status, Additional Charges */}
          <div className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--muted-background)]/40 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--foreground)]">
                Supplier *
              </label>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(Number(e.target.value))}
                className="form-input !h-10 text-xs"
              >
                {suppliers.length > 0 ? (
                  suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.companyName}
                    </option>
                  ))
                ) : (
                  <option value={0}>No supplier available</option>
                )}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--foreground)]">
                Target Warehouse *
              </label>
              <select
                value={warehouseId}
                onChange={(e) => setWarehouseId(Number(e.target.value))}
                className="form-input !h-10 text-xs"
              >
                {warehouses.length > 0 ? (
                  warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))
                ) : (
                  <option value={0}>No warehouse available</option>
                )}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--foreground)]">
                PO Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as PurchaseStatus)}
                className="form-input !h-10 text-xs"
              >
                <option value="DRAFT">DRAFT</option>
                <option value="ORDERED">ORDERED</option>
                <option value="RECEIVED">RECEIVED (Auto Stock In)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--foreground)]">
                Freight / Extra Charges ($)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={additionalCharges}
                onChange={(e) => setAdditionalCharges(e.target.value)}
                className="form-input !h-10 text-xs"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[var(--foreground)]">
                Supplier Invoice # (Optional)
              </label>
              <input
                value={supplierInvoiceNumber}
                onChange={(e) => setSupplierInvoiceNumber(e.target.value)}
                placeholder="e.g. SUP-INV-2026-88"
                className="form-input !h-10 text-xs"
              />
            </div>

            <div className="flex items-end">
              <button
                type="button"
                onClick={() => downloadPurchaseExcelTemplate(products)}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[var(--primary)] bg-white px-3 text-xs font-semibold text-[var(--primary)] transition hover:bg-emerald-50"
              >
                <Download size={15} />
                Download PO Format (.xlsx)
              </button>
            </div>

            <div className="flex items-end">
              <label className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-3 text-xs font-semibold text-white transition hover:bg-[var(--primary-dark)]">
                <Upload size={15} />
                <span>{fileName ? "Change Excel File" : "Upload PO Excel"}</span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={handleFileChange}
                />
              </label>
            </div>
          </div>

          {/* Format Guide */}
          <div className="rounded-xl border border-[var(--border)] bg-white">
            <button
              type="button"
              onClick={() => setShowFormatGuide((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold text-[var(--foreground)] hover:bg-[var(--muted-background)]/40"
            >
              <span className="flex items-center gap-2">
                <Info size={15} className="text-[var(--primary)]" />
                Fixed PO Excel Format (5 Columns — SKU auto-links with Products & Tax Rate)
              </span>
              <span className="text-[11px] font-medium text-[var(--primary)]">
                {showFormatGuide ? "Hide Format" : "Show Format"}
              </span>
            </button>

            {showFormatGuide && (
              <div className="border-t border-[var(--border-light)] overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--muted-background)]/60 text-[11px] font-semibold text-[var(--muted)]">
                    <tr>
                      <th className="px-3 py-2">Column Header</th>
                      <th className="px-3 py-2">Required</th>
                      <th className="px-3 py-2">Default</th>
                      <th className="px-3 py-2">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-light)]">
                    {PO_EXCEL_COLUMNS.map((col) => (
                      <tr key={col.key}>
                        <td className="px-3 py-1.5 font-mono font-semibold text-[var(--foreground)]">
                          {col.header}
                        </td>
                        <td className="px-3 py-1.5">
                          {col.required ? (
                            <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                              Required
                            </span>
                          ) : (
                            <span className="text-[11px] text-[var(--muted)]">Optional</span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-[11px] text-slate-600">
                          {col.defaultVal}
                        </td>
                        <td className="px-3 py-1.5 text-[11px] text-[var(--muted)]">
                          {col.note}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {parseError && (
            <div className="flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-medium text-rose-800">
              <AlertCircle size={16} className="shrink-0 text-rose-600" />
              <span>{parseError}</span>
            </div>
          )}

          {createdPoNum && (
            <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-900">
              <CheckCircle2 size={18} className="text-emerald-600" />
              <span>
                Purchase Order <strong>{createdPoNum}</strong> created with {validRows.length} items!
                {status === "RECEIVED" ? " Stock has been added to inventory." : ""}
              </span>
            </div>
          )}

          {/* Preview */}
          {previewRows.length > 0 && !createdPoNum && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
                <span>
                  Preview ({fileName}):{" "}
                  <span className="text-emerald-700">{validRows.length} valid</span>
                  {invalidRows.length > 0 && (
                    <span className="ml-2 text-rose-600">
                      • {invalidRows.length} errors (skipped)
                    </span>
                  )}
                </span>
                <span className="font-mono text-emerald-800">
                  Estimated Grand Total: ${estimatedGrandTotal.toFixed(2)}
                </span>
              </div>

              <div className="max-h-60 overflow-auto rounded-xl border border-[var(--border)]">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[var(--muted-background)] text-[11px] font-semibold text-[var(--muted)]">
                    <tr>
                      <th className="px-3 py-2">Row</th>
                      <th className="px-3 py-2">SKU</th>
                      <th className="px-3 py-2">Product</th>
                      <th className="px-3 py-2 text-right">Qty</th>
                      <th className="px-3 py-2 text-right">Unit Cost</th>
                      <th className="px-3 py-2 text-right">Tax %</th>
                      <th className="px-3 py-2 text-right">Line Total</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-light)]">
                    {previewRows.map((r) => (
                      <tr key={r.rowNumber} className={r.error ? "bg-rose-50/50" : "bg-white"}>
                        <td className="px-3 py-2 font-mono text-[11px]">{r.rowNumber}</td>
                        <td className="px-3 py-2 font-mono font-semibold">{r.sku || "—"}</td>
                        <td className="px-3 py-2 max-w-[200px] truncate">{r.productName}</td>
                        <td className="px-3 py-2 text-right font-mono">{r.quantity}</td>
                        <td className="px-3 py-2 text-right font-mono">${r.unitCost.toFixed(2)}</td>
                        <td className="px-3 py-2 text-right font-mono">{r.taxRate}%</td>
                        <td className="px-3 py-2 text-right font-mono font-semibold">${r.lineTotal.toFixed(2)}</td>
                        <td className="px-3 py-2">
                          {r.error ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-700">
                              <AlertCircle size={12} /> {r.error}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                              <CheckCircle2 size={12} /> Ready
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 border-t border-[var(--border-light)] bg-[var(--muted-background)]/30 px-6 py-4">
          <button
            type="button"
            onClick={handleClose}
            className="h-10 rounded-xl border border-[var(--border)] bg-white px-4 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--muted-background)]"
          >
            {createdPoNum ? "Close" : "Cancel"}
          </button>

          {!createdPoNum && (
            <button
              type="button"
              disabled={validRows.length === 0 || isSubmitting}
              onClick={handleSubmit}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--primary)] px-5 text-xs font-semibold text-white transition hover:bg-[var(--primary-dark)] disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={15} className="animate-spin" />
                  Creating PO...
                </>
              ) : (
                <>
                  <Upload size={15} />
                  Create PO ({validRows.length} Items)
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
