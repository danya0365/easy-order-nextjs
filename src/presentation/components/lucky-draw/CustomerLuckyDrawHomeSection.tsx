import Link from "next/link";
import { Gift, Sparkles, Trophy } from "lucide-react";
import { getTranslations } from "next-intl/server";

import type { CustomerLuckyDrawOverview } from "@/src/application/use-cases/lucky-draw/GetCustomerLuckyDrawOverviewUseCase";
import { CustomerLuckyDrawRewards } from "./CustomerLuckyDrawRewards";
import { formatDate } from "@/src/presentation/lib/format-date";

/** Server component: lucky draw banner, active campaigns, and my rewards on `/s/[slug]`. */
export async function CustomerLuckyDrawHomeSection({
  slug,
  overview,
}: {
  slug: string;
  overview: CustomerLuckyDrawOverview;
}) {
  if (overview.campaigns.length === 0 && overview.myRewards.length === 0) {
    return null;
  }
  const t = await getTranslations("luckyDraw");

  return (
    <section className="space-y-4">
      {overview.campaigns.length > 0 && (
        <div className="rounded-2xl bg-brand-50 p-4 ring-1 ring-brand-100">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-500 text-on-brand">
              <Sparkles className="size-5" />
            </div>
            <div className="min-w-0">
              <p className="font-bold text-brand-700">
                {t("customerBannerTitle")}
              </p>
              <p className="mt-0.5 text-sm text-brand-700">
                {t("customerBannerDesc", { count: overview.campaigns.length })}
              </p>
            </div>
          </div>

          <div className="mt-3 space-y-2">
            <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Gift className="size-4 text-brand-600" />
              {t("customerCampaignsTitle")}
            </p>
            {overview.campaigns.map((campaign) => (
              <div
                key={campaign.id}
                className="rounded-xl border border-border bg-card p-3"
              >
                <p className="font-semibold text-foreground">
                  {campaign.title}
                </p>
                {campaign.description && (
                  <p className="mt-0.5 whitespace-pre-line text-sm text-muted">
                    {campaign.description}
                  </p>
                )}
                <p className="mt-1 text-xs text-muted">
                  {formatDate(campaign.startsAt)} –{" "}
                  {formatDate(campaign.endsAt)}
                </p>
                <Link
                  href={`/s/${slug}/winners`}
                  className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline"
                >
                  <Trophy className="size-4" />
                  {t("customerCampaignCta")}
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}

      <CustomerLuckyDrawRewards rewards={overview.myRewards} />
    </section>
  );
}
