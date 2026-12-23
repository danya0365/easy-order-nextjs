import { Gift, Ticket } from "lucide-react";
import { getTranslations } from "next-intl/server";

import type { LuckyDrawWinnerView } from "@/src/domain/entities";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { formatDateTime } from "@/src/presentation/lib/format-date";

const TONES = {
  pending_notify: "warning",
  notified: "brand",
  claimed: "success",
  forfeited: "danger",
} as const;

/** Server component: member's own lucky draw rewards (claim codes included). */
export async function CustomerLuckyDrawRewards({
  rewards,
}: {
  rewards: LuckyDrawWinnerView[];
}) {
  if (rewards.length === 0) return null;
  const t = await getTranslations("luckyDraw");
  const statusLabel = {
    pending_notify: t("winnerStatusPendingNotify"),
    notified: t("winnerStatusNotified"),
    claimed: t("winnerStatusClaimed"),
    forfeited: t("winnerStatusForfeited"),
  } as const;

  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
        <Gift className="size-5 text-brand-600" />
        {t("myRewardsTitle")}
      </h2>
      <p className="text-xs text-muted">{t("customerMyRewardsNote")}</p>
      <ul className="space-y-3">
        {rewards.map((reward) => (
          <li
            key={reward.id}
            className="rounded-2xl border border-border bg-card p-4 shadow-sm"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-foreground">
                  {reward.prizeName}
                </p>
                <p className="text-xs text-muted">{reward.campaignTitle}</p>
              </div>
              <Badge tone={TONES[reward.status]}>
                {statusLabel[reward.status]}
              </Badge>
            </div>
            <div className="mt-3 flex items-center gap-2 rounded-xl bg-brand-50 px-3 py-2 ring-1 ring-brand-100">
              <Ticket className="size-4 shrink-0 text-brand-600" />
              <div>
                <p className="text-xs text-muted">
                  {t("myRewardsClaimCode")}
                </p>
                <p className="select-all font-mono text-base font-bold tracking-wide text-brand-700">
                  {reward.claimCode}
                </p>
              </div>
            </div>
            {reward.claimDeadlineAt && (
              <p className="mt-2 text-xs text-muted">
                {t("myRewardsDeadline")}:{" "}
                {formatDateTime(reward.claimDeadlineAt)}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
