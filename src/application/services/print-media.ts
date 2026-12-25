/** Shared print-file rules (pure — no I/O). */

export const PRINT_MAX_FILES = 20;
export const PRINT_MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MB

/** Allowed content types for customer print uploads. */
export const PRINT_ALLOWED_CONTENT_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/heic",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
] as const;

export function isAllowedPrintContentType(contentType: string): boolean {
  const normalized = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return (PRINT_ALLOWED_CONTENT_TYPES as readonly string[]).includes(normalized);
}

/** Storage key prefix for all print service files. */
export const PRINT_KEY_PREFIX = "print/";

export function sanitizePrintFileName(name: string): string {
  return (
    name
      .replace(/[^A-Za-z0-9._-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 80) || "file"
  );
}

/** Key shape: print/<shopId>/<customerId>/<batch>/<index>-<safeName>. */
export function printFileKey(input: {
  shopId: string;
  customerId: string;
  batch: string;
  index: number;
  fileName: string;
}): string {
  return `${PRINT_KEY_PREFIX}${input.shopId}/${input.customerId}/${input.batch}/${input.index}-${sanitizePrintFileName(input.fileName)}`;
}

/** Parse a key and confirm it belongs to a shop/customer (reject traversal). */
export function belongsToPrintOwner(
  key: string,
  shopId: string,
  customerId: string,
): boolean {
  if (!key.startsWith(`${PRINT_KEY_PREFIX}${shopId}/${customerId}/`)) return false;
  if (key.includes("..") || key.includes("//")) return false;
  return /^[A-Za-z0-9/_.-]+$/.test(key);
}

/**
 * Kiosk-owned uploads use a reserved owner segment instead of a customer id:
 *   print/<shopId>/kiosk/<batch>/<index>-<safeName>
 * The shop's kiosk device (validated server-side from its httpOnly session
 * cookie) may upload/list these keys without first binding a member.
 */
export const PRINT_KIOSK_OWNER = "kiosk";

export function printKioskFileKey(input: {
  shopId: string;
  batch: string;
  index: number;
  fileName: string;
}): string {
  return `${PRINT_KEY_PREFIX}${input.shopId}/${PRINT_KIOSK_OWNER}/${input.batch}/${input.index}-${sanitizePrintFileName(input.fileName)}`;
}

export function belongsToKioskPrintOwner(key: string, shopId: string): boolean {
  if (!key.startsWith(`${PRINT_KEY_PREFIX}${shopId}/${PRINT_KIOSK_OWNER}/`)) {
    return false;
  }
  if (key.includes("..") || key.includes("//")) return false;
  return /^[A-Za-z0-9/_.-]+$/.test(key);
}
