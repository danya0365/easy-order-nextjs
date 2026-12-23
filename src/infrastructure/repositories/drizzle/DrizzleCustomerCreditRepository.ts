import "server-only";

import { and, asc, desc, eq, isNotNull, ne, sql } from "drizzle-orm";
import { nanoid } from "nanoid";

import { db, schema } from "@/src/infrastructure/db/client";
import type {
  AppendCreditEntryInput,
  CreateCreditAccountInput,
  CreateTabPaymentInput,
  ICustomerCreditRepository,
  OverdueCreditAccount,
  UpdateCreditAccountInput,
} from "@/src/application/repositories/ICustomerCreditRepository";
import type {
  CreditAgingBucketTotal,
  CreditAgingSummary,
  CreditBill,
  CreditDebtor,
  CreditLedgerEntry,
  Customer,
  CustomerCreditAccount,
  TabPayment,
} from "@/src/domain/entities";
import {
  AGING_BUCKETS,
  agingBucket,
  isOverdue,
  type AgingBucket,
} from "@/src/domain/services/credit-tab";

type AccountRow = typeof schema.customerCreditAccounts.$inferSelect;
type LedgerRow = typeof schema.customerCreditLedger.$inferSelect;
type PaymentRow = typeof schema.tabPayments.$inferSelect;
type CustomerRow = typeof schema.customers.$inferSelect;

function toAccount(r: AccountRow): CustomerCreditAccount {
  return {
    id: r.id,
    shopId: r.shopId,
    customerId: r.customerId,
    status: r.status,
    creditLimitSatang: r.creditLimitSatang,
    dueDays: r.dueDays,
    outstandingSatang: r.outstandingSatang,
    autoIncreaseEnabled: r.autoIncreaseEnabled,
    onTimeStreak: r.onTimeStreak,
    idCardPhotoKey: r.idCardPhotoKey ?? null,
    idCardPhotoUploadedAt: r.idCardPhotoUploadedAt ?? null,
    idCardPhotoUploadedBy: r.idCardPhotoUploadedBy ?? null,
    idCardConsentAt: r.idCardConsentAt ?? null,
    idCardConsentVersion: r.idCardConsentVersion ?? null,
    note: r.note ?? null,
    openedBy: r.openedBy ?? null,
    openedAt: r.openedAt,
    suspendedAt: r.suspendedAt ?? null,
    suspendedReason: r.suspendedReason ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function toEntry(r: LedgerRow): CreditLedgerEntry {
  return {
    id: r.id,
    shopId: r.shopId,
    customerId: r.customerId,
    kind: r.kind,
    amountSatang: r.amountSatang,
    balanceAfterSatang: r.balanceAfterSatang,
    orderId: r.orderId ?? null,
    paymentId: r.paymentId ?? null,
    idempotencyKey: r.idempotencyKey,
    note: r.note ?? null,
    actorUserId: r.actorUserId ?? null,
    createdAt: r.createdAt,
  };
}

function toPayment(r: PaymentRow): TabPayment {
  return {
    id: r.id,
    shopId: r.shopId,
    customerId: r.customerId,
    amountSatang: r.amountSatang,
    method: r.method,
    receiptNo: r.receiptNo ?? null,
    note: r.note ?? null,
    performedBy: r.performedBy,
    voidedAt: r.voidedAt ?? null,
    voidedBy: r.voidedBy ?? null,
    voidReason: r.voidReason ?? null,
    createdAt: r.createdAt,
  };
}

/** Minimal customer shape the tabs UI needs (never exposes CRM notes). */
function toCustomer(r: CustomerRow): Customer {
  return {
    id: r.id,
    shopId: r.shopId,
    phone: r.phone,
    displayName: r.displayName ?? null,
    publicCode: r.publicCode,
    onlineOrderStatus: r.onlineOrderStatus as Customer["onlineOrderStatus"],
    onlineOrderRequestedAt: r.onlineOrderRequestedAt ?? null,
    onlineOrderReviewedAt: r.onlineOrderReviewedAt ?? null,
    onlineOrderReviewedBy: r.onlineOrderReviewedBy ?? null,
    onlineOrderRejectedAt: r.onlineOrderRejectedAt ?? null,
    note: r.note ?? null,
    tags: JSON.parse(r.tags ?? "[]") as string[],
    blockedAt: r.blockedAt ?? null,
    blockedBy: r.blockedBy ?? null,
    newMemberClearedAt: r.newMemberClearedAt ?? null,
    lastDeliveryLat: r.lastDeliveryLat ?? null,
    lastDeliveryLng: r.lastDeliveryLng ?? null,
    lastDeliveryAddress: r.lastDeliveryAddress ?? null,
    lastDeliveryLandmark: r.lastDeliveryLandmark ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export class DrizzleCustomerCreditRepository implements ICustomerCreditRepository {
  async findAccount(
    shopId: string,
    customerId: string,
  ): Promise<CustomerCreditAccount | null> {
    const [r] = await db
      .select()
      .from(schema.customerCreditAccounts)
      .where(
        and(
          eq(schema.customerCreditAccounts.shopId, shopId),
          eq(schema.customerCreditAccounts.customerId, customerId),
        ),
      )
      .limit(1);
    return r ? toAccount(r) : null;
  }

  async listAccounts(shopId: string): Promise<CustomerCreditAccount[]> {
    const rows = await db
      .select()
      .from(schema.customerCreditAccounts)
      .where(eq(schema.customerCreditAccounts.shopId, shopId));
    return rows.map(toAccount);
  }

  async createAccount(input: CreateCreditAccountInput): Promise<CustomerCreditAccount> {
    const [r] = await db
      .insert(schema.customerCreditAccounts)
      .values({
        shopId: input.shopId,
        customerId: input.customerId,
        creditLimitSatang: input.creditLimitSatang,
        dueDays: input.dueDays,
        autoIncreaseEnabled: input.autoIncreaseEnabled ?? false,
        note: input.note ?? null,
        openedBy: input.openedBy,
        idCardPhotoKey: input.idCardPhotoKey,
        idCardPhotoUploadedAt: input.idCardPhotoUploadedAt,
        idCardPhotoUploadedBy: input.idCardPhotoUploadedBy,
        idCardConsentAt: input.idCardConsentAt,
        idCardConsentVersion: input.idCardConsentVersion,
      })
      .returning();
    return toAccount(r);
  }

  async updateAccount(
    shopId: string,
    customerId: string,
    patch: UpdateCreditAccountInput,
  ): Promise<CustomerCreditAccount> {
    const [r] = await db
      .update(schema.customerCreditAccounts)
      .set({
        ...(patch.creditLimitSatang !== undefined
          ? { creditLimitSatang: patch.creditLimitSatang }
          : {}),
        ...(patch.dueDays !== undefined ? { dueDays: patch.dueDays } : {}),
        ...(patch.autoIncreaseEnabled !== undefined
          ? { autoIncreaseEnabled: patch.autoIncreaseEnabled }
          : {}),
        ...(patch.onTimeStreak !== undefined
          ? { onTimeStreak: patch.onTimeStreak }
          : {}),
        ...(patch.note !== undefined ? { note: patch.note } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.suspendedAt !== undefined
          ? { suspendedAt: patch.suspendedAt }
          : {}),
        ...(patch.suspendedReason !== undefined
          ? { suspendedReason: patch.suspendedReason }
          : {}),
        ...(patch.idCardPhotoKey !== undefined
          ? { idCardPhotoKey: patch.idCardPhotoKey }
          : {}),
        ...(patch.idCardPhotoUploadedAt !== undefined
          ? { idCardPhotoUploadedAt: patch.idCardPhotoUploadedAt }
          : {}),
        ...(patch.idCardPhotoUploadedBy !== undefined
          ? { idCardPhotoUploadedBy: patch.idCardPhotoUploadedBy }
          : {}),
        ...(patch.idCardConsentAt !== undefined
          ? { idCardConsentAt: patch.idCardConsentAt }
          : {}),
        ...(patch.idCardConsentVersion !== undefined
          ? { idCardConsentVersion: patch.idCardConsentVersion }
          : {}),
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(schema.customerCreditAccounts.shopId, shopId),
          eq(schema.customerCreditAccounts.customerId, customerId),
        ),
      )
      .returning();
    if (!r) throw new Error("ไม่พบบัญชีเงินเชื่อ");
    return toAccount(r);
  }

  async allIdCardPhotoKeys(): Promise<string[]> {
    const rows = await db
      .select({ key: schema.customerCreditAccounts.idCardPhotoKey })
      .from(schema.customerCreditAccounts)
      .where(isNotNull(schema.customerCreditAccounts.idCardPhotoKey));
    return rows
      .map((r) => r.key)
      .filter((k): k is string => typeof k === "string" && k.length > 0);
  }

  async appendEntry(
    input: AppendCreditEntryInput,
  ): Promise<{ applied: boolean; entry: CreditLedgerEntry | null }> {
    const id = nanoid();
    const now = new Date().toISOString();
    const amount = Math.round(input.amountSatang);
    // One batch = one transaction: ensure the account exists → insert the
    // ledger row unless the idempotency key is taken → move the balance only
    // when OUR row actually landed.
    await db.batch([
      db.run(sql`INSERT INTO customer_credit_accounts
          (id, shop_id, customer_id, status, credit_limit_satang, due_days,
           outstanding_satang, opened_at, created_at, updated_at)
        VALUES (${nanoid()}, ${input.shopId}, ${input.customerId}, 'active', 0, 7,
          0, ${now}, ${now}, ${now})
        ON CONFLICT(shop_id, customer_id) DO NOTHING`),
      db.run(sql`INSERT INTO customer_credit_ledger
          (id, shop_id, customer_id, kind, amount_satang, balance_after_satang,
           order_id, payment_id, idempotency_key, note, actor_user_id, created_at)
        SELECT ${id}, ${input.shopId}, ${input.customerId}, ${input.kind}, ${amount},
          a.outstanding_satang + ${amount}, ${input.orderId ?? null},
          ${input.paymentId ?? null}, ${input.idempotencyKey}, ${input.note ?? null},
          ${input.actorUserId ?? null}, ${now}
        FROM customer_credit_accounts a
        WHERE a.shop_id = ${input.shopId} AND a.customer_id = ${input.customerId}
        ON CONFLICT(idempotency_key) DO NOTHING`),
      db.run(sql`UPDATE customer_credit_accounts
        SET outstanding_satang =
              (SELECT balance_after_satang FROM customer_credit_ledger WHERE id = ${id}),
            updated_at = ${now}
        WHERE shop_id = ${input.shopId} AND customer_id = ${input.customerId}
          AND EXISTS (SELECT 1 FROM customer_credit_ledger WHERE id = ${id})`),
    ]);
    const entry = await this.findEntryByKey(input.idempotencyKey);
    if (entry && entry.id === id) return { applied: true, entry };
    return { applied: false, entry };
  }

  async findEntryByKey(key: string): Promise<CreditLedgerEntry | null> {
    const [r] = await db
      .select()
      .from(schema.customerCreditLedger)
      .where(eq(schema.customerCreditLedger.idempotencyKey, key))
      .limit(1);
    return r ? toEntry(r) : null;
  }

  async listEntriesByPayment(
    shopId: string,
    paymentId: string,
  ): Promise<CreditLedgerEntry[]> {
    const rows = await db
      .select()
      .from(schema.customerCreditLedger)
      .where(
        and(
          eq(schema.customerCreditLedger.shopId, shopId),
          eq(schema.customerCreditLedger.paymentId, paymentId),
        ),
      )
      .orderBy(asc(schema.customerCreditLedger.createdAt));
    return rows.map(toEntry);
  }

  async listLedger(
    shopId: string,
    customerId: string,
    limit = 50,
  ): Promise<CreditLedgerEntry[]> {
    const rows = await db
      .select()
      .from(schema.customerCreditLedger)
      .where(
        and(
          eq(schema.customerCreditLedger.shopId, shopId),
          eq(schema.customerCreditLedger.customerId, customerId),
        ),
      )
      .orderBy(desc(schema.customerCreditLedger.createdAt))
      .limit(Math.min(200, Math.max(1, limit)));
    return rows.map(toEntry);
  }

  async listOpenBills(
    shopId: string,
    customerId: string,
    now: Date = new Date(),
  ): Promise<CreditBill[]> {
    const o = schema.orders;
    const l = schema.customerCreditLedger;
    const rows = await db
      .select({
        orderId: o.id,
        orderNo: o.orderNo,
        createdAt: o.createdAt,
        dueAt: o.dueAt,
        totalSatang: o.totalSatang,
        depositSatang: o.depositSatang,
        settledSatang: sql<number>`COALESCE(-SUM(CASE WHEN ${l.kind} IN ('payment','writeoff','adjust') THEN ${l.amountSatang} ELSE 0 END), 0)`,
      })
      .from(o)
      .leftJoin(l, eq(l.orderId, o.id))
      .where(
        and(
          eq(o.shopId, shopId),
          eq(o.customerId, customerId),
          eq(o.paymentMethod, "tab"),
          ne(o.status, "cancelled"),
        ),
      )
      .groupBy(o.id)
      .orderBy(asc(o.createdAt));
    return rows
      .map((r) => {
        // Prepaid deposit (collected at order time) already covers part of the
        // bill; the ledger tracks the remaining credit (charge = total − deposit).
        const deposit = Math.max(0, Number(r.depositSatang ?? 0));
        const ledgerSettled = Math.max(0, Number(r.settledSatang ?? 0));
        const settled = deposit + ledgerSettled;
        return {
          orderId: r.orderId,
          orderNo: r.orderNo,
          createdAt: r.createdAt,
          dueAt: r.dueAt ?? null,
          totalSatang: r.totalSatang,
          paidSatang: Math.min(r.totalSatang, settled),
          outstandingSatang: Math.max(0, r.totalSatang - settled),
          overdue: isOverdue(r.dueAt ?? null, now),
          aging: agingBucket(r.dueAt ?? null, now),
        };
      })
      .filter((b) => b.outstandingSatang > 0);
  }

  async listDebtors(shopId: string, now: Date = new Date()): Promise<CreditDebtor[]> {
    const a = schema.customerCreditAccounts;
    const c = schema.customers;
    const rows = await db
      .select({ account: a, customer: c })
      .from(a)
      .innerJoin(c, eq(c.id, a.customerId))
      .where(and(eq(a.shopId, shopId), ne(a.status, "closed")))
      .orderBy(desc(a.outstandingSatang));

    // Per-account bills are the source of truth (write-offs/voids are already
    // folded in there), so aggregate in JS rather than duplicating the math.
    const debtors = await Promise.all(
      rows.map(async ({ account, customer }) => {
        const bills = await this.listOpenBills(shopId, account.customerId, now);
        if (bills.length === 0 && account.outstandingSatang <= 0) return null;
        return {
          account: toAccount(account),
          customer: toCustomer(customer),
          billCount: bills.length,
          oldestDueAt: bills[0]?.dueAt ?? null,
          overdue: bills.some((b) => b.overdue),
        } satisfies CreditDebtor;
      }),
    );
    return debtors.filter((d): d is CreditDebtor => d !== null);
  }

  async listOverdueAccounts(now: Date = new Date()): Promise<OverdueCreditAccount[]> {
    const a = schema.customerCreditAccounts;
    const o = schema.orders;
    const iso = now.toISOString();
    const candidates = await db
      .selectDistinct({ shopId: o.shopId, customerId: o.customerId })
      .from(o)
      .innerJoin(a, and(eq(a.shopId, o.shopId), eq(a.customerId, o.customerId)))
      .where(
        and(
          eq(o.paymentMethod, "tab"),
          eq(o.paymentStatus, "unpaid"),
          ne(o.status, "cancelled"),
          isNotNull(o.dueAt),
          sql`${o.dueAt} < ${iso}`,
          eq(a.status, "active"),
        ),
      );

    const out: OverdueCreditAccount[] = [];
    for (const cand of candidates) {
      if (!cand.customerId) continue;
      const [account, bills] = await Promise.all([
        this.findAccount(cand.shopId, cand.customerId),
        this.listOpenBills(cand.shopId, cand.customerId, now),
      ]);
      const overdue = bills.filter((b) => b.overdue);
      if (!account || overdue.length === 0) continue;
      out.push({
        shopId: cand.shopId,
        customerId: cand.customerId,
        accountId: account.id,
        billCount: overdue.length,
        oldestDueAt: overdue[0].dueAt ?? iso,
      });
    }
    return out;
  }

  async agingSummary(
    shopId: string,
    now: Date = new Date(),
  ): Promise<CreditAgingSummary> {
    const a = schema.customerCreditAccounts;
    const rows = await db
      .select({ customerId: a.customerId })
      .from(a)
      .where(and(eq(a.shopId, shopId), ne(a.status, "closed")));

    const buckets = new Map<
      AgingBucket,
      { billCount: number; customers: Set<string>; outstandingSatang: number }
    >(
      AGING_BUCKETS.map((b) => [
        b,
        { billCount: 0, customers: new Set<string>(), outstandingSatang: 0 },
      ]),
    );
    const customers = new Set<string>();
    const overdueCustomers = new Set<string>();
    let totalOutstandingSatang = 0;
    let totalBills = 0;
    let overdueOutstandingSatang = 0;
    let overdueBills = 0;

    for (const { customerId } of rows) {
      const bills = await this.listOpenBills(shopId, customerId, now);
      if (bills.length === 0) continue;
      customers.add(customerId);
      for (const bill of bills) {
        const b = buckets.get(bill.aging);
        if (b) {
          b.billCount += 1;
          b.customers.add(customerId);
          b.outstandingSatang += bill.outstandingSatang;
        }
        totalBills += 1;
        totalOutstandingSatang += bill.outstandingSatang;
        if (bill.overdue) {
          overdueBills += 1;
          overdueOutstandingSatang += bill.outstandingSatang;
          overdueCustomers.add(customerId);
        }
      }
    }

    const totals: CreditAgingBucketTotal[] = AGING_BUCKETS.map((bucket) => {
      const b = buckets.get(bucket)!;
      return {
        bucket,
        billCount: b.billCount,
        customerCount: b.customers.size,
        outstandingSatang: b.outstandingSatang,
      };
    });

    return {
      totalOutstandingSatang,
      totalBills,
      totalCustomers: customers.size,
      overdueOutstandingSatang,
      overdueBills,
      overdueCustomers: overdueCustomers.size,
      buckets: totals,
    };
  }

  async createPayment(input: CreateTabPaymentInput): Promise<TabPayment> {
    const now = new Date().toISOString();
    const stamp = now.slice(0, 10).replace(/-/g, "");
    const [r] = await db
      .insert(schema.tabPayments)
      .values({
        shopId: input.shopId,
        customerId: input.customerId,
        amountSatang: input.amountSatang,
        method: input.method,
        note: input.note ?? null,
        receiptNo: input.receiptNo ?? null,
        performedBy: input.performedBy,
        createdAt: now,
      })
      .returning();
    // Human-friendly receipt number: TAB-YYYYMMDD-<5 chars of the id>.
    if (!input.receiptNo) {
      const receiptNo = `TAB-${stamp}-${r.id.slice(-5).toUpperCase()}`;
      const [updated] = await db
        .update(schema.tabPayments)
        .set({ receiptNo })
        .where(eq(schema.tabPayments.id, r.id))
        .returning();
      return toPayment(updated);
    }
    return toPayment(r);
  }

  async findPayment(shopId: string, id: string): Promise<TabPayment | null> {
    const [r] = await db
      .select()
      .from(schema.tabPayments)
      .where(and(eq(schema.tabPayments.shopId, shopId), eq(schema.tabPayments.id, id)))
      .limit(1);
    return r ? toPayment(r) : null;
  }

  async listPayments(
    shopId: string,
    customerId: string,
    limit = 50,
  ): Promise<TabPayment[]> {
    const rows = await db
      .select()
      .from(schema.tabPayments)
      .where(
        and(
          eq(schema.tabPayments.shopId, shopId),
          eq(schema.tabPayments.customerId, customerId),
        ),
      )
      .orderBy(desc(schema.tabPayments.createdAt))
      .limit(Math.min(200, Math.max(1, limit)));
    return rows.map(toPayment);
  }

  async voidPayment(
    shopId: string,
    id: string,
    voidedBy: string,
    reason: string | null,
  ): Promise<TabPayment | null> {
    const [r] = await db
      .update(schema.tabPayments)
      .set({ voidedAt: new Date().toISOString(), voidedBy, voidReason: reason })
      .where(
        and(
          eq(schema.tabPayments.shopId, shopId),
          eq(schema.tabPayments.id, id),
          sql`${schema.tabPayments.voidedAt} IS NULL`,
        ),
      )
      .returning();
    return r ? toPayment(r) : null;
  }
}
