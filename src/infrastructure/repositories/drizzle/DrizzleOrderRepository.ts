import "server-only";

import { parseOrderLineOptions } from "@/src/domain/services/menu-options";

import { and, asc, count, desc, eq, gte, inArray, lt, ne, or, sql } from "drizzle-orm";
import { db, schema } from "@/src/infrastructure/db/client";
import type {
  DeliveryStatus,
  OrderItem,
  OrderLineKind,
  OrderPaymentMethod,
  OrderStatus,
  OrderWithItems,
} from "@/src/domain/entities";
import type {
  CreateOrderInput,
  IOrderRepository,
  RiderJobScope,
} from "@/src/application/repositories/IOrderRepository";
import type { Page, PageOpts } from "@/src/application/repositories/pagination";
import { decodeCursor } from "@/src/application/repositories/pagination";
import { cursorWhere, toPage } from "./_cursor";

type OrderRow = typeof schema.orders.$inferSelect;
type ItemRow = typeof schema.orderItems.$inferSelect;

const ACTIVE_STATUSES: OrderStatus[] = ["pending", "preparing", "ready"];
const FINISHED_STATUSES: OrderStatus[] = ["completed", "cancelled"];

function parseLineMetadata(json: string | null): Record<string, unknown> | null {
  if (!json) return null;
  try {
    const parsed: unknown = JSON.parse(json);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function toItem(r: ItemRow): OrderItem {
  return {
    id: r.id,
    orderId: r.orderId,
    shopId: r.shopId,
    menuItemId: r.menuItemId,
    nameSnapshot: r.nameSnapshot,
    unitPriceSatang: r.unitPriceSatang,
    quantity: r.quantity,
    lineTotalSatang: r.lineTotalSatang,
    lineKind: (r.lineKind ?? "menu") as OrderLineKind,
    refId: r.refId ?? null,
    metadata: parseLineMetadata(r.metadataJson ?? null),
    unitCostSatang: r.unitCostSatang ?? null,
    bonusPointsSnapshot: r.bonusPointsSnapshot,
    options: parseOrderLineOptions(r.optionsJson),
  };
}

function toOrder(r: OrderRow, items: OrderItem[]): OrderWithItems {
  return {
    id: r.id,
    shopId: r.shopId,
    orderNo: r.orderNo,
    saleType: r.saleType ?? "food",
    status: r.status,
    paymentMethod: r.paymentMethod,
    paymentStatus: r.paymentStatus,
    subtotalSatang: r.subtotalSatang,
    totalSatang: r.totalSatang,
    discountSatang: r.discountSatang ?? 0,
    shiftId: r.shiftId ?? null,
    depositSatang: r.depositSatang,
    channel: r.channel,
    fulfillmentType: r.fulfillmentType,
    deliveryAddress: r.deliveryAddress,
    deliveryLat: r.deliveryLat ?? null,
    deliveryLng: r.deliveryLng ?? null,
    deliveryLandmark: r.deliveryLandmark ?? null,
    note: r.note,
    customerId: r.customerId,
    customerName: r.customerName,
    customerPhone: r.customerPhone,
    performedBy: r.performedBy,
    riderId: r.riderId ?? null,
    deliveryStatus: r.deliveryStatus ?? null,
    assignedAt: r.assignedAt ?? null,
    pickedUpAt: r.pickedUpAt ?? null,
    deliveredAt: r.deliveredAt ?? null,
    codCollected: !!r.codCollected,
    riderCommissionSatang: r.riderCommissionSatang ?? null,
    paidAt: r.paidAt,
    dueAt: r.dueAt ?? null,
    readyAt: r.readyAt,
    completedAt: r.completedAt,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    items,
  };
}

/** Start-of-today in Bangkok (UTC+7), as a UTC ISO string, for the daily order number. */
function startOfBangkokDayISO(now: Date): string {
  const bkk = new Date(now.getTime() + 7 * 3600_000);
  const y = bkk.getUTCFullYear();
  const m = bkk.getUTCMonth();
  const d = bkk.getUTCDate();
  // 00:00 Bangkok == 17:00 the previous day UTC.
  return new Date(Date.UTC(y, m, d, -7, 0, 0)).toISOString();
}

/** Resolve performedBy user ids → email for the queue/history views (one batched query). */
async function loadPerformerEmails(
  ids: (string | null)[],
): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  const map = new Map<string, string>();
  if (unique.length === 0) return map;
  const rows = await db.query.users.findMany({
    where: inArray(schema.users.id, unique),
  });
  for (const r of rows) map.set(r.id, r.email);
  return map;
}

async function loadItems(orderIds: string[]): Promise<Map<string, OrderItem[]>> {
  const map = new Map<string, OrderItem[]>();
  if (orderIds.length === 0) return map;
  const rows = await db.query.orderItems.findMany({
    where: inArray(schema.orderItems.orderId, orderIds),
    orderBy: asc(schema.orderItems.id),
  });
  for (const r of rows) {
    const item = toItem(r);
    const list = map.get(item.orderId) ?? [];
    list.push(item);
    map.set(item.orderId, list);
  }
  return map;
}

export class DrizzleOrderRepository implements IOrderRepository {
  async create(input: CreateOrderInput): Promise<OrderWithItems> {
    if (input.items.length === 0) throw new Error("ออเดอร์ต้องมีอย่างน้อย 1 รายการ");

    const lines = input.items.map((i) => ({
      ...i,
      lineTotalSatang: i.unitPriceSatang * i.quantity,
    }));
    const subtotalSatang = lines.reduce((s, l) => s + l.lineTotalSatang, 0);
    const discountSatang = input.discountSatang ?? 0;
    if (!Number.isInteger(discountSatang) || discountSatang < 0) {
      throw new Error("ส่วนลดไม่ถูกต้อง");
    }
    const gross = subtotalSatang + (input.deliveryFeeSatang ?? 0);
    if (discountSatang > gross) throw new Error("ส่วนลดเกินยอดรวม");
    const totalSatang = gross - discountSatang;

    // Order + items + retail stock deduction happen in ONE transaction: a
    // failed stock check rolls the whole sale back (never oversell).
    return db.transaction(async (tx) => {
      // Next per-shop daily order number (low-concurrency kiosk; good enough).
      const [c] = await tx
        .select({ value: count() })
        .from(schema.orders)
        .where(
          and(
            eq(schema.orders.shopId, input.shopId),
            gte(schema.orders.createdAt, startOfBangkokDayISO(new Date())),
          ),
        );
      const orderNo = (c?.value ?? 0) + 1;

      const [orderRow] = await tx
        .insert(schema.orders)
        .values({
          shopId: input.shopId,
          orderNo,
          saleType: input.saleType ?? "food",
          paymentMethod: input.paymentMethod,
          subtotalSatang,
          totalSatang,
          discountSatang,
          shiftId: input.shiftId ?? null,
          depositSatang: input.depositSatang ?? 0,
          note: input.note ?? null,
          customerId: input.customerId ?? null,
          customerName: input.customerName ?? null,
          customerPhone: input.customerPhone ?? null,
          performedBy: input.performedBy ?? null,
          channel: input.channel ?? "kiosk",
          fulfillmentType: input.fulfillmentType ?? "pickup",
          dueAt: input.dueAt ?? null,
          deliveryAddress: input.deliveryAddress ?? null,
          deliveryLat: input.deliveryLat ?? null,
          deliveryLng: input.deliveryLng ?? null,
          deliveryLandmark: input.deliveryLandmark ?? null,
        })
        .returning();

      // Snapshot retail unit costs from the DB (never trust client input) so
      // historical profit reports stay stable when product costs change later.
      const productIds = [
        ...new Set(
          lines
            .filter((l) => l.lineKind === "product" && l.refId)
            .map((l) => l.refId as string),
        ),
      ];
      const productMap = new Map<
        string,
        typeof schema.products.$inferSelect
      >();
      if (productIds.length > 0) {
        const productRows = await tx
          .select()
          .from(schema.products)
          .where(
            and(
              eq(schema.products.shopId, input.shopId),
              inArray(schema.products.id, productIds),
            ),
          );
        for (const row of productRows) productMap.set(row.id, row);
      }
      const menuItemIds = [
        ...new Set(
          lines
            .filter(
              (l) =>
                (l.lineKind ?? "menu") === "menu" && !!l.menuItemId,
            )
            .map((l) => l.menuItemId as string),
        ),
      ];
      const menuCostMap = new Map<string, number | null>();
      if (menuItemIds.length > 0) {
        const menuRows = await tx
          .select({
            id: schema.menuItems.id,
            costSatang: schema.menuItems.costSatang,
          })
          .from(schema.menuItems)
          .where(
            and(
              eq(schema.menuItems.shopId, input.shopId),
              inArray(schema.menuItems.id, menuItemIds),
            ),
          );
        for (const row of menuRows) {
          menuCostMap.set(row.id, row.costSatang ?? null);
        }
      }

      const itemRows = await tx
        .insert(schema.orderItems)
        .values(
          lines.map((l) => ({
            orderId: orderRow.id,
            shopId: input.shopId,
            menuItemId: l.menuItemId,
            lineKind: l.lineKind ?? "menu",
            refId: l.refId ?? null,
            metadataJson: l.metadata ? JSON.stringify(l.metadata) : null,
            nameSnapshot: l.nameSnapshot,
            unitPriceSatang: l.unitPriceSatang,
            quantity: l.quantity,
            lineTotalSatang: l.lineTotalSatang,
            unitCostSatang:
              l.lineKind === "product" && l.refId
                ? (productMap.get(l.refId)?.costSatang ?? null)
                : (l.lineKind ?? "menu") === "menu" && l.menuItemId
                  ? (menuCostMap.get(l.menuItemId) ?? null)
                  : null,
            bonusPointsSnapshot: l.bonusPointsSnapshot ?? 0,
            optionsJson: l.options?.length ? JSON.stringify(l.options) : null,
          })),
        )
        .returning();

      // Retail lines: deduct stock atomically + append the sale movement.
      for (const [idx, l] of lines.entries()) {
        if (l.lineKind !== "product" || !l.refId) continue;
        const itemRow = itemRows[idx];
        const product = productMap.get(l.refId);
        if (!product) throw new Error("ไม่พบสินค้าที่เลือกในร้านนี้");
        if (!product.trackStock) continue;

        const [updated] = await tx
          .update(schema.products)
          .set({
            stockQty: sql`${schema.products.stockQty} - ${l.quantity}`,
            updatedAt: new Date().toISOString(),
          })
          .where(
            and(
              eq(schema.products.shopId, input.shopId),
              eq(schema.products.id, product.id),
              sql`${schema.products.stockQty} >= ${l.quantity}`,
            ),
          )
          .returning();
        if (!updated) {
          throw new Error(`"${product.name}" สต็อกไม่พอ (เหลือ ${product.stockQty})`);
        }

        await tx.insert(schema.inventoryMovements).values({
          shopId: input.shopId,
          productId: product.id,
          productNameSnapshot: product.name,
          type: "sale",
          qtyDelta: -l.quantity,
          balanceAfter: updated.stockQty,
          unitCostSatang: product.costSatang ?? null,
          orderId: orderRow.id,
          orderItemId: itemRow.id,
          performedBy: input.performedBy ?? null,
          idempotencyKey: `sale:${itemRow.id}`,
        });
      }

      return toOrder(orderRow, itemRows.map(toItem));
    });
  }

  async findById(shopId: string, id: string): Promise<OrderWithItems | null> {
    const r = await db.query.orders.findFirst({
      where: and(eq(schema.orders.shopId, shopId), eq(schema.orders.id, id)),
    });
    if (!r) return null;
    const items = await loadItems([r.id]);
    return toOrder(r, items.get(r.id) ?? []);
  }

  async listActiveByShop(shopId: string): Promise<OrderWithItems[]> {
    const rows = await db.query.orders.findMany({
      where: and(
        eq(schema.orders.shopId, shopId),
        inArray(schema.orders.status, ACTIVE_STATUSES),
      ),
      orderBy: asc(schema.orders.createdAt),
    });
    const [items, performers] = await Promise.all([
      loadItems(rows.map((r) => r.id)),
      loadPerformerEmails(rows.map((r) => r.performedBy)),
    ]);
    return rows.map((r) => ({
      ...toOrder(r, items.get(r.id) ?? []),
      performedByEmail: r.performedBy ? performers.get(r.performedBy) ?? null : null,
    }));
  }

  async pageHistoryByShop(
    shopId: string,
    opts: PageOpts = {},
  ): Promise<Page<OrderWithItems>> {
    const limit = opts.limit ?? 20;
    const cur = decodeCursor(opts.cursor);
    const rows = await db.query.orders.findMany({
      where: and(
        eq(schema.orders.shopId, shopId),
        inArray(schema.orders.status, FINISHED_STATUSES),
        cursorWhere(schema.orders.createdAt, schema.orders.id, cur),
      ),
      orderBy: [desc(schema.orders.createdAt), desc(schema.orders.id)],
      limit: limit + 1,
    });
    const page = toPage(rows, limit);
    const [items, performers] = await Promise.all([
      loadItems(page.items.map((r) => r.id)),
      loadPerformerEmails(page.items.map((r) => r.performedBy)),
    ]);
    return {
      items: page.items.map((r) => ({
        ...toOrder(r, items.get(r.id) ?? []),
        performedByEmail: r.performedBy
          ? performers.get(r.performedBy) ?? null
          : null,
      })),
      nextCursor: page.nextCursor,
    };
  }

  async pageByCustomer(
    shopId: string,
    customerId: string,
    opts: PageOpts = {},
  ): Promise<Page<OrderWithItems>> {
    const limit = opts.limit ?? 20;
    const cur = decodeCursor(opts.cursor);
    const rows = await db.query.orders.findMany({
      where: and(
        eq(schema.orders.shopId, shopId),
        eq(schema.orders.customerId, customerId),
        cursorWhere(schema.orders.createdAt, schema.orders.id, cur),
      ),
      orderBy: [desc(schema.orders.createdAt), desc(schema.orders.id)],
      limit: limit + 1,
    });
    const items = await loadItems(rows.map((r) => r.id));
    const page = toPage(rows, limit);
    return {
      items: page.items.map((r) => toOrder(r, items.get(r.id) ?? [])),
      nextCursor: page.nextCursor,
    };
  }

  async setStatus(
    shopId: string,
    id: string,
    status: OrderStatus,
  ): Promise<OrderWithItems> {
    const now = new Date().toISOString();
    const [r] = await db
      .update(schema.orders)
      .set({
        status,
        ...(status === "ready" ? { readyAt: now } : {}),
        ...(status === "completed" ? { completedAt: now } : {}),
      })
      .where(and(eq(schema.orders.shopId, shopId), eq(schema.orders.id, id)))
      .returning();
    if (!r) throw new Error("ไม่พบออเดอร์ในร้านนี้");
    const items = await loadItems([r.id]);
    return toOrder(r, items.get(r.id) ?? []);
  }

  async markPaid(shopId: string, id: string): Promise<OrderWithItems> {
    const [r] = await db
      .update(schema.orders)
      .set({ paymentStatus: "paid", paidAt: new Date().toISOString() })
      .where(and(eq(schema.orders.shopId, shopId), eq(schema.orders.id, id)))
      .returning();
    if (!r) throw new Error("ไม่พบออเดอร์ในร้านนี้");
    const items = await loadItems([r.id]);
    return toOrder(r, items.get(r.id) ?? []);
  }

  async setPaymentMethod(
    shopId: string,
    id: string,
    method: OrderPaymentMethod,
  ): Promise<OrderWithItems> {
    const [r] = await db
      .update(schema.orders)
      .set({ paymentMethod: method })
      .where(and(eq(schema.orders.shopId, shopId), eq(schema.orders.id, id)))
      .returning();
    if (!r) throw new Error("ไม่พบออเดอร์ในร้านนี้");
    const items = await loadItems([r.id]);
    return toOrder(r, items.get(r.id) ?? []);
  }

  /**
   * Reopen a bill (used when a tab payment is voided). Loyalty points already
   * awarded are intentionally NOT clawed back.
   */
  async markUnpaid(shopId: string, id: string): Promise<OrderWithItems> {
    const [r] = await db
      .update(schema.orders)
      .set({ paymentStatus: "unpaid", paidAt: null })
      .where(and(eq(schema.orders.shopId, shopId), eq(schema.orders.id, id)))
      .returning();
    if (!r) throw new Error("ไม่พบออเดอร์ในร้านนี้");
    const items = await loadItems([r.id]);
    return toOrder(r, items.get(r.id) ?? []);
  }

  async listByCreatedRange(
    shopId: string,
    fromISO: string,
    toISO: string,
  ): Promise<OrderWithItems[]> {
    const rows = await db.query.orders.findMany({
      where: and(
        eq(schema.orders.shopId, shopId),
        gte(schema.orders.createdAt, fromISO),
        lt(schema.orders.createdAt, toISO),
      ),
      orderBy: [asc(schema.orders.createdAt), asc(schema.orders.id)],
      limit: 1000,
    });
    const items = await loadItems(rows.map((r) => r.id));
    return rows.map((r) => toOrder(r, items.get(r.id) ?? []));
  }

  async countUnpaidByShift(shopId: string, shiftId: string): Promise<number> {
    const [c] = await db
      .select({ value: count() })
      .from(schema.orders)
      .where(
        and(
          eq(schema.orders.shopId, shopId),
          eq(schema.orders.shiftId, shiftId),
          eq(schema.orders.paymentStatus, "unpaid"),
          ne(schema.orders.status, "cancelled"),
        ),
      );
    return c?.value ?? 0;
  }

  async countBillableBetween(
    shopId: string,
    fromISO: string,
    toISO: string,
  ): Promise<number> {
    const [c] = await db
      .select({ value: count() })
      .from(schema.orders)
      .where(
        and(
          eq(schema.orders.shopId, shopId),
          ne(schema.orders.status, "cancelled"),
          gte(schema.orders.createdAt, fromISO),
          lt(schema.orders.createdAt, toISO),
        ),
      );
    return c?.value ?? 0;
  }

  async countByShop(shopId: string): Promise<number> {
    const [c] = await db
      .select({ value: count() })
      .from(schema.orders)
      .where(eq(schema.orders.shopId, shopId));
    return c?.value ?? 0;
  }

  async customerOrderStats(
    shopId: string,
    customerId: string,
  ): Promise<{ open: number; finished: number }> {
    const rows = await db
      .select({
        status: schema.orders.status,
        paymentStatus: schema.orders.paymentStatus,
      })
      .from(schema.orders)
      .where(
        and(
          eq(schema.orders.shopId, shopId),
          eq(schema.orders.customerId, customerId),
        ),
      );
    let open = 0;
    let finished = 0;
    for (const r of rows) {
      if (r.status === "completed" || r.paymentStatus === "paid") finished++;
      else if (r.status !== "cancelled") open++;
    }
    return { open, finished };
  }

  private async one(r: OrderRow | undefined): Promise<OrderWithItems> {
    if (!r) throw new Error("ไม่พบออเดอร์ในร้านนี้");
    const items = await loadItems([r.id]);
    return toOrder(r, items.get(r.id) ?? []);
  }

  async assignRider(
    shopId: string,
    id: string,
    riderId: string,
    commissionSatang: number,
  ): Promise<OrderWithItems> {
    const [r] = await db
      .update(schema.orders)
      .set({
        riderId,
        deliveryStatus: "assigned",
        assignedAt: new Date().toISOString(),
        pickedUpAt: null,
        deliveredAt: null,
        riderCommissionSatang: commissionSatang,
      })
      .where(and(eq(schema.orders.shopId, shopId), eq(schema.orders.id, id)))
      .returning();
    return this.one(r);
  }

  async setDeliveryStatus(
    shopId: string,
    id: string,
    status: DeliveryStatus,
  ): Promise<OrderWithItems> {
    const now = new Date().toISOString();
    const [r] = await db
      .update(schema.orders)
      .set({
        deliveryStatus: status,
        ...(status === "picked_up" ? { pickedUpAt: now } : {}),
        ...(status === "delivered" ? { deliveredAt: now } : {}),
      })
      .where(and(eq(schema.orders.shopId, shopId), eq(schema.orders.id, id)))
      .returning();
    return this.one(r);
  }

  async markCodCollected(shopId: string, id: string): Promise<OrderWithItems> {
    const [r] = await db
      .update(schema.orders)
      .set({ codCollected: true })
      .where(and(eq(schema.orders.shopId, shopId), eq(schema.orders.id, id)))
      .returning();
    return this.one(r);
  }

  async openJobCountsByRider(shopId: string): Promise<Record<string, number>> {
    const rows = await db
      .select({ riderId: schema.orders.riderId, n: count() })
      .from(schema.orders)
      .where(
        and(
          eq(schema.orders.shopId, shopId),
          inArray(schema.orders.deliveryStatus, ["assigned", "picked_up"]),
          ne(schema.orders.status, "cancelled"),
        ),
      )
      .groupBy(schema.orders.riderId);
    const out: Record<string, number> = {};
    for (const r of rows) if (r.riderId) out[r.riderId] = r.n;
    return out;
  }

  async listRiderActive(memberships: RiderJobScope[]): Promise<OrderWithItems[]> {
    if (memberships.length === 0) return [];
    const rows = await db.query.orders.findMany({
      where: and(
        or(
          ...memberships.map((m) =>
            and(eq(schema.orders.shopId, m.shopId), eq(schema.orders.riderId, m.riderId)),
          ),
        ),
        inArray(schema.orders.deliveryStatus, ["assigned", "picked_up"]),
        ne(schema.orders.status, "cancelled"),
      ),
      orderBy: asc(schema.orders.assignedAt),
      limit: 100,
    });
    const items = await loadItems(rows.map((r) => r.id));
    return rows.map((r) => toOrder(r, items.get(r.id) ?? []));
  }

  async listRiderDeliveredSince(
    memberships: RiderJobScope[],
    sinceISO: string,
  ): Promise<OrderWithItems[]> {
    if (memberships.length === 0) return [];
    const rows = await db.query.orders.findMany({
      where: and(
        or(
          ...memberships.map((m) =>
            and(eq(schema.orders.shopId, m.shopId), eq(schema.orders.riderId, m.riderId)),
          ),
        ),
        eq(schema.orders.deliveryStatus, "delivered"),
        gte(schema.orders.deliveredAt, sinceISO),
      ),
      orderBy: desc(schema.orders.deliveredAt),
      limit: 300,
    });
    const items = await loadItems(rows.map((r) => r.id));
    return rows.map((r) => toOrder(r, items.get(r.id) ?? []));
  }
}
