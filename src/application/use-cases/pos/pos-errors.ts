export const POS_ERROR_CODES = [
  "invalid_input",
  "empty_cart",
  "module_disabled",
  "menu_not_found",
  "menu_unavailable",
  "product_not_found",
  "product_inactive",
  "out_of_stock",
  "print_job_invalid",
  "rental_session_invalid",
  "promptpay_unavailable",
  "payment_mismatch",
  "overpay",
  "tab_denied",
  "tab_mixed_unsupported",
  "order_not_found",
  "order_not_payable",
  "order_already_paid",
  "order_not_paid",
  "refund_exceeds",
] as const;

export type PosErrorCode = (typeof POS_ERROR_CODES)[number];

export class PosServiceError extends Error {
  constructor(public readonly code: PosErrorCode) {
    super(code);
    this.name = "PosServiceError";
  }
}
