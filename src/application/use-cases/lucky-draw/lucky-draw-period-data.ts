import type {
  LuckyDrawBudgetConfig,
  LuckyDrawModule,
  LuckyDrawProfitSnapshot,
  OrderWithItems,
} from "@/src/domain/entities";
import type { IOrderRepository } from "@/src/application/repositories/IOrderRepository";
import type { IOrderPaymentRepository } from "@/src/application/repositories/IOrderPaymentRepository";
import type { IProductRepository } from "@/src/application/repositories/IProductRepository";
import type { IMenuItemRepository } from "@/src/application/repositories/IMenuItemRepository";
import { effectiveUnitCostSatang } from "@/src/domain/services/profit";
import {
  computeLuckyDrawModuleProfit,
  type LuckyDrawModuleProfit,
} from "@/src/domain/services/lucky-draw-budget";

const ALL_MODULES: readonly LuckyDrawModule[] = [
  "menu",
  "product",
  "print",
  "rental",
];

export interface LuckyDrawPeriodData {
  /** All orders created in the window (eligible filtering happens later). */
  orders: OrderWithItems[];
  /** Orders with any refund recorded (conservatively excluded from the pool). */
  refundedOrderIds: Set<string>;
  moduleProfits: LuckyDrawModuleProfit[];
  profitSnapshot: LuckyDrawProfitSnapshot;
}

/**
 * Loads paid-order sales / refunds / COGS for a lucky draw period and builds a
 * per-module profit snapshot. Mirrors `GetProfitReportUseCase` but:
 * - attributes refunds per order to modules proportionally (conservative)
 * - applies configurable estimated cost % for print/rental (no cost data yet)
 */
export class LuckyDrawPeriodDataLoader {
  constructor(
    private readonly orders: IOrderRepository,
    private readonly payments: IOrderPaymentRepository,
    private readonly products: IProductRepository,
    private readonly menuItems: IMenuItemRepository,
  ) {}

  async load(
    shopId: string,
    periodStartIso: string,
    periodEndIso: string,
    budgetConfig: LuckyDrawBudgetConfig,
  ): Promise<LuckyDrawPeriodData> {
    const orders = await this.orders.listByCreatedRange(
      shopId,
      periodStartIso,
      periodEndIso,
    );
    const paidOrders = orders.filter(
      (o) => o.status !== "cancelled" && o.paymentStatus === "paid",
    );

    const refundLists = await Promise.all(
      paidOrders.map((o) => this.payments.listRefundsByOrder(shopId, o.id)),
    );
    const refundByOrder = new Map<string, number>();
    const refundedOrderIds = new Set<string>();
    paidOrders.forEach((o, i) => {
      const total = (refundLists[i] ?? []).reduce(
        (s, r) => s + r.amountSatang,
        0,
      );
      if (total > 0) {
        refundByOrder.set(o.id, total);
        refundedOrderIds.add(o.id);
      }
    });

    // Fallback costs for historical lines that predate cost snapshots.
    const allItems = paidOrders.flatMap((o) => o.items);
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
        ? this.products.listByIds(shopId, missingProductIds)
        : Promise.resolve([]),
      missingMenuItemIds.size > 0
        ? this.menuItems.listByShop(shopId)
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

    const revenue = new Map<LuckyDrawModule, number>();
    const refunds = new Map<LuckyDrawModule, number>();
    const cogs = new Map<LuckyDrawModule, number>();
    const missingCost = new Map<LuckyDrawModule, number>();
    for (const m of ALL_MODULES) {
      revenue.set(m, 0);
      refunds.set(m, 0);
      cogs.set(m, 0);
      missingCost.set(m, 0);
    }

    for (const o of paidOrders) {
      const linesByModule = new Map<LuckyDrawModule, number>();
      let orderLineTotal = 0;
      for (const it of o.items) {
        const kind = it.lineKind;
        const lineTotal = Math.max(0, it.lineTotalSatang);
        orderLineTotal += lineTotal;
        linesByModule.set(kind, (linesByModule.get(kind) ?? 0) + lineTotal);
        revenue.set(kind, (revenue.get(kind) ?? 0) + lineTotal);

        if (kind === "menu" || kind === "product") {
          const unitCost = effectiveUnitCostSatang(
            it.unitCostSatang,
            kind === "product"
              ? it.refId
                ? fallbackProductCost.get(it.refId) ?? null
                : null
              : it.menuItemId
                ? fallbackMenuCost.get(it.menuItemId) ?? null
                : null,
          );
          if (unitCost === null) {
            missingCost.set(kind, (missingCost.get(kind) ?? 0) + it.quantity);
          } else {
            cogs.set(kind, (cogs.get(kind) ?? 0) + unitCost * it.quantity);
          }
        }
      }

      const orderRefund = refundByOrder.get(o.id) ?? 0;
      if (orderRefund > 0 && orderLineTotal > 0) {
        let allocated = 0;
        const modulesWithLines = [...linesByModule.entries()].filter(
          ([, v]) => v > 0,
        );
        modulesWithLines.forEach(([kind, lineTotal], idx) => {
          const isLast = idx === modulesWithLines.length - 1;
          const rawShare = isLast
            ? orderRefund - allocated
            : Math.round((orderRefund * lineTotal) / orderLineTotal);
          const share = Math.max(0, Math.min(lineTotal, rawShare));
          allocated += share;
          refunds.set(kind, (refunds.get(kind) ?? 0) + share);
        });
      }
    }

    const moduleProfits: LuckyDrawModuleProfit[] = ALL_MODULES.map((module) =>
      computeLuckyDrawModuleProfit(
        {
          module,
          revenueSatang: revenue.get(module) ?? 0,
          refundsSatang: refunds.get(module) ?? 0,
          knownCogsSatang: cogs.get(module) ?? 0,
          missingCostQuantity: missingCost.get(module) ?? 0,
        },
        budgetConfig,
      ),
    );

    const rows = moduleProfits.map((p) => ({
      module: p.module,
      revenueSatang: p.revenueSatang,
      refundsSatang: p.refundsSatang,
      cogsSatang: p.cogsSatang,
      profitSatang: p.profitSatang,
    }));
    const profitSnapshot: LuckyDrawProfitSnapshot = {
      rows,
      totalRevenueSatang: rows.reduce((s, r) => s + r.revenueSatang, 0),
      totalRefundsSatang: rows.reduce((s, r) => s + r.refundsSatang, 0),
      totalCogsSatang: rows.reduce((s, r) => s + r.cogsSatang, 0),
      totalProfitSatang: rows.reduce((s, r) => s + r.profitSatang, 0),
    };

    return { orders, refundedOrderIds, moduleProfits, profitSnapshot };
  }
}
