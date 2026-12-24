import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { container } from "@/src/infrastructure/di/container";
import { GetKioskMenuUseCase } from "@/src/application/use-cases/menu/GetKioskMenuUseCase";
import { loadOrderingExtras } from "@/src/application/use-cases/menu/MenuOptionUseCases";
import { ListSellableProductsUseCase } from "@/src/application/use-cases/retail/ListRetailUseCases";
import { resolvePrintPricingRule } from "@/src/application/use-cases/print/SetPrintPricingUseCase";
import { isRetailEffective } from "@/src/domain/services/retail";
import { isPrintEffective } from "@/src/domain/services/print-gates";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { calculatePrintPrice } from "@/src/domain/services/print-pricing";
import { hasCreditIdCard } from "@/src/domain/services/credit-tab";
import {
  PosWorkspace,
  type PosPrintJobOption,
  type PosProductOption,
  type PosRentalOption,
} from "@/src/presentation/components/pos/PosWorkspace";

/**
 * Shared counter POS screen, rendered under either the owner shell
 * (`/shop/pos`) or the staff shell (`/staff/pos`). Callers must authorize the
 * route first (owner access or the `pos_sell` permission).
 */
export async function PosPageView({
  shopId,
  basePath,
  canManageShift,
}: {
  shopId: string;
  basePath: "/shop" | "/staff";
  canManageShift: boolean;
}) {
  const t = await getTranslations("pos");
  const shop = await container.shopRepository.findById(shopId);
  if (!shop) notFound();

  const retailOn = isRetailEffective(shop);
  const printOn = isPrintEffective(shop);
  const rentalOn = isRentalEffective(shop);

  const [sections, openShift, products, printJobsRaw, rentalRaw, customers, accounts] =
    await Promise.all([
      new GetKioskMenuUseCase(
        container.menuCategoryRepository,
        container.menuItemRepository,
      ).execute(shopId),
      container.posShiftRepository.findOpenByShop(shopId),
      retailOn
        ? new ListSellableProductsUseCase(
            container.productRepository,
          ).execute(shopId)
        : Promise.resolve([]),
      printOn
        ? container.printJobRepository.listByShopWithFiles(shopId)
        : Promise.resolve([]),
      rentalOn
        ? container.rentalRepository.listUnsettledSessions(shopId)
        : Promise.resolve([]),
      container.customerRepository.listByShop(shopId),
      container.customerCreditRepository.listAccounts(shopId),
    ]);

  const extras = await loadOrderingExtras(
    container.platformSettingsRepository,
    container.menuOptionRepository,
    shop,
    sections.flatMap((s) => s.items.map((i) => i.id)),
  );

  let printJobs: PosPrintJobOption[] = [];
  if (printOn) {
    const rule = await resolvePrintPricingRule(
      container.printPricingRepository,
      shopId,
    );
    printJobs = printJobsRaw
      .filter(
        (j) =>
          j.paymentStatus === "unpaid" &&
          j.status !== "cancelled" &&
          j.pageCount > 0,
      )
      .map((j) => {
        const priceSatang = j.quoteLockedAt
          ? j.priceSatang
          : calculatePrintPrice(j, rule).totalSatang;
        return {
          id: j.id,
          code: j.code,
          customerName: j.customerName,
          pageCount: j.pageCount,
          copies: j.copies,
          priceSatang,
        };
      })
      .filter((j) => j.priceSatang > 0);
  }

  const productsList: PosProductOption[] = products.map((p) => ({
    id: p.id,
    name: p.name,
    priceSatang: p.priceSatang,
    unit: p.unit,
    stockQty: p.stockQty,
    trackStock: p.trackStock,
    category: p.category,
  }));

  const rentalSessions: PosRentalOption[] = rentalRaw.map((s) => ({
    id: s.id,
    resourceName: s.resourceName,
    customerName: s.customerName,
    durationMinutes: s.durationMinutes ?? 0,
    chargeSatang: Math.max(0, s.chargeSatang ?? 0),
  }));

  const eligibleIds = new Set<string>();
  for (const account of accounts) {
    if (account.status !== "active") continue;
    if (!hasCreditIdCard(account)) continue;
    if (account.creditLimitSatang - account.outstandingSatang <= 0) continue;
    const bills = await container.customerCreditRepository.listOpenBills(
      shopId,
      account.customerId,
    );
    if (bills.some((b) => b.overdue)) continue;
    eligibleIds.add(account.customerId);
  }
  const tabEligiblePhones = customers
    .filter((c) => eligibleIds.has(c.id))
    .map((c) => c.phone);

  return (
    <div className="flex flex-col gap-4">
      <PosWorkspace
        sections={sections}
        optionGroups={extras.optionGroups ?? []}
        products={productsList}
        printJobs={printJobs}
        rentalSessions={rentalSessions}
        modules={{ retail: retailOn, print: printOn, rental: rentalOn }}
        hasPromptpay={!!shop.promptpayTarget}
        tabEligiblePhones={tabEligiblePhones}
        openShift={
          openShift
            ? {
                openedAt: openShift.openedAt,
                openingFloatSatang: openShift.openingFloatSatang,
              }
            : null
        }
        basePath={basePath}
        canManageShift={canManageShift}
      />
      <p className="text-center text-xs text-muted print:hidden">
        {t("pageTitle")}
      </p>
    </div>
  );
}
