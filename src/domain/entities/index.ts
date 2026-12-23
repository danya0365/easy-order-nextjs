import type { DeliveryStatus, RiderCommissionType } from "@/src/domain/services/rider";
import type { MemberPolicyOverrides } from "@/src/domain/services/member-policy";
import type { AgingBucket } from "@/src/domain/services/credit-tab";
import type { CreditAccountStatus } from "@/src/domain/services/credit-tab";
import type { Role } from "../types/roles";
import type { StaffPermission } from "../types/permissions";

export * from "./lucky-draw";

export type ShopStatus = "active" | "suspended_by_admin";
export type SubscriptionStatus =
  | "trialing"
  | "active"
  | "past_due"
  | "suspended";
export type PaymentStatus = "pending" | "approved" | "rejected";
export type TopupTxType = "topup" | "adjustment";
export type NotificationType =
  | "payment_submitted"
  | "payment_approved"
  | "payment_rejected"
  | "contact_request"
  | "contact_resolved"
  | "new_order"
  | "low_stock"
  | "shop_received_review"
  | "lead_follow_up_due"
  | "credit_tab_overdue"
  | "rental_booking_created"
  | "rental_booking_reminder"
  | "rental_waitlist_joined"
  | "rental_waitlist_notified"
  | "lucky_draw_drawn"
  | "lucky_draw_skipped"
  | "security_alert";
export type ContactRequestStatus = "open" | "resolved";

/** Append-only security/support audit event. */
export interface AuditLog {
  id: string;
  actorUserId: string | null;
  actorRole: Role | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  shopId: string | null;
  ip: string | null;
  userAgent: string | null;
  /** JSON string of extra context, or null. */
  metadata: string | null;
  createdAt: string;
}

// --- Tenant (the merchant account) ---

/** Reference data: a shop type (cafe, bakery, ...) for the public directory. */
export interface ShopCategory {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
}

// --- Analytics (read models; order-based) ---

/** One Bangkok-day bucket: order count + revenue (satang) for that day. */
export interface AnalyticsDailyPoint {
  day: string; // "YYYY-MM-DD" (Asia/Bangkok)
  orders: number;
  revenueSatang: number;
}

/** Headline totals over a date range. */
export interface AnalyticsSummary {
  orders: number;
  revenueSatang: number;
  customers: number;
}

/** A labelled breakdown row (by order status, or per shop on the platform view). */
export interface AnalyticsBreakdownRow {
  key: string;
  name: string;
  orders: number;
  revenueSatang: number;
}

/** Sales split by order line kind (menu/product/print/rental) — POS analytics. */
export interface AnalyticsLineKindRow {
  key: OrderLineKind;
  quantity: number;
  revenueSatang: number;
}

// --- Leads (admin shop-acquisition CRM) ---

export type LeadStatus = "new" | "visited" | "interested" | "won" | "lost";
export type LeadLostReason =
  | "not_interested"
  | "too_expensive"
  | "no_smartphone"
  | "closed_business"
  | "competitor"
  | "other";
export type LeadVisitReaction = "positive" | "neutral" | "negative" | "no_answer";

export interface Lead {
  id: string;
  name: string;
  categoryId: string | null;
  address: string | null;
  phone: string | null;
  latitude: number | null;
  longitude: number | null;
  /** Storage key of the shop photo; served via /api/lead-photos/[leadId]. */
  photoUrl: string | null;
  status: LeadStatus;
  /** Only set when status = "lost". */
  lostReason: LeadLostReason | null;
  nextFollowUpAt: string | null;
  /** When the last follow-up reminder for the current due date was sent. */
  followUpNotifiedAt: string | null;
  notes: string | null;
  /** Set on conversion: the real shop created from this lead. */
  convertedShopId: string | null;
  convertedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LeadVisitLog {
  id: string;
  leadId: string;
  reaction: LeadVisitReaction;
  statusBefore: LeadStatus | null;
  statusAfter: LeadStatus | null;
  note: string | null;
  performedBy: string;
  createdAt: string;
}

export interface LeadMapLocation {
  leadId: string;
  name: string;
  status: LeadStatus;
  latitude: number;
  longitude: number;
  address: string | null;
  phone: string | null;
}

/** A customer's review of a shop (rating + optional comment + owner reply). */
export interface ShopReview {
  id: string;
  shopId: string;
  customerId: string;
  rating: number;
  comment: string | null;
  ownerReply: string | null;
  ownerRepliedAt: string | null;
  isHidden: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Aggregate rating for a shop (average + count, hidden excluded). */
export interface ReviewSummary {
  average: number;
  count: number;
}

export type ShopImageKind = "profile" | "gallery" | "cover";

/** Owner-uploaded shop imagery (profile/cover/gallery). */
export interface ShopImage {
  id: string;
  shopId: string;
  kind: ShopImageKind;
  storageKey: string;
  sortOrder: number;
  createdAt: string;
}

/**
 * Owner-managed public-facing shop details (1:1 with a shop). All optional;
 * shown on the public page /s/[slug].
 */
export interface ShopProfile {
  shopId: string;
  description: string | null;
  openingHours: string | null;
  phone: string | null;
  lineUrl: string | null;
  facebookUrl: string | null;
  instagramUrl: string | null;
  websiteUrl: string | null;
  updatedAt: string;
}

export interface Shop {
  id: string;
  name: string;
  slug: string;
  status: ShopStatus;
  /** Optional shop type (cafe/bakery/...) for the public directory, or null. */
  categoryId: string | null;
  /** Storefront logo shown in the kiosk header (public URL), or null. */
  logoUrl: string | null;
  /** PromptPay target used to render the order-payment QR, or null. */
  promptpayTarget: string | null;
  /** Whether a kiosk PIN has been set (the hash itself never leaves infra). */
  hasKioskPin: boolean;
  /** Self-service mode: customers self-pay + tap "ชำระเงินแล้ว" → order auto paid+completed. */
  selfService: boolean;
  /** Online ordering channel (customers order from the web outside the kiosk). */
  onlineOrderingEnabled: boolean;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  /** Delivery charge in satang added to online delivery orders. */
  deliveryFeeSatang: number;
  /** Free-form delivery instructions shown on the online order form. */
  deliveryNotes: string | null;
  /** Minimum subtotal (satang) for an online order; null = no minimum. */
  minOrderSatang: number | null;
  /** Platform admin allow-list for the loyalty module. */
  /** Admin per-shop switch for menu options (effective = platform switch && this). */
  menuOptionsAllowedByAdmin: boolean;
  loyaltyAllowedByAdmin: boolean;
  /** Shop toggle for loyalty. Effective = allowed && enabled. */
  loyaltyEnabled: boolean;
  /** Platform admin allow-list for the promotions module. */
  promotionsAllowedByAdmin: boolean;
  /** Shop toggle for promotions. Effective = allowed && enabled. */
  promotionsEnabled: boolean;
  /** Platform admin allow-list for the document printing service. */
  printAllowedByAdmin: boolean;
  /** Shop toggle for the document printing service. Effective = allowed && enabled. */
  printEnabled: boolean;
  /** Platform admin allow-list for the retail (drinks/snacks) module. */
  retailAllowedByAdmin: boolean;
  /** Shop toggle for the retail module. Effective = allowed && enabled. */
  retailEnabled: boolean;
  /** Platform admin allow-list for the rental (PS5 / hourly) module. */
  rentalAllowedByAdmin: boolean;
  /** Shop toggle for the rental module. Effective = allowed && enabled. */
  rentalEnabled: boolean;
  /** Platform admin allow-list for the lucky draw rewards module. */
  luckyDrawAllowedByAdmin: boolean;
  /** Shop toggle for the lucky draw module. Effective = allowed && enabled. */
  luckyDrawEnabled: boolean;
  /** Public rental bookings need shop approval before they become confirmed. */
  rentalBookingRequireApproval: boolean;
  /** Required public booking deposit in satang (0 = no deposit). */
  rentalBookingDepositSatang: number;
  /** Stamp-card kind toggle (requires effective module). */
  stampCardEnabled: boolean;
  /** Spend-points kind toggle (requires effective module). */
  spendPointsEnabled: boolean;
  /** Shop toggle for OTP verification on static member registration. Default false. */
  memberOtpEnabled: boolean;
  /** Online order → link order to the customer + remember the device. */
  customerLinkMode: CustomerLinkMode;
  /** Pause NEW static-QR member signups (existing members unaffected). */
  memberSignupPaused: boolean;
  /** Per-shop membership policy overrides (null = default). */
  memberPolicyOverrides: MemberPolicyOverrides;
  createdAt: string;
  updatedAt: string;
}

// --- Document printing service ---

export type PrintJobStatus =
  | "received"
  | "printing"
  | "ready"
  | "completed"
  | "cancelled";
export type PrintColorMode = "color" | "bw";
export type PrintPaperSize = "A4" | "A3" | "A5" | "letter";
export type PrintSided = "single" | "double";
export type PrintPaymentStatus = "unpaid" | "paid";
export type PrintPaymentMethod = "promptpay_qr" | "cash" | "tab";

export interface PrintJob {
  id: string;
  shopId: string;
  customerId: string | null;
  code: string;
  customerName: string;
  customerPhone: string | null;
  copies: number;
  colorMode: PrintColorMode;
  paperSize: PrintPaperSize;
  sided: PrintSided;
  note: string | null;
  status: PrintJobStatus;
  /** Estimated or customer/staff-confirmed page count per copy. */
  pageCount: number;
  /** Quoted price snapshot in satang (server-computed). */
  priceSatang: number;
  paymentStatus: PrintPaymentStatus;
  paymentMethod: PrintPaymentMethod | null;
  /** Order created/linked once the job is paid. */
  orderId: string | null;
  paidAt: string | null;
  /** When the current quote was locked (creation or page-count adjust). */
  quoteLockedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Per-shop document printing rates (1 row per shop). */
export interface PrintPricingRule {
  shopId: string;
  bwPriceSatangPerPage: number;
  colorPriceSatangPerPage: number;
  a3SurchargeSatang: number;
  a5SurchargeSatang: number;
  letterSurchargeSatang: number;
  doubleSidedDiscountPercent: number;
  minimumChargeSatang: number;
  updatedAt: string;
}

export interface PrintFile {
  id: string;
  jobId: string;
  shopId: string;
  storageKey: string;
  fileName: string;
  sizeBytes: number;
  contentType: string;
  createdAt: string;
}

export interface PrintJobWithFiles extends PrintJob {
  files: PrintFile[];
}

export interface Branch {
  id: string;
  shopId: string;
  name: string;
  isActive: boolean;
  /** Physical location, null until the owner sets it. */
  latitude: number | null;
  longitude: number | null;
  address: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface User {
  id: string;
  email: string;
  role: Role;
  shopId: string | null;
  branchId: string | null;
  isActive: boolean;
  /** LINE Messaging API push target, null until the operator links their LINE. */
  lineUserId: string | null;
  /** Whether TOTP two-factor is active (secret confirmed). Never exposes the secret. */
  totpEnabled: boolean;
  /** Platform superadmin flag (platform_admin only). */
  isSuperadmin?: boolean;
  /** POS permissions for branch_staff (owner/admin implicitly have all). */
  permissions: StaffPermission[];
  createdAt: string;
  updatedAt: string;
}

/** User row including the password hash — never leaves the infrastructure layer. */
export interface UserWithSecret extends User {
  passwordHash: string;
}

export interface Session {
  id: string;
  userId: string;
  expiresAt: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: string;
}

// --- Retail (drinks/snacks) + inventory ---

export type InventoryMovementType =
  | "purchase"
  | "sale"
  | "adjust"
  | "waste"
  | "return";

export interface Product {
  id: string;
  shopId: string;
  sku: string | null;
  barcode: string | null;
  name: string;
  category: string;
  /** Unit price in satang. */
  priceSatang: number;
  /** Optional cost per unit in satang (for margin reports). */
  costSatang: number | null;
  unit: string;
  imageUrl: string | null;
  isActive: boolean;
  trackStock: boolean;
  /** Denormalised current stock (synced with the movement ledger). */
  stockQty: number;
  lowStockThreshold: number;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryMovement {
  id: string;
  shopId: string;
  productId: string;
  productNameSnapshot: string;
  type: InventoryMovementType;
  /** Signed quantity delta (+ restock/return, − sale/waste). */
  qtyDelta: number;
  balanceAfter: number;
  unitCostSatang: number | null;
  orderId: string | null;
  orderItemId: string | null;
  note: string | null;
  performedBy: string | null;
  idempotencyKey: string;
  createdAt: string;
}

// --- Equipment rental (PS5 and other hourly rentals) ---

export type RentalResourceKind = "ps5" | "other";
export type RentalSessionStatus = "active" | "ended" | "cancelled";

/** A rentable machine (PS5, console, table, ...) with its billing rule. */
export interface RentalResource {
  id: string;
  shopId: string;
  name: string;
  kind: RentalResourceKind;
  /** Normal hourly rate in satang. */
  hourlyRateSatang: number;
  /** Overtime hourly rate in satang; null = use the normal rate. */
  overtimeRateSatang: number | null;
  /** Billing block in minutes (charges round UP to a whole block). */
  billingUnitMinutes: number;
  /** Minimum chargeable duration in minutes. */
  minimumMinutes: number;
  /** Free overrun allowance in minutes (never waives the minimum). */
  graceMinutes: number;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

/** One rental session. Billing rule is snapshotted at start. */
export interface RentalSession {
  id: string;
  shopId: string;
  resourceId: string;
  /** Optional linked member (needed to settle on a credit tab). */
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  status: RentalSessionStatus;
  rateSnapshotSatang: number;
  overtimeRateSnapshotSatang: number | null;
  billingUnitMinutesSnapshot: number;
  minimumMinutesSnapshot: number;
  graceMinutesSnapshot: number;
  plannedEndAt: string | null;
  startedAt: string;
  endedAt: string | null;
  /** Billed/elapsed duration in minutes (computed on stop). */
  durationMinutes: number | null;
  /** Charge snapshot in satang (computed on stop). */
  chargeSatang: number | null;
  note: string | null;
  /** Order created/linked when the session is settled. */
  orderId: string | null;
  performedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

// --- POS payments / refunds / shifts (Phase 4) ---

/** Tender method recorded on order_payments / order_refunds. */
export type OrderPaymentTenderMethod =
  | "cash"
  | "promptpay_qr"
  | "tab"
  | "transfer";

export type PosShiftStatus = "open" | "closed";

/** A cashier shift (drawer session) with closing reconciliation snapshot. */
export interface PosShift {
  id: string;
  shopId: string;
  openedBy: string | null;
  openedAt: string;
  openingFloatSatang: number;
  closedBy: string | null;
  closedAt: string | null;
  expectedCashSatang: number | null;
  countedCashSatang: number | null;
  varianceSatang: number | null;
  status: PosShiftStatus;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

/** One tender row of a bill (append-only; wrong rows are voided, not deleted). */
export interface OrderPayment {
  id: string;
  shopId: string;
  orderId: string;
  method: OrderPaymentTenderMethod;
  amountSatang: number;
  shiftId: string | null;
  reference: string | null;
  performedBy: string | null;
  voidedAt: string | null;
  voidedBy: string | null;
  voidReason: string | null;
  idempotencyKey: string;
  createdAt: string;
}

/** One refund row of a bill (append-only). */
export interface OrderRefund {
  id: string;
  shopId: string;
  orderId: string;
  amountSatang: number;
  reason: string;
  method: OrderPaymentTenderMethod;
  shiftId: string | null;
  performedBy: string | null;
  createdAt: string;
}

export interface DailyReportSaleTypeRow {
  saleType: OrderSaleType;
  orders: number;
  revenueSatang: number;
}

export interface DailyReportLineKindRow {
  lineKind: OrderLineKind;
  quantity: number;
  revenueSatang: number;
}

export interface DailyReportPaymentRow {
  method: OrderPaymentTenderMethod;
  count: number;
  amountSatang: number;
}

/** Z-report / daily close summary for one Asia/Bangkok calendar day. */
export interface DailyReport {
  /** "YYYY-MM-DD" (Asia/Bangkok). */
  date: string;
  fromISO: string;
  toISO: string;
  orderCount: number;
  paidOrders: number;
  unpaidOrders: number;
  grossSalesSatang: number;
  discountSatang: number;
  refundsSatang: number;
  netSalesSatang: number;
  bySaleType: DailyReportSaleTypeRow[];
  byLineKind: DailyReportLineKindRow[];
  byPaymentMethod: DailyReportPaymentRow[];
  refunds: OrderRefund[];
  cashInSatang: number;
  cashRefundSatang: number;
  netCashSatang: number;
  shifts: PosShift[];
}

export interface ProfitLineKindRow {
  lineKind: OrderLineKind;
  quantity: number;
  revenueSatang: number;
  /** Cost of goods sold (known costs only; print/rental lines have no cost data). */
  cogsSatang: number;
  profitSatang: number;
  /** Menu/retail units sold without a cost (excluded from COGS). */
  missingCostQuantity: number;
}

export interface ProfitItemRow {
  /** menu = menu item; product = retail product. */
  lineKind: Extract<OrderLineKind, "menu" | "product">;
  /** Menu item / product id (or null when the source row was removed). */
  itemId: string | null;
  name: string;
  quantity: number;
  revenueSatang: number;
  cogsSatang: number;
  profitSatang: number;
  missingCost: boolean;
}

/** Profit & margin report for a date range (Asia/Bangkok calendar days). */
export interface ProfitReport {
  fromDate: string;
  toDate: string;
  fromISO: string;
  toISO: string;
  orderCount: number;
  grossSalesSatang: number;
  discountSatang: number;
  refundsSatang: number;
  netSalesSatang: number;
  cogsSatang: number;
  grossProfitSatang: number;
  /** Menu/retail quantity/revenue missing a cost value (not included in COGS). */
  missingCostQuantity: number;
  missingCostRevenueSatang: number;
  byLineKind: ProfitLineKindRow[];
  byItem: ProfitItemRow[];
}

export interface InventoryValuationRow {
  productId: string;
  name: string;
  sku: string | null;
  unit: string;
  stockQty: number;
  costSatang: number | null;
  valueSatang: number;
  missingCost: boolean;
  isLowStock: boolean;
}

/** Current stock value at unit cost (products that track stock). */
export interface InventoryValuation {
  rows: InventoryValuationRow[];
  totalUnits: number;
  totalValueSatang: number;
  trackedCount: number;
  missingCostCount: number;
}

/** A session plus the resource name/kind for board/history rendering. */
export interface RentalSessionView extends RentalSession {
  resourceName: string;
  resourceKind: RentalResourceKind;
}

export type RentalBookingStatus =
  | "pending"
  | "booked"
  | "seated"
  | "cancelled"
  | "rejected"
  | "expired"
  | "no_show";
export type RentalDepositStatus = "none" | "unpaid" | "paid";
export type RentalDepositPaymentMethod = "promptpay_qr" | "cash";
export type RentalDepositResolution = "refunded" | "forfeited";

/** A customer's advance booking for a rentable resource (times are UTC ISO). */
export interface RentalBooking {
  id: string;
  shopId: string;
  resourceId: string;
  customerId: string | null;
  customerName: string;
  customerPhone: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  status: RentalBookingStatus;
  note: string | null;
  /** Snapshot of the shop policy at booking time. */
  approvalRequired: boolean;
  confirmedAt: string | null;
  depositSatang: number;
  depositStatus: RentalDepositStatus;
  depositPaidAt: string | null;
  depositPaymentMethod: RentalDepositPaymentMethod | null;
  depositResolution: RentalDepositResolution | null;
  depositResolvedAt: string | null;
  paymentDueAt: string | null;
  rescheduleCount: number;
  sessionId: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RentalBookingView extends RentalBooking {
  resourceName: string;
  resourceKind: RentalResourceKind;
}

export type RentalWaitlistStatus =
  | "waiting"
  | "notified"
  | "converted"
  | "cancelled"
  | "expired";

/** A request to be contacted when a busy rental slot becomes available. */
export interface RentalWaitlistEntry {
  id: string;
  shopId: string;
  resourceId: string;
  customerId: string | null;
  customerName: string;
  customerPhone: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  status: RentalWaitlistStatus;
  note: string | null;
  notifiedAt: string | null;
  convertedBookingId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RentalWaitlistView extends RentalWaitlistEntry {
  resourceName: string;
  resourceKind: RentalResourceKind;
}

/** One busy interval on the public availability view (no customer PII). */
export interface RentalBusyInterval {
  startsAt: string;
  endsAt: string;
  kind: "booking" | "session";
}

export interface RentalResourceAvailability {
  resource: RentalResource;
  busy: RentalBusyInterval[];
}

// --- Ordering domain (menu + orders) ---

export type OrderStatus =
  | "pending"
  | "preparing"
  | "ready"
  | "completed"
  | "cancelled";
export type OrderPaymentMethod =
  | "promptpay_qr"
  | "cash"
  | "tab"
  | "mixed"
  | "transfer";
export type OrderPaymentStatus = "unpaid" | "paid";
export type OrderSaleType = "food" | "retail" | "print" | "rental" | "mixed";
export type OrderLineKind = "menu" | "product" | "print" | "rental";
/** Where the order originated: kiosk self-serve, counter staff, or online web. */
export type OrderChannel = "kiosk" | "counter" | "online";
/** How the order reaches the customer. */
export type FulfillmentType = "pickup" | "delivery" | "dine_in";

export interface MenuCategory {
  id: string;
  shopId: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MenuItem {
  id: string;
  shopId: string;
  categoryId: string;
  name: string;
  description: string | null;
  /** Unit price in satang. */
  priceSatang: number;
  /** Optional unit cost in satang (for profit reports; omitted from public views). */
  costSatang?: number | null;
  imageUrl: string | null;
  isAvailable: boolean;
  /** Owner-marked for the public recommended section. */
  isRecommended: boolean;
  /** Per-unit points promo is switched on for this item. */
  bonusPointsEnabled: boolean;
  /** Extra points per unit when the promo is active. */
  bonusPoints: number;
  /** Optional promo window (ISO 8601); null start/end = open-ended. */
  bonusStartsAt: string | null;
  bonusEndsAt: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface OrderItem {
  id: string;
  orderId: string;
  shopId: string;
  /** Link to the menu item; null if that item was later deleted. */
  menuItemId: string | null;
  /** Name + price snapshot so later menu edits don't rewrite order history. */
  nameSnapshot: string;
  unitPriceSatang: number;
  quantity: number;
  lineTotalSatang: number;
  /** What kind of line this is (menu item / retail product / print / rental). */
  lineKind: OrderLineKind;
  /** Source row id for non-menu lines (product/print_job/rental_session). */
  refId: string | null;
  /** JSON snapshot of module-specific details (null = none). */
  metadata: Record<string, unknown> | null;
  /** Unit cost snapshot (satang) at sale time; null for non-retail lines / unknown cost. */
  unitCostSatang: number | null;
  /** Per-unit loyalty bonus captured at order time (0 when no promo). */
  bonusPointsSnapshot: number;
  /** Chosen options snapshot (empty when none). Already included in unitPriceSatang. */
  options: OrderLineOption[];
}

/** Snapshot of one chosen option on an order line. */
export interface OrderLineOption {
  group: string;
  choice: string;
  priceDeltaSatang: number;
}

/** Option group (modifier) on a menu item, with its choices. */
export interface MenuOptionGroup {
  id: string;
  shopId: string;
  menuItemId: string;
  name: string;
  isRequired: boolean;
  minSelect: number;
  maxSelect: number;
  sortOrder: number;
  choices: MenuOptionChoice[];
}

export interface MenuOptionChoice {
  id: string;
  groupId: string;
  name: string;
  priceDeltaSatang: number;
  isAvailable: boolean;
  sortOrder: number;
}

export interface Order {
  id: string;
  shopId: string;
  /** Per-shop daily running number, shown when calling the order. */
  orderNo: number;
  /** What kind of sale this bill is (drinks/snacks vs food vs mixed). */
  saleType: OrderSaleType;
  status: OrderStatus;
  paymentMethod: OrderPaymentMethod;
  paymentStatus: OrderPaymentStatus;
  subtotalSatang: number;
  totalSatang: number;
  /** Bill-level discount applied at checkout (satang). */
  discountSatang: number;
  /** Cashier shift that closed the sale, when one was open. */
  shiftId: string | null;
  /** Credit ("tab") orders only: prepaid deposit collected at the counter. */
  depositSatang: number;
  /** Origin of the order (kiosk/counter/online). */
  channel: OrderChannel;
  fulfillmentType: FulfillmentType;
  /** Drop-off address for delivery orders; null otherwise. */
  deliveryAddress: string | null;
  /** Customer map pin for delivery (null for legacy/no pin). */
  deliveryLat: number | null;
  deliveryLng: number | null;
  deliveryLandmark: string | null;
  note: string | null;
  /** Optional customer who placed the order (null for anonymous walk-ins). */
  customerId: string | null;
  /** Name/phone snapshotted at order time (shown in the queue even if erased). */
  customerName: string | null;
  customerPhone: string | null;
  /** Operator who placed it from the counter UI; null for kiosk self-serve. */
  performedBy: string | null;
  /** Rider phase 1 — shop-owned rider assigned to a delivery order. */
  riderId: string | null;
  deliveryStatus: DeliveryStatus | null;
  assignedAt: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  codCollected: boolean;
  /** Commission snapshot (satang) at assign time. */
  riderCommissionSatang: number | null;
  paidAt: string | null;
  /** Credit ("tab") orders only: ISO instant the bill is due. */
  dueAt: string | null;
  readyAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** An order with its line items (read model). */
export interface OrderWithItems extends Order {
  items: OrderItem[];
  /**
   * Email of the operator (owner/staff) who placed the order, resolved for the
   * queue/history views. null for kiosk self-serve; undefined when not resolved.
   */
  performedByEmail?: string | null;
}

/**
 * A customer of a shop, identified by phone (normalized digits). Optional —
 * a walk-in order stays anonymous unless the customer gives a phone.
 */
export interface Customer {
  id: string;
  shopId: string;
  phone: string;
  displayName: string | null;
  /** Opaque code embedded in the customer's QR (staff scan instead of typing). */
  publicCode: string;
  /** Online order membership status: 'none' | 'pending' | 'approved' | 'rejected'. */
  onlineOrderStatus: "none" | "pending" | "approved" | "rejected" | "expired";
  /** ISO 8601 timestamp when the pending online-order request was created. */
  onlineOrderRequestedAt: string | null;
  /** ISO 8601 timestamp when the status was last reviewed by staff. */
  onlineOrderReviewedAt: string | null;
  /** User ID of the staff member who approved/rejected. */
  onlineOrderReviewedBy: string | null;
  /** Last rejection time (kept across re-requests; drives the 30-day cooldown). */
  onlineOrderRejectedAt: string | null;
  /** CRM: shop-internal note. */
  note?: string | null;
  /** CRM: lowercase tags ("vip", "regular", custom). */
  tags?: string[];
  /** CRM: shop block (no ordering / re-signup). */
  blockedAt?: string | null;
  blockedBy?: string | null;
  /** CRM: new-member order cap lifted early. */
  newMemberClearedAt?: string | null;
  /** Last delivery pin used (prefills checkout). */
  lastDeliveryLat?: number | null;
  lastDeliveryLng?: number | null;
  lastDeliveryAddress?: string | null;
  lastDeliveryLandmark?: string | null;
  createdAt: string;
  updatedAt: string;
}

// --- Billing ---

/** Platform-wide singleton settings (soft-launch billing switches). */
export interface PlatformSettings {
  id: string;
  billingUiEnabled: boolean;
  orderThresholdBillingEnabled: boolean;
  orderThresholdCount: number;
  /** Off = overdue shops keep working (warn-only); admin suspension still applies. */
  shopSuspensionEnabled: boolean;
  /** Order-threshold daily fee billing. */
  dailyFeeBillingEnabled: boolean;
  dailyOrderThreshold: number;
  dailyFeeSatang: number;
  /** "HH:MM" Asia/Bangkok. */
  defaultCutoffTime: string;
  /** Feature switch: menu options/add-ons (also needs per-shop admin allow). Default off. */
  menuOptionsEnabled: boolean;
  /** Feature switch: menu item detail sheet. Default on. */
  itemDetailEnabled: boolean;
  /** Where the rider available/unavailable switch lives: one global switch or per shop. */
  riderAvailabilityMode: RiderAvailabilityMode;
  updatedAt: string;
}

export type RiderAvailabilityMode = "global" | "per_shop";

export type DailyFeeChargeStatus = "none" | "due" | "paid";

/** One closed business day for a shop, with the terms snapshotted at its start. */
export interface DailyFeeCharge {
  id: string;
  shopId: string;
  businessDate: string;
  periodStart: string;
  periodEnd: string;
  orderCount: number;
  enabled: boolean;
  threshold: number;
  feeSatang: number;
  cutoffTime: string;
  amountSatang: number;
  status: DailyFeeChargeStatus;
  paidAt: string | null;
  paidBy: string | null;
  createdAt: string;
}

export interface Subscription {
  id: string;
  shopId: string;
  status: SubscriptionStatus;
  /** Per-day rate for custom top-ups, in satang. */
  pricePerDaySatang: number;
  /** Vestigial old monthly price; unused going forward. */
  amountSatang: number;
  currentPeriodStartAt: string;
  /** Expiry / paid-through date. */
  currentPeriodDueAt: string;
  /** Set when the shop is temporarily paused (billing clock frozen); else null. */
  pausedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Payment {
  id: string;
  shopId: string;
  subscriptionId: string;
  amountSatang: number;
  /** Base days this top-up buys. */
  daysToAdd: number;
  /** Free bonus days granted on approval. */
  bonusDays: number;
  /** Preset package id, or null for a custom-day order. */
  packageId: string | null;
  slipUrl: string;
  status: PaymentStatus;
  submittedBy: string;
  verifiedBy: string | null;
  verifiedAt: string | null;
  rejectReason: string | null;
  coversPeriodStartAt: string | null;
  coversPeriodDueAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TopupTransaction {
  id: string;
  shopId: string;
  paymentId: string | null;
  type: TopupTxType;
  daysAdded: number;
  bonusDaysAdded: number;
  amountSatang: number;
  expiryBeforeAt: string | null;
  expiryAfterAt: string;
  performedBy: string;
  note: string | null;
  createdAt: string;
}

export interface Notification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  linkUrl: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export type ContactRequestSource = "operator" | "public";

export interface ContactRequest {
  id: string;
  /** Null for public (login-page) requests. */
  shopId: string | null;
  createdBy: string | null;
  /** Email the reporter typed (public requests) — helps admin find the account. */
  email: string | null;
  source: ContactRequestSource;
  ipAddress: string | null;
  subject: string;
  message: string;
  contactChannel: string;
  status: ContactRequestStatus;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

/**
 * An account previously used to sign in on this device (FB-style account
 * switcher). Stored device-side; never includes credentials or a session.
 */
export interface KnownAccount {
  email: string;
  role: Role;
}


// --- Shop promotions (customer-facing promo cards) ---

export interface ShopPromotion {
  id: string;
  shopId: string;
  title: string;
  description: string | null;
  /** Optional image URL (https). */
  imageUrl: string | null;
  isActive: boolean;
  sortOrder: number;
  /** ISO 8601 show-window; null = open-ended on that side. */
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
  updatedAt: string;
}

// --- Loyalty (stamp card + spend points) ---

export interface LoyaltyStampType {
  id: string;
  shopId: string;
  name: string;
  threshold: number;
  rewardText: string;
  priceSatang: number | null;
  isActive: boolean;
  isDefault: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

/** Identity anchor only — balances live per stamp type. */
export interface LoyaltyStampCard {
  id: string;
  shopId: string;
  customerId: string;
  updatedAt: string;
}

export interface LoyaltyStampBalance {
  id: string;
  cardId: string;
  stampTypeId: string;
  currentStamps: number;
  lifetimeStamps: number;
  rewardsEarned: number;
  updatedAt: string;
}

export type LoyaltyStampTxType = "earn" | "redeem_adjust";

export interface LoyaltyStampTransaction {
  id: string;
  shopId: string;
  branchId: string | null;
  customerId: string;
  cardId: string;
  stampTypeId: string | null;
  type: LoyaltyStampTxType;
  quantity: number;
  performedBy: string;
  note: string | null;
  createdAt: string;
}

export interface LoyaltyStampRedemption {
  id: string;
  shopId: string;
  branchId: string | null;
  customerId: string;
  cardId: string;
  stampTypeId: string | null;
  rewardTextSnapshot: string;
  stampsSpent: number;
  performedBy: string;
  createdAt: string;
}

export interface StampTypeProgress {
  type: LoyaltyStampType;
  currentStamps: number;
  lifetimeStamps: number;
  rewardsEarned: number;
  eligibleToRedeem: boolean;
  remaining: number;
}

export interface CustomerStampCardView {
  customer: Customer;
  types: StampTypeProgress[];
}

export interface LoyaltyPointsSettings {
  id: string;
  shopId: string;
  /** Satang of spend = 1 point (e.g. 10000 → ฿100 = 1 pt). */
  satangPerPoint: number;
  minRedeemPoints: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface LoyaltyPointsBalance {
  id: string;
  shopId: string;
  customerId: string;
  currentPoints: number;
  lifetimeEarned: number;
  lifetimeRedeemed: number;
  updatedAt: string;
}

export type LoyaltyPointsTxType = "earn" | "redeem" | "adjust";

export interface LoyaltyPointsTransaction {
  id: string;
  shopId: string;
  customerId: string;
  type: LoyaltyPointsTxType;
  quantity: number;
  performedBy: string | null;
  orderId: string | null;
  rewardId: string | null;
  note: string | null;
  createdAt: string;
}

export interface LoyaltyPointsReward {
  id: string;
  shopId: string;
  name: string;
  pointsCost: number;
  description: string | null;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerPointsView {
  customer: Customer;
  balance: LoyaltyPointsBalance;
  settings: LoyaltyPointsSettings;
  rewards: LoyaltyPointsReward[];
}

export type { DeliveryStatus, RiderCommissionType };
export type { AgingBucket, CreditAccountStatus };

/** A shop-owned delivery rider (per shop). */
export interface Rider {
  id: string;
  shopId: string;
  name: string;
  phone: string;
  commissionType: RiderCommissionType;
  /** satang for per_trip; percent for percent_fee; ignored for full_fee. */
  commissionValue: number;
  active: boolean;
  lineId: string | null;
  /** Rider self-reported availability (ว่าง/ไม่ว่าง). */
  available: boolean;
  availableUpdatedAt: string | null;
  /** Storage key of the profile photo, or null. */
  avatarUrl: string | null;
  /** Whether a personal link is currently issued (the hash itself never leaves the repo). */
  hasLink: boolean;
  /** Global rider identity this shop membership belongs to. */
  accountId: string;
  /** invited = waiting for the rider to confirm via the shop link; approved = active member. */
  status: RiderMembershipStatus;
  createdAt: string;
  updatedAt: string;
}

export type RiderMembershipStatus = "invited" | "approved";

/** Global rider identity (one person across shops). */
export interface RiderAccount {
  id: string;
  name: string;
  phone: string;
  avatarUrl: string | null;
  available: boolean;
  availableUpdatedAt: string | null;
  sessionEpoch: number;
  mergedIntoId: string | null;
}

/** A membership as the rider sees it (own shops only). */
export interface RiderShopMembership {
  rider: Rider;
  shopId: string;
  shopName: string;
  shopSlug: string;
}

/** Per-rider payout report row for a date range. */
export interface RiderPayoutRow {
  riderId: string;
  riderName: string;
  trips: number;
  commissionSatang: number;
  codCollectedSatang: number;
}

/** How an online order links to a customer account + remembers the device. */
export const CUSTOMER_LINK_MODES = ["auto", "confirm", "off"] as const;
export type CustomerLinkMode = (typeof CUSTOMER_LINK_MODES)[number];
export function toCustomerLinkMode(v: unknown): CustomerLinkMode {
  return (CUSTOMER_LINK_MODES as readonly unknown[]).includes(v) ? (v as CustomerLinkMode) : "auto";
}

// --- Customer credit ("tab" / ลงบัญชี) ---

/** Shop-issued credit line for one customer (unique per shop + customer). */
export interface CustomerCreditAccount {
  id: string;
  shopId: string;
  customerId: string;
  status: CreditAccountStatus;
  creditLimitSatang: number;
  dueDays: number;
  /** Denormalised Σ ledger; always written together with its ledger row. */
  outstandingSatang: number;
  /** Opt-in: raise the limit after consecutive on-time settled bills. */
  autoIncreaseEnabled: boolean;
  /** Consecutive bills fully settled before/at their due instant. */
  onTimeStreak: number;
  /** Private storage key for the debtor ID-card photo (null = missing). */
  idCardPhotoKey: string | null;
  idCardPhotoUploadedAt: string | null;
  idCardPhotoUploadedBy: string | null;
  idCardConsentAt: string | null;
  idCardConsentVersion: string | null;
  note: string | null;
  openedBy: string | null;
  openedAt: string;
  suspendedAt: string | null;
  suspendedReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export type TabPaymentMethod = "cash" | "promptpay_qr" | "transfer";

/** One money-received event against a credit account (voided, never deleted). */
export interface TabPayment {
  id: string;
  shopId: string;
  customerId: string;
  amountSatang: number;
  method: TabPaymentMethod;
  receiptNo: string | null;
  note: string | null;
  performedBy: string;
  voidedAt: string | null;
  voidedBy: string | null;
  voidReason: string | null;
  createdAt: string;
}

export type CreditLedgerKind = "charge" | "payment" | "adjust" | "writeoff";

/** Immutable credit ledger row (charge positive, payment/writeoff negative). */
export interface CreditLedgerEntry {
  id: string;
  shopId: string;
  customerId: string;
  kind: CreditLedgerKind;
  amountSatang: number;
  balanceAfterSatang: number;
  orderId: string | null;
  paymentId: string | null;
  idempotencyKey: string;
  note: string | null;
  actorUserId: string | null;
  createdAt: string;
}

/** An unpaid tab order plus how much of it is still owed. */
export interface CreditBill {
  orderId: string;
  orderNo: number;
  createdAt: string;
  dueAt: string | null;
  totalSatang: number;
  paidSatang: number;
  outstandingSatang: number;
  overdue: boolean;
  aging: AgingBucket;
}

/** One row of the shop's debtor list. */
export interface CreditDebtor {
  customer: Customer;
  account: CustomerCreditAccount;
  billCount: number;
  oldestDueAt: string | null;
  overdue: boolean;
}

/** One aging bucket of the shop-wide outstanding report. */
export interface CreditAgingBucketTotal {
  bucket: AgingBucket;
  billCount: number;
  customerCount: number;
  outstandingSatang: number;
}

/** Shop-wide outstanding totals, split by how late each bill is. */
export interface CreditAgingSummary {
  totalOutstandingSatang: number;
  totalBills: number;
  totalCustomers: number;
  overdueOutstandingSatang: number;
  overdueBills: number;
  overdueCustomers: number;
  buckets: CreditAgingBucketTotal[];
}

/** Everything the account detail screen needs, in one read model. */
export interface CreditAccountDetail {
  customer: Customer;
  account: CustomerCreditAccount;
  bills: CreditBill[];
  ledger: CreditLedgerEntry[];
  payments: TabPayment[];
}
