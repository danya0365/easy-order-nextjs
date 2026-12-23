import Link from "next/link";
import { ArrowRight, Gift, Plus } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { ListShopLuckyDrawCampaignsUseCase } from "@/src/application/use-cases/lucky-draw/GetShopLuckyDrawCampaignUseCase";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Card } from "@/src/presentation/components/ui/Card";
import { EmptyState } from "@/src/presentation/components/ui/EmptyState";
import { formatDate } from "@/src/presentation/lib/format-date";
import { satangToBaht } from "@/src/presentation/lib/money";

export const dynamic = "force-dynamic";

export default async function ShopLuckyDrawPage() {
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

  const campaigns = await new ListShopLuckyDrawCampaignsUseCase(
    container.luckyDrawRepository,
  ).execute(shopId);

  const statusLabel = {
    draft: t("statusDraft"),
    active: t("statusActive"),
    paused: t("statusPaused"),
    ended: t("statusEnded"),
    archived: t("statusArchived"),
  } as const;
  const statusTone = {
    draft: "neutral",
    active: "success",
    paused: "warning",
    ended: "neutral",
    archived: "neutral",
  } as const;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-foreground">
            {t("pageTitle")}
          </h1>
          <p className="mt-0.5 text-sm text-muted">{t("pageSubtitle")}</p>
        </div>
        <Link
          href="/shop/lucky-draw/new"
          className="inline-flex items-center gap-1.5 rounded-full bg-brand-500 px-4 py-2 text-sm font-semibold text-on-brand shadow-sm transition hover:bg-brand-600"
        >
          <Plus className="size-4" />
          {t("newCampaign")}
        </Link>
      </div>

      {campaigns.length === 0 ? (
        <EmptyState
          icon={<Gift />}
          title={t("emptyTitle")}
          description={t("emptyDesc")}
          action={
            <Link
              href="/shop/lucky-draw/new"
              className="inline-flex items-center gap-1.5 rounded-full bg-brand-500 px-4 py-2 text-sm font-semibold text-on-brand shadow-sm transition hover:bg-brand-600"
            >
              <Plus className="size-4" />
              {t("newCampaign")}
            </Link>
          }
        />
      ) : (
        <>
          <p className="text-xs text-muted">
            {t("campaignCount", { count: campaigns.length })}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {campaigns.map(({ campaign, prizeCount, prizeTotalSatang, drawCount, winnerCount }) => (
              <Link
                key={campaign.id}
                href={`/shop/lucky-draw/${campaign.id}`}
                className="block"
              >
                <Card className="flex h-full flex-col gap-2 transition hover:ring-brand-300">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold text-foreground">
                      {campaign.title}
                    </p>
                    <Badge tone={statusTone[campaign.status]}>
                      {statusLabel[campaign.status]}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted">
                    {campaign.scheduleType === "monthly"
                      ? t("scheduleMonthly")
                      : t("scheduleManual")}{" "}
                    · {formatDate(campaign.startsAt)} –{" "}
                    {formatDate(campaign.endsAt)}
                  </p>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                    <span>{t("prizeCount", { count: prizeCount })}</span>
                    <span>
                      {t("prizeTotal", {
                        amount: satangToBaht(prizeTotalSatang),
                      })}
                    </span>
                    <span>{t("drawCount", { count: drawCount })}</span>
                    <span>{t("winnerCount", { count: winnerCount })}</span>
                  </div>
                  <span className="mt-auto inline-flex items-center gap-1 text-sm font-medium text-brand-700">
                    {t("openCampaign")} <ArrowRight className="size-4" />
                  </span>
                </Card>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
