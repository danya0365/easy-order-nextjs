import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { ShopModuleShell } from "@/src/presentation/components/layout/ShopModuleShell";
import { ModuleNav } from "@/src/presentation/components/layout/ModuleNav";

export const dynamic = "force-dynamic";

/**
 * Rental PS5 module shell: dedicated module nav + back link to `/shop`. The
 * main shop tab bar hides itself under `/shop/rental/*` (see shop-modules.ts).
 */
export default async function ShopRentalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { shopId } = await requireShopAccess();
  const [shop, t] = await Promise.all([
    container.shopRepository.findById(shopId),
    getTranslations("rental"),
  ]);
  if (!shop || !isRentalEffective(shop)) notFound();

  return (
    <ShopModuleShell
      backHref="/shop"
      backLabel={t("backToShop")}
      title={t("moduleTitle")}
      subtitle={t("moduleShellSubtitle")}
      nav={
        <ModuleNav
          ariaLabel={t("moduleNavAria")}
          items={[
            {
              href: "/shop/rental",
              label: t("moduleNavBoard"),
              icon: "board",
            },
            {
              href: "/shop/rental/bookings",
              label: t("moduleNavBookings"),
              icon: "bookings",
            },
            {
              href: "/shop/rental/resources",
              label: t("moduleNavResources"),
              icon: "resources",
            },
            {
              href: "/shop/settings#rental",
              label: t("moduleNavSettings"),
              icon: "settings",
            },
          ]}
        />
      }
    >
      {children}
    </ShopModuleShell>
  );
}
