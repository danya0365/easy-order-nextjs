/**
 * Print page-count estimation from uploaded files (pure, no I/O).
 *
 * - Images → 1 page each.
 * - PDFs → count `/Type /Page` objects (excluding `/Pages`), falling back to
 *   the largest `/Count N` in the page tree. Compressed object streams may not
 *   expose page objects as plain text — callers then ask the customer/staff to
 *   confirm the page count.
 * - Office documents (doc/docx/xls/xlsx/ppt/pptx) → unknown (manual entry).
 */

export type PrintPageEstimateSource = "image" | "pdf" | "unknown";

export interface PrintPageEstimate {
  pageCount: number;
  manualRequired: boolean;
  unknownFiles: number;
}

export interface PrintFileEstimate {
  pages: number | null;
  source: PrintPageEstimateSource;
}

const IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/heic",
]);

function normalizeContentType(contentType: string): string {
  return contentType.split(";")[0]?.trim().toLowerCase() ?? "";
}

export function isImagePrintContentType(contentType: string): boolean {
  return IMAGE_TYPES.has(normalizeContentType(contentType));
}

export function isPdfPrintContentType(contentType: string): boolean {
  return normalizeContentType(contentType) === "application/pdf";
}

const WS = new Set([0x20, 0x09, 0x0a, 0x0d, 0x0c, 0x00]);
const TYPE_SLASH = 0x2f; // "/"

function isWordByte(b: number): boolean {
  return (
    (b >= 0x41 && b <= 0x5a) || // A-Z
    (b >= 0x61 && b <= 0x7a) || // a-z
    (b >= 0x30 && b <= 0x39) || // 0-9
    b === 0x5f // _
  );
}

function matchesAt(bytes: Uint8Array, offset: number, text: string): boolean {
  if (offset + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

/** Count `/Type /Page` occurrences (not `/Pages`) in raw PDF bytes. */
function countPageObjects(bytes: Uint8Array): number {
  const needle = "/Type";
  let count = 0;
  for (let i = 0; i + needle.length <= bytes.length; i++) {
    if (bytes[i] !== TYPE_SLASH || !matchesAt(bytes, i, needle)) continue;
    let j = i + needle.length;
    while (j < bytes.length && WS.has(bytes[j])) j++;
    if (!matchesAt(bytes, j, "/Page")) continue;
    const next = bytes[j + 5];
    // Exclude "/Pages"; allow whitespace, delimiters, or EOF after "/Page".
    if (next === undefined || !isWordByte(next)) count++;
    i = j + 4;
  }
  return count;
}

/** Largest `/Count N` value in raw PDF bytes (page-tree total fallback). */
function maxPageTreeCount(bytes: Uint8Array): number {
  const needle = "/Count";
  let max = 0;
  for (let i = 0; i + needle.length <= bytes.length; i++) {
    if (bytes[i] !== TYPE_SLASH || !matchesAt(bytes, i, needle)) continue;
    let j = i + needle.length;
    while (j < bytes.length && WS.has(bytes[j])) j++;
    let value = 0;
    let digits = 0;
    while (j < bytes.length && bytes[j] >= 0x30 && bytes[j] <= 0x39) {
      value = value * 10 + (bytes[j] - 0x30);
      digits++;
      j++;
      if (digits > 8) break;
    }
    if (digits > 0 && value > max) max = value;
    i = j;
  }
  return max;
}

/** Best-effort PDF page count. Returns 0 when it cannot be determined. */
export function estimatePdfPageCount(bytes: Uint8Array): number {
  if (bytes.byteLength === 0) return 0;
  const direct = countPageObjects(bytes);
  if (direct > 0) return Math.min(10_000, direct);
  const fromTree = maxPageTreeCount(bytes);
  return fromTree > 0 ? Math.min(10_000, fromTree) : 0;
}

/**
 * Estimate one file's page count. Returns null when unknown (unsupported
 * office format or unreadable PDF).
 */
export function estimatePagesForFile(
  contentType: string,
  pdfBytes?: Uint8Array | null,
): number | null {
  if (isImagePrintContentType(contentType)) return 1;
  if (isPdfPrintContentType(contentType)) {
    if (!pdfBytes) return null;
    const pages = estimatePdfPageCount(pdfBytes);
    return pages > 0 ? pages : null;
  }
  return null;
}

/** Sum per-file estimates; any unknown file forces manual confirmation. */
export function summarizePrintPageEstimates(
  perFile: PrintFileEstimate[],
): PrintPageEstimate {
  let pageCount = 0;
  let unknownFiles = 0;
  for (const f of perFile) {
    if (f.pages === null || f.pages <= 0) unknownFiles++;
    else pageCount += f.pages;
  }
  return {
    pageCount,
    manualRequired: unknownFiles > 0 || pageCount === 0,
    unknownFiles,
  };
}
