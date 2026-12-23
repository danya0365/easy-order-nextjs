import { randomBytes } from "node:crypto";
import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { id, createdAt, updatedAt } from "./_shared";
import { shopCategories } from "./shop-categories";

export const SHOP_STATUSES = ["active", "suspended_by_admin"] as const;
export type ShopStatus = (typeof SHOP_STATUSES)[number];

export const shops = sqliteTable(
  "shops",
  {
    id: id(),
    name: text().notNull(),
    // Used in the public URL / kiosk activation: /kiosk?shop=[slug]
    slug: text().notNull().unique(),
    // Manual platform-level suspension; billing-derived suspension is computed, not stored.
    status: text({ enum: SHOP_STATUSES }).notNull().default("active"),
    // Optional shop type (cafe, bakery, ...) for the public directory filter.
    categoryId: text().references(() => shopCategories.id, {
      onDelete: "set null",
    }),
    // Optional storefront logo shown in the kiosk header (public URL).
    logoUrl: text(),
    // PromptPay target (mobile / tax id / e-wallet) used to render the order-payment QR.
    promptpayTarget: text(),
    // Bcrypt hash of the kiosk PIN — required to enter/exit kiosk mode on a device.
    kioskPinHash: text(),
    // Self-service mode: customers pay themselves and tap "ชำระเงินแล้ว" on the
    // kiosk, which marks the order paid + completed (no staff at the counter).
    selfService: integer({ mode: "boolean" }).notNull().default(false),
    // Online ordering: customers order by themselves from the web (outside the kiosk).
    onlineOrderingEnabled: integer({ mode: "boolean" }).notNull().default(false),
    // Fulfillment toggles for online orders (kiosk always offers pickup/dine-in).
    pickupEnabled: integer({ mode: "boolean" }).notNull().default(true),
    deliveryEnabled: integer({ mode: "boolean" }).notNull().default(false),
    // Delivery charge in satang added to the order total when delivered.
    deliveryFeeSatang: integer().notNull().default(0),
    // Free-form delivery instructions shown to the customer on the order form.
    deliveryNotes: text(),
    // Minimum subtotal (satang) for an online order; null = no minimum.
    minOrderSatang: integer(),
    // Daily-fee billing: business-day cutoff "HH:MM" (Asia/Bangkok) override.
    // Admin-only; null = platform default. Not part of the Shop entity so owner
    // settings can never write it.
    billingCutoffTime: text(),
    // Admin per-shop switch for menu options/add-ons (effective = platform && this).
    menuOptionsAllowedByAdmin: integer({ mode: "boolean" }).notNull().default(false),
    // Platform admin must allow loyalty before the shop can enable the module.
    loyaltyAllowedByAdmin: integer({ mode: "boolean" }).notNull().default(false),
    // Shop-level module toggle. Effective = loyaltyAllowedByAdmin && loyaltyEnabled.
    loyaltyEnabled: integer({ mode: "boolean" }).notNull().default(false),
    // Promotions module gates (mirror loyalty). Effective = allowed && enabled.
    promotionsAllowedByAdmin: integer({ mode: "boolean" }).notNull().default(false),
    promotionsEnabled: integer({ mode: "boolean" }).notNull().default(false),
    // Document printing service gates. Effective = allowed && enabled.
    // Admin allows by default so shops can toggle directly; admin can still deny.
    printAllowedByAdmin: integer({ mode: "boolean" }).notNull().default(true),
    printEnabled: integer({ mode: "boolean" }).notNull().default(false),
    // Retail (drinks/snacks) module gates. Effective = allowed && enabled.
    retailAllowedByAdmin: integer({ mode: "boolean" }).notNull().default(true),
    retailEnabled: integer({ mode: "boolean" }).notNull().default(false),
    // Rental (PS5 / hourly equipment) module gates. Effective = allowed && enabled.
    rentalAllowedByAdmin: integer({ mode: "boolean" }).notNull().default(true),
    rentalEnabled: integer({ mode: "boolean" }).notNull().default(false),
    // Lucky Draw rewards module gates. Effective = allowed && enabled.
    luckyDrawAllowedByAdmin: integer({ mode: "boolean" }).notNull().default(true),
    luckyDrawEnabled: integer({ mode: "boolean" }).notNull().default(false),
    // Public booking workflow: require shop approval before a booking is confirmed.
    rentalBookingRequireApproval: integer({ mode: "boolean" })
      .notNull()
      .default(false),
    // Public booking deposit in satang (0 = no deposit). Paid via PromptPay QR
    // and confirmed by staff before the booking is confirmed.
    rentalBookingDepositSatang: integer().notNull().default(0),
    // Per-kind toggles (only meaningful when the module is effective).
    stampCardEnabled: integer({ mode: "boolean" }).notNull().default(false),
    spendPointsEnabled: integer({ mode: "boolean" }).notNull().default(false),
    // Shop toggle for membership OTP verification (default OFF — no SMS cost yet).
    memberOtpEnabled: integer({ mode: "boolean" }).notNull().default(false),
    // Online order → customer account linking: auto | confirm | off (default auto).
    customerLinkMode: text().notNull().default("auto"),
    // Revocable secret embedded in the permanent static QR (`/s/{slug}/join?k=`).
    staticJoinToken: text().$defaultFn(() =>
      randomBytes(24).toString("base64url"),
    ),
    staticJoinTokenRotatedAt: text(),
    // Shop toggle: pause NEW static-QR member signups (existing members unaffected).
    memberSignupPaused: integer({ mode: "boolean" }).notNull().default(false),
    // Per-shop membership policy overrides (NULL = default, see member-policy.ts).
    memberOrderCapThb: integer(),
    memberMaxOpenOrders: integer(),
    memberSignupsPerDay: integer(),
    memberMaxPending: integer(),
    memberPendingExpiryHours: integer(),
    memberRejectCooldownDays: integer(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("shops_slug_idx").on(t.slug),
    index("shops_category_idx").on(t.categoryId),
  ],
);
