import "server-only";

import { container } from "@/src/infrastructure/di/container";
import { getMemberToken } from "@/src/infrastructure/auth/member";
import { loadTabAvailability } from "@/src/application/use-cases/credit-tab/CreditAccountUseCases";
import { hasCreditIdCard, tabDueAt } from "@/src/domain/services/credit-tab";
import { formatDate } from "@/src/presentation/lib/format-date";

export interface KioskTabOption {
  dueLabel: string;
}

/**
 * "ลงบัญชี" is offered on the kiosk only when THIS device is already bound to a
 * member of THIS shop and that member has an active, eligible credit line
 * (ID-card consent on file, no overdue bill, remaining credit > 0). Computed
 * server-side so the kiosk never reveals whether an arbitrary phone has a tab.
 */
export async function loadKioskTabOption(
  slug: string,
  shopId: string,
): Promise<KioskTabOption | null> {
  try {
    const token = await getMemberToken(slug);
    if (!token) return null;
    const bound = await container.customerDeviceRepository.findByToken(token);
    if (!bound || bound.customer.shopId !== shopId || bound.customer.blockedAt) {
      return null;
    }
    const { account, hasOverdueBill, availableSatang } = await loadTabAvailability(
      container.customerCreditRepository,
      shopId,
      bound.customer.id,
    );
    if (!account || account.status !== "active" || hasOverdueBill) return null;
    if (!hasCreditIdCard(account)) return null;
    if (availableSatang <= 0) return null;
    return { dueLabel: formatDate(tabDueAt(new Date(), account.dueDays)) };
  } catch {
    return null;
  }
}
