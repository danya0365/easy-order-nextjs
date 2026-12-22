/**
 * Document-printing pricing — pure functions only. Money is integer satang.
 *
 * Formula (per the POS spec):
 *   totalPages   = pageCount × copies
 *   billableUnits = ceil(totalPages / (sided === "double" ? 2 : 1))
 *   base         = billableUnits × (color ? colorRate : bwRate)
 *   paper        = billableUnits × paperSurcharge(paperSize)
 *   discount     = sided === "double" ? floor(base × doubleSidedDiscountPercent / 100) : 0
 *   total        = max(minimumCharge, base + paper − discount)
 *
 * A zero page count means "not estimated yet" and quotes 0 (minimum charge is
 * not applied until pages are known).
 */
import type {
  PrintColorMode,
  PrintPaperSize,
  PrintSided,
} from "../entities";
import { clampCopies } from "./print-job";

export interface PrintPricingRuleLike {
  bwPriceSatangPerPage: number;
  colorPriceSatangPerPage: number;
  a3SurchargeSatang: number;
  a5SurchargeSatang: number;
  letterSurchargeSatang: number;
  doubleSidedDiscountPercent: number;
  minimumChargeSatang: number;
}

/** Sensible defaults until the shop saves its own rates (1฿ B&W / 5฿ color). */
export const DEFAULT_PRINT_PRICING: PrintPricingRuleLike = {
  bwPriceSatangPerPage: 100,
  colorPriceSatangPerPage: 500,
  a3SurchargeSatang: 0,
  a5SurchargeSatang: 0,
  letterSurchargeSatang: 0,
  doubleSidedDiscountPercent: 0,
  minimumChargeSatang: 0,
};

export const PRINT_MAX_PAGES = 10_000;
export const PRINT_PRICE_MAX_SATANG = 100_000; // ฿1,000 per page/sheet
export const PRINT_MINIMUM_MAX_SATANG = 10_000_000; // ฿100,000

export interface PrintQuoteInput {
  pageCount: number;
  copies: number;
  colorMode: PrintColorMode;
  paperSize: PrintPaperSize;
  sided: PrintSided;
}

export interface PrintQuoteBreakdown {
  pageCount: number;
  copies: number;
  /** Sheets/pages billed (double-sided divides by two). */
  billableUnits: number;
  ratePerPageSatang: number;
  baseSatang: number;
  paperSurchargePerUnitSatang: number;
  paperSurchargeSatang: number;
  doubleSidedDiscountSatang: number;
  /** base + paper − discount, before the minimum. */
  subtotalSatang: number;
  minimumChargeSatang: number;
  minimumApplied: boolean;
  totalSatang: number;
}

export function sanitizePageCount(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(PRINT_MAX_PAGES, Math.max(0, Math.floor(value)));
}

export function paperSurchargeFor(
  paperSize: PrintPaperSize,
  rule: PrintPricingRuleLike,
): number {
  switch (paperSize) {
    case "A3":
      return rule.a3SurchargeSatang;
    case "A5":
      return rule.a5SurchargeSatang;
    case "letter":
      return rule.letterSurchargeSatang;
    default:
      return 0;
  }
}

export function calculatePrintPrice(
  input: PrintQuoteInput,
  rule: PrintPricingRuleLike,
): PrintQuoteBreakdown {
  const pageCount = sanitizePageCount(input.pageCount);
  const copies = clampCopies(input.copies);
  const ratePerPageSatang =
    input.colorMode === "color"
      ? rule.colorPriceSatangPerPage
      : rule.bwPriceSatangPerPage;
  const paperSurchargePerUnitSatang = paperSurchargeFor(input.paperSize, rule);
  const minimumChargeSatang = Math.max(0, Math.trunc(rule.minimumChargeSatang));
  const discountPercent = Math.min(
    100,
    Math.max(0, Math.trunc(rule.doubleSidedDiscountPercent)),
  );

  const totalPages = pageCount * copies;
  const billableUnits =
    input.sided === "double" ? Math.ceil(totalPages / 2) : totalPages;

  if (pageCount === 0) {
    return {
      pageCount: 0,
      copies,
      billableUnits: 0,
      ratePerPageSatang,
      baseSatang: 0,
      paperSurchargePerUnitSatang,
      paperSurchargeSatang: 0,
      doubleSidedDiscountSatang: 0,
      subtotalSatang: 0,
      minimumChargeSatang,
      minimumApplied: false,
      totalSatang: 0,
    };
  }

  const baseSatang = billableUnits * ratePerPageSatang;
  const paperSurchargeSatang = billableUnits * paperSurchargePerUnitSatang;
  const doubleSidedDiscountSatang =
    input.sided === "double"
      ? Math.floor((baseSatang * discountPercent) / 100)
      : 0;
  const subtotalSatang = Math.max(
    0,
    baseSatang + paperSurchargeSatang - doubleSidedDiscountSatang,
  );
  const totalSatang = Math.max(minimumChargeSatang, subtotalSatang);

  return {
    pageCount,
    copies,
    billableUnits,
    ratePerPageSatang,
    baseSatang,
    paperSurchargePerUnitSatang,
    paperSurchargeSatang,
    doubleSidedDiscountSatang,
    subtotalSatang,
    minimumChargeSatang,
    minimumApplied: totalSatang > subtotalSatang,
    totalSatang,
  };
}

function assertIntInRange(
  value: number,
  min: number,
  max: number,
  label: string,
): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${label}ไม่ถูกต้อง`);
  }
}

/** Validate a full pricing rule before persisting (throws Thai message). */
export function assertValidPrintPricing(rule: PrintPricingRuleLike): void {
  assertIntInRange(
    rule.bwPriceSatangPerPage,
    0,
    PRINT_PRICE_MAX_SATANG,
    "ราคาขาวดำต่อหน้า",
  );
  assertIntInRange(
    rule.colorPriceSatangPerPage,
    0,
    PRINT_PRICE_MAX_SATANG,
    "ราคาสีต่อหน้า",
  );
  assertIntInRange(
    rule.a3SurchargeSatang,
    0,
    PRINT_PRICE_MAX_SATANG,
    "ค่ากระดาษ A3",
  );
  assertIntInRange(
    rule.a5SurchargeSatang,
    0,
    PRINT_PRICE_MAX_SATANG,
    "ค่ากระดาษ A5",
  );
  assertIntInRange(
    rule.letterSurchargeSatang,
    0,
    PRINT_PRICE_MAX_SATANG,
    "ค่ากระดาษ Letter",
  );
  assertIntInRange(
    rule.doubleSidedDiscountPercent,
    0,
    100,
    "ส่วนลดหน้าสองหน้า",
  );
  assertIntInRange(
    rule.minimumChargeSatang,
    0,
    PRINT_MINIMUM_MAX_SATANG,
    "ค่าพิมพ์ขั้นต่ำ",
  );
}
