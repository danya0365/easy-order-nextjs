import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { GetShopLuckyDrawCampaignUseCase } from "@/src/application/use-cases/lucky-draw/GetShopLuckyDrawCampaignUseCase";
import { LuckyDrawCampaignForm } from "@/src/presentation/components/lucky-draw/LuckyDrawCampaignForm";
import { isoToBangkokLocal } from "@/src/presentation/lib/bangkok-time";

export const dynamic = "force-dynamic";

export default async function EditLuckyDrawCampaignPage({
  params,
}: {
  params: Promise<{ campaignId: string }>;
}) {
  const { campaignId } = await params;
  const { shopId } = await requireShopAccess();
  const t = await getTranslations("luckyDraw");
  const shop = await container.shopRepository.findById(shopId);
  if (!shop) return null;
  if (!shop.luckyDrawAllowedByAdmin || !shop.luckyDrawEnabled) {
    return (
      <main className="p-4">
        <p className="text-sm text-muted">
          {shop.luckyDrawAllowedByAdmin
            ? t("moduleOffHint")
            : t("notAllowed")}
        </p>
      </main>
    );
  }

  let detail: Awaited<
    ReturnType<GetShopLuckyDrawCampaignUseCase["execute"]>
  >;
  try {
    detail = await new GetShopLuckyDrawCampaignUseCase(
      container.luckyDrawRepository,
    ).execute(shopId, campaignId);
  } catch {
    notFound();
  }
  if (
    detail.campaign.status !== "draft" ||
    detail.campaign.rulesLockedAt !== null
  ) {
    notFound();
  }

  const nowIso = new Date().toISOString();
  return (
    <div className="flex flex-col gap-4">
      <Link
        href={`/shop/lucky-draw/${campaignId}`}
        className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline"
      >
        <ArrowLeft className="size-4" />
        {t("backToList")}
      </Link>
      <div>
        <h1 className="text-xl font-bold text-foreground">{t("editTitle")}</h1>
        <p className="mt-0.5 text-sm text-muted">{t("editSubtitle")}</p>
      </div>
      <LuckyDrawCampaignForm
        defaultStartsAtLocal={isoToBangkokLocal(nowIso)}
        defaultEndsAtLocal={isoToBangkokLocal(nowIso)}
        initial={{ campaign: detail.campaign, prizes: detail.prizes }}
      />
    </div>
  );
}
