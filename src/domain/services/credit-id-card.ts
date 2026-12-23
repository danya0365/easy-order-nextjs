import { sniffImageType } from "./image-signature";

/**
 * Debtor ID-card photo rules (PDPA: keep only what is needed, store privately).
 * The photo is optional for the customer record, but REQUIRED (with recorded
 * consent) before a credit account may be opened or used for new credit.
 */

export const CREDIT_ID_CARD_MAX_BYTES = 5 * 1024 * 1024;
/** Bump when the notice/consent wording shown to the shop changes materially. */
export const CREDIT_ID_CARD_CONSENT_VERSION = "2026-12-23";

const TYPES: Record<string, { sniff: "jpeg" | "png" | "webp" | "heic"; ext: "jpg" | "png" | "webp" | "heic" }> = {
  "image/jpeg": { sniff: "jpeg", ext: "jpg" },
  "image/jpg": { sniff: "jpeg", ext: "jpg" },
  "image/png": { sniff: "png", ext: "png" },
  "image/webp": { sniff: "webp", ext: "webp" },
  "image/heic": { sniff: "heic", ext: "heic" },
};

/**
 * Validate a debtor ID-card photo: allowed type, 1 byte–5 MB, and magic bytes
 * must match the declared content type. Returns the storage extension. Pure.
 */
export function validateCreditIdCardImage(
  contentType: string,
  bytes: Uint8Array,
): "jpg" | "png" | "webp" | "heic" {
  const expected = TYPES[contentType.toLowerCase()];
  if (!expected) throw new Error("รองรับเฉพาะรูปภาพ (PNG/JPG/WEBP)");
  if (bytes.byteLength === 0) throw new Error("ไม่พบไฟล์รูปบัตรประชาชน");
  if (bytes.byteLength > CREDIT_ID_CARD_MAX_BYTES) {
    throw new Error("ไฟล์ใหญ่เกิน 5MB");
  }
  if (sniffImageType(bytes) !== expected.sniff) {
    throw new Error("ไฟล์ไม่ใช่รูปภาพที่รองรับ (PNG/JPG/WEBP/HEIC)");
  }
  return expected.ext;
}
