import type { IProductRepository } from "@/src/application/repositories/IProductRepository";
import type { IRateLimitRepository } from "@/src/application/repositories/IRateLimitRepository";
import type { NotificationService } from "@/src/application/services/NotificationService";

export interface LowStockNotifierDeps {
  products: IProductRepository;
  rateLimit: IRateLimitRepository;
  notificationService: NotificationService;
}

/**
 * Notify the shop owner about products at/below their low-stock threshold.
 * Deduped to once per product per 24h (via the rate-limit window) so every sale
 * doesn't spam. Best-effort — never fails the triggering sale.
 */
export class CheckLowStockNotificationsUseCase {
  constructor(private readonly deps: LowStockNotifierDeps) {}

  async execute(shopId: string): Promise<number> {
    try {
      const low = await this.deps.products.listLowStock(shopId);
      if (low.length === 0) return 0;
      let sent = 0;
      for (const p of low) {
        const gate = await this.deps.rateLimit.hit(
          `low_stock_notify:${shopId}:${p.id}`,
          1,
          24 * 60 * 60 * 1000,
        );
        if (!gate.allowed) continue;
        await this.deps.notificationService.notifyShopOwner(shopId, {
          type: "low_stock",
          title: `สต็อกต่ำ: ${p.name}`,
          body: `เหลือ ${p.stockQty} ${p.unit} (เกณฑ์แจ้งเตือน ${p.lowStockThreshold})`,
          linkUrl: "/shop/products",
        });
        sent++;
      }
      return sent;
    } catch {
      return 0;
    }
  }
}
