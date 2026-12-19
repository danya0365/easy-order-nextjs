import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { GetKioskMenuUseCase } from "@/src/application/use-cases/menu/GetKioskMenuUseCase";
import { StaffOrderEntry } from "@/src/presentation/components/order/StaffOrderEntry";

export const dynamic = "force-dynamic";

export default async function NewOrderPage() {
  const { shopId } = await requireShopAccess();

  const [shop, sections, customers] = await Promise.all([
    container.shopRepository.findById(shopId),
    new GetKioskMenuUseCase(
      container.menuCategoryRepository,
      container.menuItemRepository,
    ).execute(shopId),
    container.customerRepository.listByShop(shopId),
  ]);

  // Customers allowed to order on "ลงบัญชี" right now: active line, headroom,
  // and no overdue bill (checked server-side; the action re-checks anyway).
  const accounts = await container.customerCreditRepository.listAccounts(shopId);
  const tabEligibleCustomerIds: string[] = [];
  for (const account of accounts) {
    if (account.status !== "active") continue;
    if (account.creditLimitSatang - account.outstandingSatang <= 0) continue;
    const bills = await container.customerCreditRepository.listOpenBills(
      shopId,
      account.customerId,
    );
    if (bills.some((b) => b.overdue)) continue;
    tabEligibleCustomerIds.push(account.customerId);
  }

  return (
    <StaffOrderEntry
      sections={sections}
      hasPromptpay={!!shop?.promptpayTarget}
      customers={customers.map((c) => ({
        id: c.id,
        phone: c.phone,
        displayName: c.displayName,
      }))}
      tabEligibleCustomerIds={tabEligibleCustomerIds}
    />
  );
}
