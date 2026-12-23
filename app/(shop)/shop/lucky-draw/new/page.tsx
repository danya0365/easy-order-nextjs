import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { LuckyDrawCampaignForm } from "@/src/presentation/components/lucky-draw/LuckyDrawCampaignForm";
import { isoToBangkokLocal } from "@/src/presentation/lib/bangkok-time";

export const dynamic = "force-dynamic";

export default async function NewLuckyDrawCampaignPage() {
  const { shopId } = await requireShopAccess();
  const t = await getTranslations("luckyDraw");
  const shop = await container.shopRepository.findById(shopId);
  if (!shop) return null;

  if (!shop.luckyDrawAllowedByAdmin) {
    return (
      <main className="p-4">
        <p className="text-sm text-muted">{t("notAllowed")}</p>
      </main>
    );
  }
  if (!shop.luckyDrawEnabled) {
    return (
      <main className="mx-auto max-w-lg space-y-3 p-4 pb-24">
        <p className="text-sm text-muted">{t("moduleOffHint")}</p>
        <Link
          href="/shop/settings#lucky-draw"
          className="text-sm text-brand-600 underline"
        >
          {t("goSettings")}
        </Link>
      </main>
    );
  }

  const now = new Date().getTime();
  const defaultStartsAtLocal = isoToBangkokLocal(new Date(now).toISOString());
  const defaultEndsAtLocal = isoToBangkokLocal(
    new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString(),
  );

  return (
    <div className="flex flex-col gap-4">
      <Link
        href="/shop/lucky-draw"
        className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline"
      >
        <ArrowLeft className="size-4" />
        {t("backToList")}
      </Link>
      <div>
        <h1 className="text-xl font-bold text-foreground">{t("createTitle")}</h1>
        <p className="mt-0.5 text-sm text-muted">{t("createSubtitle")}</p>
      </div>
      <LuckyDrawCampaignForm
        defaultStartsAtLocal={defaultStartsAtLocal}
        defaultEndsAtLocal={defaultEndsAtLocal}
      />
    </div>
  );
}
