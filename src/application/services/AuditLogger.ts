import type {
  CreateAuditLogInput,
  IAuditLogRepository,
} from "@/src/application/repositories/IAuditLogRepository";
import { type ILogger, noopLogger } from "@/src/application/services/ILogger";

/** Well-known audit action names (free-text column — these are just the canonical set). */
export const AUDIT_ACTIONS = {
  loginSucceeded: "login_succeeded",
  loginFailed: "login_failed",
  otpFailed: "otp_failed",
  accountLocked: "account_locked",
  passwordChanged: "password_changed",
  passwordResetByAdmin: "password_reset_by_admin",
  staffCreated: "staff_created",
  staffPermissionsUpdated: "staff_permissions_updated",
  shopStatusChanged: "shop_status_changed",
  shopPaused: "shop_paused",
  shopResumed: "shop_resumed",
  paymentVerified: "payment_verified",
  dailyFeePaid: "daily_fee_paid",
  shopBillingCutoffChanged: "shop_billing_cutoff_changed",
  sessionsRevoked: "sessions_revoked",
  forceLogout: "force_logout",
  impersonationStarted: "impersonation_started",
  impersonationStopped: "impersonation_stopped",
  abuseVelocityTripped: "abuse_velocity_tripped",
  twoFactorEnabled: "two_factor_enabled",
  twoFactorDisabled: "two_factor_disabled",
  twoFactorFailed: "two_factor_failed",
  twoFactorResetByAdmin: "two_factor_reset_by_admin",
  recoveryCodesRegenerated: "recovery_codes_regenerated",
  sessionRevoked: "session_revoked",
  oneTimeLoginLinkCreated: "one_time_login_link_created",
  oneTimeLoginLinkRevoked: "one_time_login_link_revoked",
  oneTimeLoginLinkUsed: "one_time_login_link_used",
  userSuspended: "user_suspended",
  userActivated: "user_activated",
  userRoleChanged: "user_role_changed",
  platformAdminGranted: "platform_admin_granted",
  platformAdminRevoked: "platform_admin_revoked",
  superadminGranted: "superadmin_granted",
  superadminRevoked: "superadmin_revoked",
  kioskActivated: "kiosk_activated",
  kioskExited: "kiosk_exited",
  kioskPinSet: "kiosk_pin_set",
  orderPlaced: "order_placed",
  orderPaymentConfirmed: "order_payment_confirmed",
  orderCancelled: "order_cancelled",
  customerErased: "customer_erased",
  customerOnlineApproved: "customer_online_approved",
  customerOnlineRejected: "customer_online_rejected",
  staticJoinTokenRotated: "static_join_token_rotated",
  memberSignupPausedSet: "member_signup_paused_set",
  customerOnlineRejectedSuspicious: "customer_online_rejected_suspicious",
  customerPhoneBlocked: "customer_phone_blocked",
  customerBlocked: "customer_blocked",
  orderStatusChanged: "order_status_changed",
  customerUnblocked: "customer_unblocked",
  customerProfileUpdated: "customer_profile_updated",
  customerTagsUpdated: "customer_tags_updated",
  customerPointsAdjusted: "customer_points_adjusted",
  customerPointsRedeemed: "customer_points_redeemed",
  customerNewMemberCleared: "customer_new_member_cleared",
  customerDevicesReset: "customer_devices_reset",
  customersExported: "customers_exported",
  memberSettingsUpdated: "member_settings_updated",
  shopSelfServiceSet: "shop_self_service_set",
  platformSettingsUpdated: "platform_settings_updated",
  shopContactUpdatedByAdmin: "shop_contact_updated_by_admin",
  shopFeatureToggledByAdmin: "shop_feature_toggled_by_admin",
  demoDataSeeded: "demo_data_seeded",
  demoDataCleared: "demo_data_cleared",
  menuBulkUpdated: "menu_bulk_updated",
  menuBulkUndone: "menu_bulk_undone",
  creditAccountOpened: "credit_account_opened",
  creditAccountUpdated: "credit_account_updated",
  creditAccountSuspended: "credit_account_suspended",
  creditAccountResumed: "credit_account_resumed",
  creditPaymentReceived: "credit_payment_received",
  creditPaymentVoided: "credit_payment_voided",
  creditBillWrittenOff: "credit_bill_written_off",
  tabsExported: "tabs_exported",
  printModuleUpdated: "print_module_updated",
  printJobStatusChanged: "print_job_status_changed",
  printPricingUpdated: "print_pricing_updated",
  printJobPaid: "print_job_paid",
  printJobCreated: "print_job_created",
  printPageCountAdjusted: "print_page_count_adjusted",
  retailModuleUpdated: "retail_module_updated",
  productCreated: "product_created",
  productUpdated: "product_updated",
  productStockAdjusted: "product_stock_adjusted",
  rentalModuleUpdated: "rental_module_updated",
  rentalResourceCreated: "rental_resource_created",
  rentalResourceUpdated: "rental_resource_updated",
  rentalSessionStarted: "rental_session_started",
  rentalSessionExtended: "rental_session_extended",
  rentalSessionStopped: "rental_session_stopped",
  rentalSessionCancelled: "rental_session_cancelled",
  rentalSessionSettled: "rental_session_settled",
  rentalBookingCreated: "rental_booking_created",
  rentalBookingCheckedIn: "rental_booking_checked_in",
  rentalBookingCancelled: "rental_booking_cancelled",
  rentalBookingNoShow: "rental_booking_no_show",
  posCheckout: "pos_checkout",
  posPaymentRecorded: "pos_payment_recorded",
  posRefunded: "pos_refunded",
  shiftOpened: "shift_opened",
  shiftClosed: "shift_closed",
} as const;

/**
 * Records security/support events to the audit trail. Best-effort by design:
 * every call swallows its own error so a failed audit write never breaks the
 * triggering business flow (mirrors NotificationService).
 */
export class AuditLogger {
  constructor(
    private readonly repo: IAuditLogRepository,
    private readonly logger: ILogger = noopLogger,
  ) {}

  async record(input: CreateAuditLogInput): Promise<void> {
    try {
      await this.repo.create(input);
    } catch (e) {
      this.logger.captureException(e, {
        scope: "audit",
        action: input.action,
      });
    }
  }
}
