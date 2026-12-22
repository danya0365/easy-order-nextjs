export type RentalErrorCode =
  | "rental_disabled"
  | "not_found"
  | "forbidden"
  | "invalid_input"
  | "resource_inactive"
  | "resource_busy"
  | "not_active"
  | "not_ended"
  | "already_settled"
  | "tab_denied"
  | "promptpay_unavailable"
  | "slot_taken"
  | "slot_unavailable"
  | "slot_available"
  | "invalid_transition";

export class RentalServiceError extends Error {
  constructor(
    readonly code: RentalErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "RentalServiceError";
  }
}
