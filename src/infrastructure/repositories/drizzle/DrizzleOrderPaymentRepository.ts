import "server-only";

import { and, asc, eq, gte, isNull, lt } from "drizzle-orm";
import { db, schema } from "@/src/infrastructure/db/client";
import type { OrderPayment, OrderRefund } from "@/src/domain/entities";
import type {
  CreateOrderPaymentInput,
  CreateOrderRefundInput,
  IOrderPaymentRepository,
} from "@/src/application/repositories/IOrderPaymentRepository";

type PaymentRow = typeof schema.orderPayments.$inferSelect;
type RefundRow = typeof schema.orderRefunds.$inferSelect;

function toPayment(r: PaymentRow): OrderPayment {
  return {
    id: r.id,
    shopId: r.shopId,
    orderId: r.orderId,
    method: r.method,
    amountSatang: r.amountSatang,
    shiftId: r.shiftId ?? null,
    reference: r.reference ?? null,
    performedBy: r.performedBy ?? null,
    voidedAt: r.voidedAt ?? null,
    voidedBy: r.voidedBy ?? null,
    voidReason: r.voidReason ?? null,
    idempotencyKey: r.idempotencyKey,
    createdAt: r.createdAt,
  };
}

function toRefund(r: RefundRow): OrderRefund {
  return {
    id: r.id,
    shopId: r.shopId,
    orderId: r.orderId,
    amountSatang: r.amountSatang,
    reason: r.reason,
    method: r.method,
    shiftId: r.shiftId ?? null,
    performedBy: r.performedBy ?? null,
    createdAt: r.createdAt,
  };
}

export class DrizzleOrderPaymentRepository implements IOrderPaymentRepository {
  async createPayment(
    input: CreateOrderPaymentInput,
  ): Promise<OrderPayment | null> {
    const [r] = await db
      .insert(schema.orderPayments)
      .values({
        shopId: input.shopId,
        orderId: input.orderId,
        method: input.method,
        amountSatang: input.amountSatang,
        shiftId: input.shiftId ?? null,
        reference: input.reference ?? null,
        performedBy: input.performedBy ?? null,
        idempotencyKey: input.idempotencyKey,
        ...(input.createdAt ? { createdAt: input.createdAt } : {}),
      })
      .onConflictDoNothing({ target: schema.orderPayments.idempotencyKey })
      .returning();
    return r ? toPayment(r) : null;
  }

  async findPaymentByIdempotencyKey(
    shopId: string,
    idempotencyKey: string,
  ): Promise<OrderPayment | null> {
    const r = await db.query.orderPayments.findFirst({
      where: and(
        eq(schema.orderPayments.shopId, shopId),
        eq(schema.orderPayments.idempotencyKey, idempotencyKey),
      ),
    });
    return r ? toPayment(r) : null;
  }

  async listPaymentsByOrder(
    shopId: string,
    orderId: string,
  ): Promise<OrderPayment[]> {
    const rows = await db
      .select()
      .from(schema.orderPayments)
      .where(
        and(
          eq(schema.orderPayments.shopId, shopId),
          eq(schema.orderPayments.orderId, orderId),
        ),
      )
      .orderBy(asc(schema.orderPayments.createdAt), asc(schema.orderPayments.id));
    return rows.map(toPayment);
  }

  async listActivePaymentsByOrder(
    shopId: string,
    orderId: string,
  ): Promise<OrderPayment[]> {
    const rows = await db
      .select()
      .from(schema.orderPayments)
      .where(
        and(
          eq(schema.orderPayments.shopId, shopId),
          eq(schema.orderPayments.orderId, orderId),
          isNull(schema.orderPayments.voidedAt),
        ),
      )
      .orderBy(asc(schema.orderPayments.createdAt), asc(schema.orderPayments.id));
    return rows.map(toPayment);
  }

  async sumActivePaymentsByOrder(
    shopId: string,
    orderId: string,
  ): Promise<number> {
    const rows = await this.listActivePaymentsByOrder(shopId, orderId);
    return rows.reduce((s, p) => s + p.amountSatang, 0);
  }

  async sumCashByShift(shopId: string, shiftId: string): Promise<number> {
    const rows = await db
      .select({ amount: schema.orderPayments.amountSatang })
      .from(schema.orderPayments)
      .where(
        and(
          eq(schema.orderPayments.shopId, shopId),
          eq(schema.orderPayments.shiftId, shiftId),
          eq(schema.orderPayments.method, "cash"),
          isNull(schema.orderPayments.voidedAt),
        ),
      );
    return rows.reduce((s, r) => s + r.amount, 0);
  }

  async voidPayment(
    shopId: string,
    id: string,
    input: { voidedBy?: string | null; voidReason: string; voidedAt?: string },
  ): Promise<OrderPayment | null> {
    const [r] = await db
      .update(schema.orderPayments)
      .set({
        voidedAt: input.voidedAt ?? new Date().toISOString(),
        voidedBy: input.voidedBy ?? null,
        voidReason: input.voidReason,
      })
      .where(
        and(
          eq(schema.orderPayments.shopId, shopId),
          eq(schema.orderPayments.id, id),
          isNull(schema.orderPayments.voidedAt),
        ),
      )
      .returning();
    return r ? toPayment(r) : null;
  }

  async listPaymentsBetween(
    shopId: string,
    fromISO: string,
    toISO: string,
  ): Promise<OrderPayment[]> {
    const rows = await db
      .select()
      .from(schema.orderPayments)
      .where(
        and(
          eq(schema.orderPayments.shopId, shopId),
          isNull(schema.orderPayments.voidedAt),
          gte(schema.orderPayments.createdAt, fromISO),
          lt(schema.orderPayments.createdAt, toISO),
        ),
      )
      .orderBy(asc(schema.orderPayments.createdAt), asc(schema.orderPayments.id));
    return rows.map(toPayment);
  }

  async createRefund(input: CreateOrderRefundInput): Promise<OrderRefund> {
    const [r] = await db
      .insert(schema.orderRefunds)
      .values({
        shopId: input.shopId,
        orderId: input.orderId,
        amountSatang: input.amountSatang,
        reason: input.reason,
        method: input.method,
        shiftId: input.shiftId ?? null,
        performedBy: input.performedBy ?? null,
        ...(input.createdAt ? { createdAt: input.createdAt } : {}),
      })
      .returning();
    return toRefund(r);
  }

  async listRefundsByOrder(
    shopId: string,
    orderId: string,
  ): Promise<OrderRefund[]> {
    const rows = await db
      .select()
      .from(schema.orderRefunds)
      .where(
        and(
          eq(schema.orderRefunds.shopId, shopId),
          eq(schema.orderRefunds.orderId, orderId),
        ),
      )
      .orderBy(asc(schema.orderRefunds.createdAt), asc(schema.orderRefunds.id));
    return rows.map(toRefund);
  }

  async sumRefundsByOrder(shopId: string, orderId: string): Promise<number> {
    const rows = await this.listRefundsByOrder(shopId, orderId);
    return rows.reduce((s, r) => s + r.amountSatang, 0);
  }

  async listRefundsBetween(
    shopId: string,
    fromISO: string,
    toISO: string,
  ): Promise<OrderRefund[]> {
    const rows = await db
      .select()
      .from(schema.orderRefunds)
      .where(
        and(
          eq(schema.orderRefunds.shopId, shopId),
          gte(schema.orderRefunds.createdAt, fromISO),
          lt(schema.orderRefunds.createdAt, toISO),
        ),
      )
      .orderBy(asc(schema.orderRefunds.createdAt), asc(schema.orderRefunds.id));
    return rows.map(toRefund);
  }

  async sumCashRefundsByShift(shopId: string, shiftId: string): Promise<number> {
    const rows = await db
      .select({ amount: schema.orderRefunds.amountSatang })
      .from(schema.orderRefunds)
      .where(
        and(
          eq(schema.orderRefunds.shopId, shopId),
          eq(schema.orderRefunds.shiftId, shiftId),
          eq(schema.orderRefunds.method, "cash"),
        ),
      );
    return rows.reduce((s, r) => s + r.amount, 0);
  }
}
