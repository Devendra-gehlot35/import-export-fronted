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

import type { ImportStatus } from "@/features/imports/import.types";
import type { Product } from "@/features/products/product.types";
import type { Supplier } from "@/features/suppliers/supplier.types";
import type { Warehouse } from "@/features/warehouses/warehouse.types";
import { bulkCreateImportApi } from "@/lib/api/import.api";
import { getProductsApi } from "@/lib/api/product.api";
import { getSuppliersApi } from "@/lib/api/supplier.api";
import { getWarehousesApi } from "@/lib/api/warehouse.api";

export const IMPORT_EXCEL_COLUMNS = [
  { key: "sku", header: "SKU *", required: true, defaultVal: "—", note: "Must match an existing Product SKU in catalog" },
  { key: "quantity", header: "Quantity *", required: true, defaultVal: "1", note: "Container / shipment quantity (min 1)" },
  { key: "purchaseUnitCost", header: "Unit Purchase Cost", required: false, defaultVal: "Catalog Cost", note: "FOB unit cost ($). Uses product Cost Price if blank" },
] as const;

export function downloadImportExcelTemplate(products: Product[]) {
  const wb = XLSX.utils.book_new();

  const sample1 = products[0];
  const sample2 = products[1] || sample1;

  const sampleRows = [
    {
      "SKU *": sample1?.sku || "SF-CH-101",
      "Quantity *": 20,
      "Unit Purchase Cost": sample1 ? Number(sample1.costPrice || 0) : 45,
    },
    ...(sample2 && sample2.sku !== sample1?.sku
      ? [
          {
            "SKU *": sample2.sku,
            "Quantity *": 10,
            "Unit Purchase Cost": Number(sample2.costPrice || 0),
          },
        ]
      : []),
  ];

  const wsItems = XLSX.utils.json_to_sheet(sampleRows);
  wsItems["!cols"] = [{ wch: 18 }, { wch: 12 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, wsItems, "Import Items");

  const guideRows = IMPORT_EXCEL_COLUMNS.map((col, idx) => ({
    "Column #": idx + 1,
    "Column Header": col.header,
    Required: col.required ? "YES" : "NO",
    "Default Value": col.defaultVal,
    Description: col.note,
  }));
  const wsGuide = XLSX.utils.json_to_sheet(guideRows);
  wsGuide["!cols"] = [
    { wch: 10 },
    { wch: 20 },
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
    }));
    const wsCatalog = XLSX.utils.json_to_sheet(catalogRows);
    wsCatalog["!cols"] = [{ wch: 16 }, { wch: 38 }, { wch: 16 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, wsCatalog, "Catalog SKUs");
  }

  XLSX.writeFile(wb, "Sundara_Import_Bulk_Template.xlsx");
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

interface ParsedImportRow {
  rowNumber: number;
  sku: string;
  productId?: number;
  productName: string;
  quantity: number;
  purchaseUnitCost: number;
  purchaseTotalCost: number;
  error?: string;
}

interface ImportBulkUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function ImportBulkUploadModal({
  isOpen,
  onClose,
  onSuccess,
}: ImportBulkUploadModalProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);

  const [supplierId, setSupplierId] = useState<number>(0);
  const [warehouseId, setWarehouseId] = useState<number>(1);
  const [status, setStatus] = useState<ImportStatus>("DRAFT");
  const [shipmentReference, setShipmentReference] = useState("");
  const [freightAmount, setFreightAmount] = useState("0");
  const [allocationMethod, setAllocationMethod] = useState<"BY_VALUE" | "BY_QUANTITY" | "EQUAL">("BY_VALUE");

  const [fileName, setFileName] = useState("");
  const [previewRows, setPreviewRows] = useState<ParsedImportRow[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showFormatGuide, setShowFormatGuide] = useState(true);
  const [createdImportNum, setCreatedImportNum] = useState<string | null>(null);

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
    setCreatedImportNum(null);
    onClose();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setParseError(null);
    setCreatedImportNum(null);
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

      const parsed: ParsedImportRow[] = rawRows.map((row, idx) => {
        const rowNumber = idx + 2;
        const sku = String(getRowField(row, ["sku", "product sku", "code"]) ?? "")
          .trim()
          .toUpperCase();
        const qty = Math.floor(
          Number(getRowField(row, ["quantity", "qty"]) || 0)
        );
        const costRaw = getRowField(row, [
          "unit purchase cost",
          "purchase unit cost",
          "unit cost",
          "cost",
        ]);

        const matchedProd = products.find(
          (p) => p.sku.trim().toUpperCase() === sku
        );

        const purchaseUnitCost =
          costRaw !== "" && costRaw !== undefined
            ? Number(costRaw)
            : Number(matchedProd?.costPrice || 0);
        const purchaseTotalCost =
          Math.round(qty * purchaseUnitCost * 100) / 100;

        let error: string | undefined;
        if (!sku) {
          error = "SKU is required";
        } else if (!matchedProd) {
          error = `SKU '${sku}' not found in Products catalog`;
        } else if (isNaN(qty) || qty < 1) {
          error = "Quantity must be at least 1";
        } else if (isNaN(purchaseUnitCost) || purchaseUnitCost < 0) {
          error = "Unit Purchase Cost cannot be negative";
        }

        return {
          rowNumber,
          sku,
          productId: matchedProd?.id,
          productName: matchedProd?.name || "Unknown Product",
          quantity: isNaN(qty) ? 0 : qty,
          purchaseUnitCost: isNaN(purchaseUnitCost) ? 0 : purchaseUnitCost,
          purchaseTotalCost: isNaN(purchaseTotalCost) ? 0 : purchaseTotalCost,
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
  const extraNum = Math.max(0, Number(freightAmount) || 0);
  const baseTotal = validRows.reduce((s, r) => s + r.purchaseTotalCost, 0);
  const estimatedLandedTotal = Math.round((baseTotal + extraNum) * 100) / 100;

  const handleSubmit = async () => {
    if (validRows.length === 0) return;

    setIsSubmitting(true);
    setParseError(null);
    try {
      const expenseHeads =
        extraNum > 0
          ? [
              {
                id: 1,
                type: "FREIGHT",
                description: "Freight & Customs Charges",
                amount: extraNum,
                allocationMethod,
              },
            ]
          : [];

      const res = await bulkCreateImportApi({
        supplierId: supplierId || null,
        warehouseId: warehouseId || 1,
        shipmentReference: shipmentReference.trim() || null,
        status,
        items: validRows.map((r) => ({
          productId: r.productId,
          sku: r.sku,
          productName: r.productName,
          quantity: r.quantity,
          purchaseUnitCost: r.purchaseUnitCost,
          purchaseTotalCost: r.purchaseTotalCost,
        })),
        expenseHeads,
      });

      if (res.success && res.data) {
        setCreatedImportNum(res.data.importNumber);
        onSuccess();
      } else {
        setParseError(res.message || "Failed to create Import Shipment.");
      }
    } catch (err: any) {
      setParseError(err?.message || "Server error creating Import Shipment.");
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
                Bulk Upload Import Shipment (Excel / CSV)
              </h2>
              <p className="text-xs text-[var(--muted)]">
                Upload 10-30+ container SKUs via Excel, allocate Freight/Customs, and calculate Landed Costs automatically.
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
          {/* Shipment Header Settings */}
          <div className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--muted-background)]/40 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--foreground)]">
                Supplier / Exporter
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
                Destination Warehouse *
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
                Shipment Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ImportStatus)}
                className="form-input !h-10 text-xs"
              >
                <option value="DRAFT">DRAFT</option>
                <option value="PROCESSING">PROCESSING</option>
                <option value="COMPLETED">COMPLETED (Stock In + Sync Cost)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--foreground)]">
                BOL / Container Ref (Optional)
              </label>
              <input
                value={shipmentReference}
                onChange={(e) => setShipmentReference(e.target.value)}
                placeholder="e.g. BOL-MSC-99201"
                className="form-input !h-10 text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--foreground)]">
                Freight & Customs Expense ($)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={freightAmount}
                onChange={(e) => setFreightAmount(e.target.value)}
                className="form-input !h-10 text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--foreground)]">
                Expense Allocation Method
              </label>
              <select
                value={allocationMethod}
                onChange={(e) =>
                  setAllocationMethod(
                    e.target.value as "BY_VALUE" | "BY_QUANTITY" | "EQUAL"
                  )
                }
                className="form-input !h-10 text-xs"
              >
                <option value="BY_VALUE">By Item Value</option>
                <option value="BY_QUANTITY">By Quantity</option>
                <option value="EQUAL">Equal Split</option>
              </select>
            </div>

            <div className="flex items-end">
              <button
                type="button"
                onClick={() => downloadImportExcelTemplate(products)}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[var(--primary)] bg-white px-3 text-xs font-semibold text-[var(--primary)] transition hover:bg-emerald-50"
              >
                <Download size={15} />
                Download Import Format
              </button>
            </div>

            <div className="flex items-end">
              <label className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-3 text-xs font-semibold text-white transition hover:bg-[var(--primary-dark)]">
                <Upload size={15} />
                <span>{fileName ? "Change Excel File" : "Upload Import Excel"}</span>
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
                Fixed Import Excel Format (3 Columns — Auto-allocates Landed Cost across all SKUs)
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
                    {IMPORT_EXCEL_COLUMNS.map((col) => (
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

          {createdImportNum && (
            <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-900">
              <CheckCircle2 size={18} className="text-emerald-600" />
              <span>
                Import Shipment <strong>{createdImportNum}</strong> created with {validRows.length} items!
                {status === "COMPLETED"
                  ? " Stock added & Landed Unit Cost synced to Products."
                  : ""}
              </span>
            </div>
          )}

          {/* Preview */}
          {previewRows.length > 0 && !createdImportNum && (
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
                  FOB: ${baseTotal.toFixed(2)} + Expenses: ${extraNum.toFixed(2)} = Landed: ${estimatedLandedTotal.toFixed(2)}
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
                      <th className="px-3 py-2 text-right">Unit FOB Cost</th>
                      <th className="px-3 py-2 text-right">Base Total</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-light)]">
                    {previewRows.map((r) => (
                      <tr key={r.rowNumber} className={r.error ? "bg-rose-50/50" : "bg-white"}>
                        <td className="px-3 py-2 font-mono text-[11px]">{r.rowNumber}</td>
                        <td className="px-3 py-2 font-mono font-semibold">{r.sku || "—"}</td>
                        <td className="px-3 py-2 max-w-[240px] truncate">{r.productName}</td>
                        <td className="px-3 py-2 text-right font-mono">{r.quantity}</td>
                        <td className="px-3 py-2 text-right font-mono">${r.purchaseUnitCost.toFixed(2)}</td>
                        <td className="px-3 py-2 text-right font-mono font-semibold">${r.purchaseTotalCost.toFixed(2)}</td>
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
            {createdImportNum ? "Close" : "Cancel"}
          </button>

          {!createdImportNum && (
            <button
              type="button"
              disabled={validRows.length === 0 || isSubmitting}
              onClick={handleSubmit}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--primary)] px-5 text-xs font-semibold text-white transition hover:bg-[var(--primary-dark)] disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={15} className="animate-spin" />
                  Creating Import...
                </>
              ) : (
                <>
                  <Upload size={15} />
                  Create Import ({validRows.length} Items)
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
