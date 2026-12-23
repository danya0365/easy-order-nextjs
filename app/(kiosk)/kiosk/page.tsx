import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { MonitorOff } from "lucide-react";

import { getKioskShopId, endKioskSession } from "@/src/infrastructure/auth/kiosk";
import { container } from "@/src/infrastructure/di/container";
import { GetKioskMenuUseCase } from "@/src/application/use-cases/menu/GetKioskMenuUseCase";
import { loadOrderingExtras } from "@/src/application/use-cases/menu/MenuOptionUseCases";
import { Button } from "@/src/presentation/components/ui/Button";
import { EmptyState } from "@/src/presentation/components/ui/EmptyState";
import { KioskOrdering } from "@/src/presentation/components/kiosk/KioskOrdering";
import { getMemberToken } from "@/src/infrastructure/auth/member";
import { loadTabAvailability } from "@/src/application/use-cases/credit-tab/CreditAccountUseCases";
import { hasCreditIdCard, tabDueAt } from "@/src/domain/services/credit-tab";
import { formatDate } from "@/src/presentation/lib/format-date";

export const dynamic = "force-dynamic";

export default async function KioskPage() {
  const t = await getTranslations("kiosk");
  const shopId = await getKioskShopId();

  // Not in kiosk mode: friendly screen (never crash) with a path back to login.
  if (!shopId) {
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center px-6 py-10">
        <EmptyState
          icon={<MonitorOff />}
          title={t("notActiveTitle")}
          description={t("notActiveDesc")}
          action={
            // Clear any stale eo_kiosk cookie before leaving, otherwise the proxy
            // kiosk lockdown would bounce /login straight back here (loop).
            <form
              action={async () => {
                "use server";
                await endKioskSession();
                redirect("/login");
              }}
            >
              <Button type="submit">{t("goToLogin")}</Button>
            </form>
          }
        />
      </div>
    );
  }

  const [shop, sections] = await Promise.all([
    container.shopRepository.findById(shopId),
    new GetKioskMenuUseCase(
      container.menuCategoryRepository,
      container.menuItemRepository,
    ).execute(shopId),
  ]);

  const extras = shop
    ? await loadOrderingExtras(
        container.platformSettingsRepository,
        container.menuOptionRepository,
        shop,
        sections.flatMap((sec) => sec.items.map((i) => i.id)),
      )
    : { optionGroups: null, itemDetailEnabled: false };

  // "ลงบัญชี" only for a device already bound to a member of THIS shop whose
  // credit line is active and not overdue. Computed here (server) so the kiosk
  // never reveals whether an arbitrary phone has a tab.
  const tabOption = shop ? await loadKioskTabOption(shop.slug, shopId) : null;

  return (
    <KioskOrdering
      optionGroups={extras.optionGroups}
      itemDetailEnabled={extras.itemDetailEnabled}
      sections={sections}
      hasPromptpay={!!shop?.promptpayTarget}
      shopName={shop?.name ?? ""}
      selfService={!!shop?.selfService}
      tabOption={tabOption}
    />
  );
}

/** Kiosk credit gate: member cookie → account → policy (no PII leaves here). */
async function loadKioskTabOption(
  slug: string,
  shopId: string,
): Promise<{ dueLabel: string } | null> {
  try {
    const token = await getMemberToken(slug);
    if (!token) return null;
    const bound = await container.customerDeviceRepository.findByToken(token);
    if (!bound || bound.customer.shopId !== shopId) return null;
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
