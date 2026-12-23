export type LuckyDrawErrorCode =
  | "module_disabled"
  | "not_found"
  | "forbidden"
  | "invalid_input"
  | "rules_locked"
  | "campaign_not_active"
  | "campaign_not_draft"
  | "invalid_status"
  | "already_drawn"
  | "overlap"
  | "over_budget"
  | "override_reason_required"
  | "no_prizes"
  | "draw_not_voidable"
  | "winner_not_found"
  | "winner_already_claimed"
  | "winner_forfeited"
  | "claim_expired";

export class LuckyDrawServiceError extends Error {
  constructor(
    readonly code: LuckyDrawErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "LuckyDrawServiceError";
  }
}
