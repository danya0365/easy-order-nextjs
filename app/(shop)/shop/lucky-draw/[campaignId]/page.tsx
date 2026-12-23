import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { GetShopLuckyDrawCampaignUseCase } from "@/src/application/use-cases/lucky-draw/GetShopLuckyDrawCampaignUseCase";
import { nextMonthlyScheduledFor } from "@/src/domain/services/lucky-draw-period";
import { LuckyDrawDetail } from "@/src/presentation/components/lucky-draw/LuckyDrawDetail";

export const dynamic = "force-dynamic";

export default async function ShopLuckyDrawCampaignPage({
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

  const nextScheduledFor =
    detail.campaign.scheduleType === "monthly"
      ? nextMonthlyScheduledFor(detail.campaign, new Date())
      : null;

  return (
    <LuckyDrawDetail
      campaign={detail.campaign}
      prizes={detail.prizes}
      draws={detail.draws}
      latestCandidates={detail.latestCandidates}
      nextScheduledFor={nextScheduledFor}
      shopName={shop.name}
    />
  );
}
