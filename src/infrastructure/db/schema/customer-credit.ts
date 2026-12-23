import { sqliteTable, text, integer, index, uniqueIndex } from "drizzle-orm/sqlite-core";
import { id, createdAt, updatedAt } from "./_shared";
import { shops } from "./shops";
import { customers } from "./customers";
import { orders } from "./orders";
import { users } from "./users";

export const CREDIT_ACCOUNT_STATUSES = ["active", "suspended", "closed"] as const;
export type CreditAccountStatus = (typeof CREDIT_ACCOUNT_STATUSES)[number];

/**
 * Shop-issued credit line ("ลงบัญชี" / tab) for one customer. The shop opens it
 * and sets the cap + due window; the customer may then order on account until
 * the cap or the due date is reached.
 */
export const customerCreditAccounts = sqliteTable(
  "customer_credit_accounts",
  {
    id: id(),
    shopId: text()
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    customerId: text()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    status: text({ enum: CREDIT_ACCOUNT_STATUSES }).notNull().default("active"),
    /** 0 = no credit allowed (effectively closed until raised). */
    creditLimitSatang: integer().notNull().default(0),
    /** Days from the order date until the bill is due. */
    dueDays: integer().notNull().default(7),
    /** Denormalised outstanding, always written with its ledger row. */
    outstandingSatang: integer().notNull().default(0),
    /** Opt-in: raise the limit after consecutive on-time settled bills. */
    autoIncreaseEnabled: integer({ mode: "boolean" }).notNull().default(false),
    /** Consecutive bills fully settled before/at their due instant. */
    onTimeStreak: integer().notNull().default(0),
    /**
     * Private storage key for the debtor's ID-card photo (PDPA-restricted:
     * served only through the owner/admin-gated route, never public).
     * Null on accounts created before the requirement or after removal.
     */
    idCardPhotoKey: text(),
    idCardPhotoUploadedAt: text(),
    idCardPhotoUploadedBy: text().references(() => users.id, {
      onDelete: "set null",
    }),
    /** When the shop recorded the debtor's notice/consent for this photo. */
    idCardConsentAt: text(),
    /** Version of the PDPA notice/consent text the debtor agreed to. */
    idCardConsentVersion: text(),
    note: text(),
    openedBy: text().references(() => users.id, { onDelete: "set null" }),
    openedAt: text().notNull().$defaultFn(() => new Date().toISOString()),
    suspendedAt: text(),
    suspendedReason: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("customer_credit_accounts_shop_customer_unique").on(
      t.shopId,
      t.customerId,
    ),
    index("customer_credit_accounts_shop_status_idx").on(t.shopId, t.status),
  ],
);

export const TAB_PAYMENT_METHODS = ["cash", "promptpay_qr", "transfer"] as const;
export type TabPaymentMethod = (typeof TAB_PAYMENT_METHODS)[number];

/**
 * One money-received event against a credit account (may cover several bills,
 * partially or fully). Rows are voided, never deleted, so the ledger stays
 * auditable.
 */
export const tabPayments = sqliteTable(
  "tab_payments",
  {
    id: id(),
    shopId: text()
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    customerId: text()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    amountSatang: integer().notNull(),
    method: text({ enum: TAB_PAYMENT_METHODS }).notNull(),
    receiptNo: text(),
    note: text(),
    performedBy: text()
      .notNull()
      .references(() => users.id),
    voidedAt: text(),
    voidedBy: text(),
    voidReason: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index("tab_payments_shop_created_idx").on(t.shopId, t.createdAt),
    index("tab_payments_customer_created_idx").on(t.customerId, t.createdAt),
  ],
);

export const CREDIT_LEDGER_KINDS = ["charge", "payment", "adjust", "writeoff"] as const;
export type CreditLedgerKind = (typeof CREDIT_LEDGER_KINDS)[number];

/**
 * Immutable credit ledger. `outstanding = Σ amountSatang` per account; the
 * account row carries the same number denormalised for cheap reads.
 */
export const customerCreditLedger = sqliteTable(
  "customer_credit_ledger",
  {
    id: id(),
    shopId: text()
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    customerId: text()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    kind: text({ enum: CREDIT_LEDGER_KINDS }).notNull(),
    /** Signed: charge/adjust-up positive, payment/writeoff negative. */
    amountSatang: integer().notNull(),
    balanceAfterSatang: integer().notNull(),
    orderId: text().references(() => orders.id, { onDelete: "set null" }),
    paymentId: text().references(() => tabPayments.id, { onDelete: "set null" }),
    /** Makes retries idempotent: charge:<orderId>, pay:<paymentId>:<orderId>, … */
    idempotencyKey: text().notNull(),
    note: text(),
    actorUserId: text().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("customer_credit_ledger_idem_unique").on(t.idempotencyKey),
    index("customer_credit_ledger_shop_created_idx").on(t.shopId, t.createdAt),
    index("customer_credit_ledger_customer_created_idx").on(
      t.customerId,
      t.createdAt,
    ),
    index("customer_credit_ledger_order_idx").on(t.orderId),
  ],
);
