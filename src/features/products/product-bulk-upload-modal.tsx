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

import type { Category } from "@/features/categories/category.types";
import type { Warehouse } from "@/features/warehouses/warehouse.types";
import {
  bulkCreateProductsApi,
  type BulkCreateProductsResult,
  type BulkProductItemPayload,
} from "@/lib/api/product.api";
import { getWarehousesApi } from "@/lib/api/warehouse.api";

interface ParsedPreviewRow {
  rowNumber: number;
  payload: BulkProductItemPayload;
  categoryMatched: boolean;
  error?: string;
}

interface ProductBulkUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  onSuccess: () => void;
}

export const PRODUCT_EXCEL_COLUMNS = [
  { key: "name", header: "Product Name *", required: true, defaultVal: "—", note: "Min 2 characters (e.g. Mango Wood Chair)" },
  { key: "sku", header: "SKU *", required: true, defaultVal: "—", note: "Unique product code (e.g. MW-CH-01)" },
  { key: "categoryCode", header: "Category Code", required: false, defaultVal: "Uncategorized", note: "Existing Category Code (e.g. LIV-01) from Available Categories sheet" },
  { key: "uom", header: "UOM", required: false, defaultVal: "PCS", note: "Unit of measure (PCS, SET, BOX)" },
  { key: "costPrice", header: "Cost Price", required: false, defaultVal: "0", note: "Purchase cost per unit ($)" },
  { key: "sellingPrice", header: "Selling Price *", required: true, defaultVal: "0", note: "Base selling price ($)" },
  { key: "stock", header: "Current Stock", required: false, defaultVal: "0", note: "Opening stock quantity (integer)" },
  { key: "reorderLevel", header: "Reorder Level", required: false, defaultVal: "10", note: "Low stock alert threshold" },
  { key: "taxRate", header: "Tax Rate (%)", required: false, defaultVal: "8.25", note: "Sales tax percentage (0 - 100)" },
  { key: "status", header: "Status", required: false, defaultVal: "ACTIVE", note: "ACTIVE or INACTIVE" },
  { key: "salesChannels", header: "Sales Channels", required: false, defaultVal: "Empty", note: "Channel or Channel:Price (e.g. Website:120, Etsy:145)" },
  { key: "imageUrl", header: "Image URL", required: false, defaultVal: "Empty", note: "Optional direct image URL" },
] as const;

export function downloadProductExcelTemplate(categories: Category[]) {
  const wb = XLSX.utils.book_new();

  const sampleCatCode1 = categories[0]?.code || "LIV-01";
  const sampleCatCode2 = categories[1]?.code || sampleCatCode1;

  // Sheet 1: Products template with exact headers + 2 sample rows
  const sampleRows = [
    {
      "Product Name *": "Handcrafted Mango Wood Dining Chair",
      "SKU *": "SF-CH-101",
      "Category Code": sampleCatCode1,
      UOM: "PCS",
      "Cost Price": 45,
      "Selling Price *": 120,
      "Current Stock": 15,
      "Reorder Level": 5,
      "Tax Rate (%)": 8.25,
      Status: "ACTIVE",
      "Sales Channels": "Website:120, Etsy:145",
      "Image URL": "",
    },
    {
      "Product Name *": "Solid Oak Coffee Table",
      "SKU *": "SF-TB-102",
      "Category Code": sampleCatCode2,
      UOM: "PCS",
      "Cost Price": 110,
      "Selling Price *": 299,
      "Current Stock": 8,
      "Reorder Level": 3,
      "Tax Rate (%)": 8.25,
      Status: "ACTIVE",
      "Sales Channels": "Website:299, Wayfair:325",
      "Image URL": "",
    },
  ];

  const wsProducts = XLSX.utils.json_to_sheet(sampleRows);
  wsProducts["!cols"] = [
    { wch: 36 },
    { wch: 15 },
    { wch: 18 },
    { wch: 8 },
    { wch: 12 },
    { wch: 15 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 10 },
    { wch: 24 },
    { wch: 28 },
  ];
  XLSX.utils.book_append_sheet(wb, wsProducts, "Products");

  // Sheet 2: Format Guide & Available Categories
  const guideRows = PRODUCT_EXCEL_COLUMNS.map((col, idx) => ({
    "Column #": idx + 1,
    "Column Header": col.header,
    Required: col.required ? "YES" : "NO",
    "Default Value": col.defaultVal,
    Description: col.note,
  }));
  const wsGuide = XLSX.utils.json_to_sheet(guideRows);
  wsGuide["!cols"] = [
    { wch: 10 },
    { wch: 18 },
    { wch: 10 },
    { wch: 15 },
    { wch: 45 },
  ];
  XLSX.utils.book_append_sheet(wb, wsGuide, "Format Guide");

  if (categories.length > 0) {
    const catRows = categories.map((c) => ({
      "Category Code": c.code,
      "Category Name": c.name,
      Status: c.status,
    }));
    const wsCats = XLSX.utils.json_to_sheet(catRows);
    wsCats["!cols"] = [{ wch: 18 }, { wch: 28 }, { wch: 12 }];
    XLSX.utils.book_append_sheet(wb, wsCats, "Available Categories");
  }

  XLSX.writeFile(wb, "Sundara_Products_Bulk_Template.xlsx");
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

export function ProductBulkUploadModal({
  isOpen,
  onClose,
  categories,
  onSuccess,
}: ProductBulkUploadModalProps) {
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<number>(1);
  const [fileName, setFileName] = useState<string>("");
  const [previewRows, setPreviewRows] = useState<ParsedPreviewRow[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState<BulkCreateProductsResult | null>(null);
  const [showFormatGuide, setShowFormatGuide] = useState(true);

  useEffect(() => {
    if (!isOpen) return;
    getWarehousesApi({ limit: "all" })
      .then((res) => {
        if (res.success && res.data && res.data.length > 0) {
          setWarehouses(res.data);
          setSelectedWarehouseId(res.data[0].id);
        }
      })
      .catch(() => {});
  }, [isOpen]);

  const resetState = () => {
    setFileName("");
    setPreviewRows([]);
    setParseError(null);
    setUploadResult(null);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setParseError(null);
    setUploadResult(null);
    setFileName(file.name);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array" });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        setParseError("Excel file has no sheets.");
        return;
      }

      const sheet = workbook.Sheets[firstSheetName];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, {
        defval: "",
      });

      if (rawRows.length === 0) {
        setParseError("No data rows found in the uploaded sheet.");
        setPreviewRows([]);
        return;
      }

      const seenSkus = new Set<string>();
      const parsed: ParsedPreviewRow[] = rawRows.map((row, idx) => {
        const rowNumber = idx + 2;
        const name = String(getRowField(row, ["product name", "name", "product"]) ?? "").trim();
        const sku = String(getRowField(row, ["sku", "product sku", "code"]) ?? "")
          .trim()
          .toUpperCase();
        const categoryRaw = String(
          getRowField(row, ["category code", "cat code", "category", "category name"]) ?? ""
        ).trim();
        const uom = String(getRowField(row, ["uom", "unit"]) ?? "PCS")
          .trim()
          .toUpperCase() || "PCS";
        const costPrice = Number(getRowField(row, ["cost price", "cost", "purchase price"]) || 0);
        const sellingPrice = Number(getRowField(row, ["selling price", "sell price", "price"]) || 0);
        const stock = Math.floor(Number(getRowField(row, ["current stock", "stock", "qty", "quantity"]) || 0));
        const reorderRaw = getRowField(row, ["reorder level", "reorder", "min stock"]);
        const reorderLevel =
          reorderRaw !== "" && reorderRaw !== undefined
            ? Math.floor(Number(reorderRaw))
            : 10;
        const taxRaw = getRowField(row, ["tax rate", "tax", "tax %"]);
        const taxRate =
          taxRaw !== "" && taxRaw !== undefined ? Number(taxRaw) : 8.25;
        const statusRaw = String(getRowField(row, ["status"]) ?? "ACTIVE")
          .trim()
          .toUpperCase();
        const status: "ACTIVE" | "INACTIVE" =
          statusRaw === "INACTIVE" ? "INACTIVE" : "ACTIVE";
        const channelsRaw = String(getRowField(row, ["sales channels", "channels", "platforms"]) ?? "").trim();
        const imageUrl = String(getRowField(row, ["image url", "image", "photo url"]) ?? "").trim() || null;

        const salesChannels = channelsRaw
          ? channelsRaw
              .split(",")
              .map((ch) => ch.trim())
              .filter(Boolean)
              .map((entry) => {
                const colonIdx = entry.indexOf(":");
                if (colonIdx > 0) {
                  const platform = entry.slice(0, colonIdx).trim();
                  const parsedChannelPrice = Number(entry.slice(colonIdx + 1).trim());
                  return {
                    platform,
                    sku,
                    sellingPrice:
                      !isNaN(parsedChannelPrice) && parsedChannelPrice >= 0
                        ? parsedChannelPrice
                        : isNaN(sellingPrice)
                        ? 0
                        : sellingPrice,
                    status: "ACTIVE",
                  };
                }
                return {
                  platform: entry,
                  sku,
                  sellingPrice: isNaN(sellingPrice) ? 0 : sellingPrice,
                  status: "ACTIVE",
                };
              })
          : [];

        const matchedCat = categoryRaw
          ? categories.find(
              (c) => c.code.toLowerCase() === categoryRaw.toLowerCase()
            ) ||
            categories.find(
              (c) => c.name.toLowerCase() === categoryRaw.toLowerCase()
            )
          : undefined;

        let error: string | undefined;
        if (name.length < 2) {
          error = "Product Name must be at least 2 characters";
        } else if (sku.length < 2) {
          error = "SKU must be at least 2 characters";
        } else if (seenSkus.has(sku)) {
          error = `Duplicate SKU '${sku}' in this Excel file`;
        } else if (isNaN(costPrice) || costPrice < 0) {
          error = "Cost Price cannot be negative";
        } else if (isNaN(sellingPrice) || sellingPrice < 0) {
          error = "Selling Price cannot be negative";
        } else if (isNaN(stock) || stock < 0) {
          error = "Stock cannot be negative";
        } else if (isNaN(reorderLevel) || reorderLevel < 0) {
          error = "Reorder Level cannot be negative";
        } else if (isNaN(taxRate) || taxRate < 0 || taxRate > 100) {
          error = "Tax Rate must be between 0 and 100";
        }

        if (sku) seenSkus.add(sku);

        return {
          rowNumber,
          categoryMatched: !categoryRaw || Boolean(matchedCat),
          error,
          payload: {
            name,
            sku,
            categoryId: matchedCat?.id ?? null,
            categoryCode: categoryRaw || null,
            categoryName: matchedCat?.name ?? (categoryRaw || null),
            uom,
            costPrice: isNaN(costPrice) ? 0 : costPrice,
            sellingPrice: isNaN(sellingPrice) ? 0 : sellingPrice,
            stock: isNaN(stock) ? 0 : stock,
            reorderLevel: isNaN(reorderLevel) ? 10 : reorderLevel,
            taxRate: isNaN(taxRate) ? 8.25 : taxRate,
            status,
            imageUrl,
            salesChannels,
          },
        };
      });

      setPreviewRows(parsed);
      setShowFormatGuide(false);
    } catch (err: any) {
      setParseError(err?.message || "Failed to read Excel/CSV file.");
      setPreviewRows([]);
    } finally {
      e.target.value = "";
    }
  };

  const validRows = previewRows.filter((r) => !r.error);
  const invalidRows = previewRows.filter((r) => Boolean(r.error));

  const handleBulkUpload = async () => {
    if (validRows.length === 0) return;

    setIsUploading(true);
    setParseError(null);
    try {
      const res = await bulkCreateProductsApi({
        warehouseId: selectedWarehouseId,
        products: validRows.map((r) => r.payload),
      });

      if (res.success && res.data) {
        setUploadResult(res.data);
        if (res.data.createdCount > 0) {
          onSuccess();
        }
      } else {
        setParseError(res.message || "Bulk upload failed.");
      }
    } catch (err: any) {
      setParseError(err?.message || "Server error while uploading products.");
    } finally {
      setIsUploading(false);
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
                Bulk Upload Products (Excel / CSV)
              </h2>
              <p className="text-xs text-[var(--muted)]">
                Download the fixed Excel format, fill product details (Tax, Reorder Level, Stock), and upload in one click.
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
          {/* Top Action Bar: Download Format + Warehouse Select + Upload File */}
          <div className="grid gap-4 rounded-xl border border-[var(--border)] bg-[var(--muted-background)]/40 p-4 md:grid-cols-3 md:items-end">
            <div>
              <p className="mb-1.5 text-xs font-semibold text-[var(--foreground)]">
                1. Download Fixed Format
              </p>
              <button
                type="button"
                onClick={() => downloadProductExcelTemplate(categories)}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[var(--primary)] bg-white px-4 text-xs font-semibold text-[var(--primary)] transition hover:bg-emerald-50"
              >
                <Download size={15} />
                Download Excel Format (.xlsx)
              </button>
            </div>

            <div>
              <label
                htmlFor="bulk-warehouse-select"
                className="mb-1.5 block text-xs font-semibold text-[var(--foreground)]"
              >
                2. Link Opening Stock to Warehouse
              </label>
              <select
                id="bulk-warehouse-select"
                value={selectedWarehouseId}
                onChange={(e) => setSelectedWarehouseId(Number(e.target.value))}
                className="form-input !h-10 text-xs"
              >
                {warehouses.length > 0 ? (
                  warehouses.map((wh) => (
                    <option key={wh.id} value={wh.id}>
                      {wh.name} ({wh.warehouseCode})
                    </option>
                  ))
                ) : (
                  <option value={0}>No warehouse available</option>
                )}
              </select>
            </div>

            <div>
              <p className="mb-1.5 text-xs font-semibold text-[var(--foreground)]">
                3. Select Filled Excel / CSV File
              </p>
              <label className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-4 text-xs font-semibold text-white transition hover:bg-[var(--primary-dark)]">
                <Upload size={15} />
                <span>{fileName ? "Choose Another File" : "Upload Excel / CSV"}</span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={handleFileChange}
                />
              </label>
            </div>
          </div>

          {/* Toggle Format Guide */}
          <div className="rounded-xl border border-[var(--border)] bg-white">
            <button
              type="button"
              onClick={() => setShowFormatGuide((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold text-[var(--foreground)] hover:bg-[var(--muted-background)]/40"
            >
              <span className="flex items-center gap-2">
                <Info size={15} className="text-[var(--primary)]" />
                Fixed Excel Format Columns Guide (12 Columns — Tax Rate, Reorder Level & Stock included)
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
                      <th className="px-3 py-2">Notes / Format</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-light)]">
                    {PRODUCT_EXCEL_COLUMNS.map((col) => (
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
                <div className="border-t border-[var(--border-light)] bg-amber-50/50 px-4 py-2 text-[11px] text-amber-800">
                  Note: Product images can be uploaded individually from the Products table after bulk import, or you can paste an external image link in the <strong>Image URL</strong> column.
                </div>
              </div>
            )}
          </div>

          {parseError && (
            <div className="flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-medium text-rose-800">
              <AlertCircle size={16} className="shrink-0 text-rose-600" />
              <span>{parseError}</span>
            </div>
          )}

          {/* Upload Result Banner */}
          {uploadResult && (
            <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
                <CheckCircle2 size={18} className="text-emerald-600" />
                <span>
                  Import Complete: {uploadResult.createdCount} product(s) added
                  {uploadResult.skippedCount > 0
                    ? `, ${uploadResult.skippedCount} skipped`
                    : ""}{" "}
                  (Stock linked to {uploadResult.warehouseName}).
                </span>
              </div>

              {uploadResult.errors.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-white p-3 text-xs">
                  <p className="mb-1.5 font-semibold text-amber-800">
                    Skipped Rows:
                  </p>
                  <ul className="space-y-1 text-slate-700">
                    {uploadResult.errors.map((err, i) => (
                      <li key={i}>
                        <strong>Row {err.row} ({err.sku}):</strong> {err.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Preview Table */}
          {previewRows.length > 0 && !uploadResult && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[var(--foreground)]">
                  Preview ({fileName}):{" "}
                  <span className="text-emerald-700">{validRows.length} valid</span>
                  {invalidRows.length > 0 && (
                    <span className="ml-2 text-rose-600">
                      • {invalidRows.length} with errors (will be skipped)
                    </span>
                  )}
                </p>
              </div>

              <div className="max-h-64 overflow-auto rounded-xl border border-[var(--border)]">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[var(--muted-background)] text-[11px] font-semibold text-[var(--muted)]">
                    <tr>
                      <th className="px-3 py-2">Row</th>
                      <th className="px-3 py-2">Product Name</th>
                      <th className="px-3 py-2">SKU</th>
                      <th className="px-3 py-2">Category Code</th>
                      <th className="px-3 py-2 text-right">Cost</th>
                      <th className="px-3 py-2 text-right">Sell</th>
                      <th className="px-3 py-2 text-right">Stock</th>
                      <th className="px-3 py-2 text-right">Reorder</th>
                      <th className="px-3 py-2 text-right">Tax %</th>
                      <th className="px-3 py-2">Validation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-light)]">
                    {previewRows.map((r) => (
                      <tr
                        key={r.rowNumber}
                        className={r.error ? "bg-rose-50/50" : "bg-white"}
                      >
                        <td className="px-3 py-2 font-mono text-[11px] text-[var(--muted)]">
                          {r.rowNumber}
                        </td>
                        <td className="px-3 py-2 font-medium text-[var(--foreground)]">
                          {r.payload.name || "—"}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px]">
                          {r.payload.sku || "—"}
                        </td>
                        <td className="px-3 py-2 text-[11px]">
                          {r.payload.categoryName ? (
                            <span
                              className={
                                r.categoryMatched
                                  ? "text-emerald-700"
                                  : "text-amber-700"
                              }
                              title={
                                r.categoryMatched
                                  ? "Matched existing category"
                                  : "Category not found (will be saved as Uncategorized)"
                              }
                            >
                              {r.payload.categoryName}
                              {!r.categoryMatched && " (unmatched)"}
                            </span>
                          ) : (
                            <span className="text-[var(--muted)]">Uncategorized</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          ${Number(r.payload.costPrice || 0).toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold">
                          ${Number(r.payload.sellingPrice || 0).toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {r.payload.stock}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {r.payload.reorderLevel}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {r.payload.taxRate}%
                        </td>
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
            {uploadResult ? "Close" : "Cancel"}
          </button>

          {!uploadResult && (
            <button
              type="button"
              disabled={validRows.length === 0 || isUploading}
              onClick={handleBulkUpload}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--primary)] px-5 text-xs font-semibold text-white transition hover:bg-[var(--primary-dark)] disabled:opacity-50"
            >
              {isUploading ? (
                <>
                  <Loader2 size={15} className="animate-spin" />
                  Uploading...
                </>
              ) : (
                <>
                  <Upload size={15} />
                  Upload {validRows.length} Valid Product{validRows.length === 1 ? "" : "s"}
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
