import type { ICustomerCreditRepository } from "@/src/application/repositories/ICustomerCreditRepository";

export interface SuspendedShopSummary {
  shopId: string;
  customerCount: number;
}

export interface SuspendOverdueResult {
  suspended: number;
  shops: SuspendedShopSummary[];
}

/**
 * Daily job: suspend credit accounts that hold at least one bill past its due
 * date. Only `active` accounts are picked up, so the job is idempotent — an
 * account is suspended (and announced) once until the shop resumes it.
 */
export class SuspendOverdueCreditAccountsUseCase {
  constructor(private readonly credit: ICustomerCreditRepository) {}

  async execute(now: Date = new Date()): Promise<SuspendOverdueResult> {
    const overdue = await this.credit.listOverdueAccounts(now);
    const shops = new Map<string, number>();
    let suspended = 0;

    for (const row of overdue) {
      await this.credit.updateAccount(row.shopId, row.customerId, {
        status: "suspended",
        suspendedAt: now.toISOString(),
        suspendedReason: "overdue",
      });
      suspended += 1;
      shops.set(row.shopId, (shops.get(row.shopId) ?? 0) + 1);
    }

    return {
      suspended,
      shops: [...shops].map(([shopId, customerCount]) => ({
        shopId,
        customerCount,
      })),
    };
  }
}
