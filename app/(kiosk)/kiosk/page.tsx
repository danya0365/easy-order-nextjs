import Link from "next/link";
import { getTranslations } from "next-intl/server";
import {
  ChevronRight,
  Gamepad2,
  Printer,
  ShoppingBag,
  UserRound,
  UtensilsCrossed,
} from "lucide-react";

import { getKioskShopId } from "@/src/infrastructure/auth/kiosk";
import { container } from "@/src/infrastructure/di/container";
import { isRetailEffective } from "@/src/domain/services/retail";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { isPrintEffective } from "@/src/domain/services/print-gates";
import { KioskNotActive } from "@/src/presentation/components/kiosk/KioskNotActive";
import { cn } from "@/src/presentation/components/ui/cn";

export const dynamic = "force-dynamic";

interface HubModule {
  id: string;
  href: string;
  title: string;
  description: string;
  icon: typeof UtensilsCrossed;
  accent: string;
}

export default async function KioskHomePage() {
  const shopId = await getKioskShopId();
  if (!shopId) return <KioskNotActive />;

  const t = await getTranslations("kiosk");
  const shop = await container.shopRepository.findById(shopId);
  const modules: HubModule[] = [
    {
      id: "order",
      href: "/kiosk/order",
      title: t("hubOrderTitle"),
      description: t("hubOrderDesc"),
      icon: UtensilsCrossed,
      accent: "bg-brand-50 text-brand-600 ring-brand-100",
    },
  ];

  if (shop && isRetailEffective(shop)) {
    modules.push({
      id: "retail",
      href: "/kiosk/retail",
      title: t("hubRetailTitle"),
      description: t("hubRetailDesc"),
      icon: ShoppingBag,
      accent: "bg-accent-100 text-accent-600 ring-accent-100",
    });
  }
  if (shop && isRentalEffective(shop)) {
    modules.push({
      id: "rental",
      href: "/kiosk/rental",
      title: t("hubRentalTitle"),
      description: t("hubRentalDesc"),
      icon: Gamepad2,
      accent: "bg-success-surface text-success ring-success-surface",
    });
  }
  if (shop && isPrintEffective(shop)) {
    modules.push({
      id: "print",
      href: "/kiosk/print",
      title: t("hubPrintTitle"),
      description: t("hubPrintDesc"),
      icon: Printer,
      accent: "bg-warning-surface text-warning ring-warning-surface",
    });
  }
  modules.push({
    id: "member",
    href: "/kiosk/member",
    title: t("hubMemberTitle"),
    description: t("hubMemberDesc"),
    icon: UserRound,
    accent: "bg-muted-surface text-foreground ring-border",
  });

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
      <div className="mb-5">
        <h1 className="text-xl font-bold text-foreground">{t("hubTitle")}</h1>
        <p className="mt-1 text-sm text-muted">
          {t("hubSubtitle", { shop: shop?.name ?? "" })}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {modules.map((mod) => {
          const Icon = mod.icon;
          return (
            <Link
              key={mod.id}
              href={mod.href}
              data-testid={`kiosk-hub-${mod.id}`}
              className="group flex items-center gap-4 rounded-2xl border border-border bg-card p-4 shadow-sm transition hover:border-brand-300 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
            >
              <span
                className={cn(
                  "inline-flex size-14 shrink-0 items-center justify-center rounded-2xl ring-1",
                  mod.accent,
                )}
              >
                <Icon className="size-7" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-base font-bold text-foreground">
                  {mod.title}
                </span>
                <span className="mt-0.5 block text-sm text-muted">
                  {mod.description}
                </span>
              </span>
              <ChevronRight className="size-5 shrink-0 text-muted transition group-hover:text-brand-600" />
            </Link>
          );
        })}
      </div>
    </div>
  );
}
