import type {
  OrderLineKind,
  ProfitItemRow,
  ProfitLineKindRow,
  ProfitReport,
} from "@/src/domain/entities";
import type { IOrderRepository } from "@/src/application/repositories/IOrderRepository";
import type { IOrderPaymentRepository } from "@/src/application/repositories/IOrderPaymentRepository";
import type { IProductRepository } from "@/src/application/repositories/IProductRepository";
import type { IMenuItemRepository } from "@/src/application/repositories/IMenuItemRepository";
import {
  creditDayOf,
  creditDayWindow,
} from "@/src/domain/services/credit";
import { effectiveUnitCostSatang } from "@/src/domain/services/profit";

export interface GetProfitReportInput {
  shopId: string;
  /** "YYYY-MM-DD" (Asia/Bangkok); defaults to today. */
  from?: string | null;
  /** "YYYY-MM-DD" (Asia/Bangkok); defaults to `from`. */
  to?: string | null;
  now?: Date;
}

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_DAYS = 366;

function ymdToUtcDate(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function shiftYmd(ymd: string, days: number): string {
  const d = ymdToUtcDate(ymd);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function normalizeRange(
  fromRaw: string | null | undefined,
  toRaw: string | null | undefined,
  now: Date,
): { from: string; to: string } {
  const today = creditDayOf(now, "00:00");
  let from = fromRaw && YMD_RE.test(fromRaw) ? fromRaw : today;
  let to = toRaw && YMD_RE.test(toRaw) ? toRaw : fromRaw && YMD_RE.test(fromRaw) ? fromRaw : today;
  if (from > to) [from, to] = [to, from];
  const minFrom = shiftYmd(to, -(MAX_RANGE_DAYS - 1));
  if (from < minFrom) from = minFrom;
  return { from, to };
}

/**
 * Profit & margin report for a Bangkok date range:
 * revenue (after bill discounts and refunds) minus COGS of menu + retail lines.
 * Cancelled bills are excluded; partial refunds reduce revenue but not COGS.
 */
export class GetProfitReportUseCase {
  constructor(
    private readonly orders: IOrderRepository,
    private readonly payments: IOrderPaymentRepository,
    private readonly products: IProductRepository,
    private readonly menuItems: IMenuItemRepository,
  ) {}

  async execute(input: GetProfitReportInput): Promise<ProfitReport> {
    const now = input.now ?? new Date();
    const { from, to } = normalizeRange(input.from, input.to, now);
    const fromISO = creditDayWindow(from, "00:00").start.toISOString();
    const toISO = creditDayWindow(to, "00:00").end.toISOString();

    const [orders, refunds] = await Promise.all([
      this.orders.listByCreatedRange(input.shopId, fromISO, toISO),
      this.payments.listRefundsBetween(input.shopId, fromISO, toISO),
    ]);
    const salesOrders = orders.filter((o) => o.status !== "cancelled");
    const allItems = salesOrders.flatMap((o) => o.items);

    // Fallback costs for historical lines that predate cost snapshots.
    const missingProductIds = [
      ...new Set(
        allItems
          .filter(
            (it) =>
              it.lineKind === "product" &&
              it.refId &&
              it.unitCostSatang === null,
          )
          .map((it) => it.refId as string),
      ),
    ];
    const missingMenuItemIds = new Set(
      allItems
        .filter(
          (it) =>
            it.lineKind === "menu" &&
            it.menuItemId &&
            it.unitCostSatang === null,
        )
        .map((it) => it.menuItemId as string),
    );
    const [fallbackProducts, allMenuItems] = await Promise.all([
      missingProductIds.length > 0
        ? this.products.listByIds(input.shopId, missingProductIds)
        : Promise.resolve([]),
      missingMenuItemIds.size > 0
        ? this.menuItems.listByShop(input.shopId)
        : Promise.resolve([]),
    ]);
    const fallbackProductCost = new Map(
      fallbackProducts.map((p) => [p.id, p.costSatang]),
    );
    const fallbackMenuCost = new Map(
      allMenuItems
        .filter((m) => missingMenuItemIds.has(m.id))
        .map((m) => [m.id, m.costSatang]),
    );

    let grossSalesSatang = 0;
    let discountSatang = 0;
    let cogsSatang = 0;
    let missingCostQuantity = 0;
    let missingCostRevenueSatang = 0;

    const lineMap = new Map<
      OrderLineKind,
      {
        quantity: number;
        revenueSatang: number;
        cogsSatang: number;
        missingCostQuantity: number;
      }
    >();
    const itemMap = new Map<
      string,
      {
        lineKind: "menu" | "product";
        itemId: string | null;
        name: string;
        quantity: number;
        revenueSatang: number;
        cogsSatang: number;
        missingCost: boolean;
      }
    >();

    for (const o of salesOrders) {
      grossSalesSatang += o.totalSatang;
      discountSatang += o.discountSatang ?? 0;
      for (const it of o.items) {
        const line =
          lineMap.get(it.lineKind) ?? {
            quantity: 0,
            revenueSatang: 0,
            cogsSatang: 0,
            missingCostQuantity: 0,
          };
        line.quantity += it.quantity;
        line.revenueSatang += it.lineTotalSatang;

        const tracksCost = it.lineKind === "product" || it.lineKind === "menu";
        let unitCost: number | null = null;
        let lineCogs = 0;
        if (it.lineKind === "product") {
          unitCost = effectiveUnitCostSatang(
            it.unitCostSatang,
            it.refId ? fallbackProductCost.get(it.refId) ?? null : null,
          );
        } else if (it.lineKind === "menu") {
          unitCost = effectiveUnitCostSatang(
            it.unitCostSatang,
            it.menuItemId
              ? fallbackMenuCost.get(it.menuItemId) ?? null
              : null,
          );
        }
        if (tracksCost) {
          if (unitCost === null) {
            line.missingCostQuantity += it.quantity;
            missingCostQuantity += it.quantity;
            missingCostRevenueSatang += it.lineTotalSatang;
          } else {
            lineCogs = unitCost * it.quantity;
            cogsSatang += lineCogs;
          }
        }
        line.cogsSatang += lineCogs;
        lineMap.set(it.lineKind, line);

        if (it.lineKind === "product" || it.lineKind === "menu") {
          const sourceId = it.lineKind === "product" ? it.refId : it.menuItemId;
          const key = `${it.lineKind}:${sourceId ?? `name:${it.nameSnapshot}`}`;
          const row = itemMap.get(key) ?? {
            lineKind: it.lineKind,
            itemId: sourceId,
            name: it.nameSnapshot,
            quantity: 0,
            revenueSatang: 0,
            cogsSatang: 0,
            missingCost: false,
          };
          row.name = it.nameSnapshot;
          row.quantity += it.quantity;
          row.revenueSatang += it.lineTotalSatang;
          row.cogsSatang += lineCogs;
          if (unitCost === null) row.missingCost = true;
          itemMap.set(key, row);
        }
      }
    }

    const refundsSatang = refunds.reduce((s, r) => s + r.amountSatang, 0);
    const netSalesSatang = grossSalesSatang - refundsSatang;
    const grossProfitSatang = netSalesSatang - cogsSatang;

    const byLineKind: ProfitLineKindRow[] = [...lineMap.entries()]
      .map(([lineKind, v]) => ({
        lineKind,
        quantity: v.quantity,
        revenueSatang: v.revenueSatang,
        cogsSatang: v.cogsSatang,
        profitSatang: v.revenueSatang - v.cogsSatang,
        missingCostQuantity: v.missingCostQuantity,
      }))
      .sort((a, b) => b.revenueSatang - a.revenueSatang);

    const byItem: ProfitItemRow[] = [...itemMap.values()]
      .map((p) => ({
        ...p,
        profitSatang: p.revenueSatang - p.cogsSatang,
      }))
      .sort((a, b) => b.revenueSatang - a.revenueSatang);

    return {
      fromDate: from,
      toDate: to,
      fromISO,
      toISO,
      orderCount: salesOrders.length,
      grossSalesSatang,
      discountSatang,
      refundsSatang,
      netSalesSatang,
      cogsSatang,
      grossProfitSatang,
      missingCostQuantity,
      missingCostRevenueSatang,
      byLineKind,
      byItem,
    };
  }
}
