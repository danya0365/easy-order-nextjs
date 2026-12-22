export const SHIFT_ERROR_CODES = [
  "invalid_input",
  "shift_already_open",
  "no_open_shift",
  "open_bills",
  "active_rentals",
  "shift_not_found",
] as const;

export type ShiftErrorCode = (typeof SHIFT_ERROR_CODES)[number];

export class ShiftServiceError extends Error {
  constructor(public readonly code: ShiftErrorCode) {
    super(code);
    this.name = "ShiftServiceError";
  }
}
