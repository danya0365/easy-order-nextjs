import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { SlidersHorizontal } from "lucide-react";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { getBillingState } from "@/src/infrastructure/auth/billing-guard";
import { container } from "@/src/infrastructure/di/container";
import { isPrintEffective } from "@/src/domain/services/print-gates";
import { FocusShell } from "@/src/presentation/components/layout/FocusShell";
import { GroupIntlProvider } from "@/src/i18n/GroupIntlProvider";

export const dynamic = "force-dynamic";

/**
 * Focus shell for the shop print station (`/shop/print`): print job queue +
 * walk-in creation without the main shop chrome. Back returns to `/shop`.
 */
export default async function PrintFocusLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { shopId } = await requireShopAccess();
  const [shop, t, tLayout, { status }] = await Promise.all([
    container.shopRepository.findById(shopId),
    getTranslations("print"),
    getTranslations("layout"),
    getBillingState(shopId),
  ]);
  if (!shop || !isPrintEffective(shop)) notFound();

  const blocked = status.isPaused || status.isSuspended;

  return (
    <GroupIntlProvider group="printFocus">
      <FocusShell
        width="wide"
        backHref="/shop"
        backLabel={t("focusBackToShop")}
        title={t("shopQueueTitle")}
        subtitle={shop.name}
        actions={
          <Link
            href="/shop/print/settings"
            aria-label={t("settingsLink")}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-muted-surface sm:text-sm"
          >
            <SlidersHorizontal className="size-4" />
            <span className="hidden sm:inline">{t("settingsLink")}</span>
          </Link>
        }
      >
        {status.isPaused ? (
          <div className="rounded-2xl bg-warning-surface p-6 text-center">
            <p className="text-lg font-semibold text-warning">
              {tLayout("focusPausedTitle")}
            </p>
            <p className="mt-1 text-sm text-muted">
              {tLayout("focusPausedBody")}
            </p>
          </div>
        ) : blocked ? (
          <div className="rounded-2xl bg-error-surface p-6 text-center">
            <p className="text-lg font-semibold text-error">
              {tLayout("focusSuspendedTitle")}
            </p>
            <p className="mt-1 text-sm text-muted">
              {tLayout("focusSuspendedBody")}
            </p>
          </div>
        ) : (
          children
        )}
      </FocusShell>
    </GroupIntlProvider>
  );
}
