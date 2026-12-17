/**
 * Formats an ISO string, date string, or Date object into a readable date format like "Nov 12, 2026"
 */
export function formatDate(
  dateVal?: string | Date | null,
  options?: Intl.DateTimeFormatOptions
): string {
  if (!dateVal) return "-";
  try {
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return String(dateVal);
    return d.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      ...options,
    });
  } catch {
    return String(dateVal || "-");
  }
}

/**
 * Formats a date into a strict YYYY-MM-DD string for HTML date inputs
 */
export function formatIsoToInputDate(dateVal?: any): string {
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
}

