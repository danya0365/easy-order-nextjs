import { Trophy } from "lucide-react";
import { getTranslations } from "next-intl/server";

import type { PublicLuckyDrawWinner } from "@/src/domain/entities";
import { formatDate } from "@/src/presentation/lib/format-date";

/** Server component: public masked winners list. */
export async function CustomerWinnersList({
  winners,
}: {
  winners: PublicLuckyDrawWinner[];
}) {
  const t = await getTranslations("luckyDraw");
  if (winners.length === 0) {
    return <p className="text-sm text-muted">{t("customerNoWinners")}</p>;
  }
  return (
    <ul className="space-y-3">
      {winners.map((winner) => (
        <li
          key={winner.id}
          className="rounded-2xl border border-border bg-card p-4 shadow-sm"
        >
          <div className="flex items-start gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600">
              <Trophy className="size-4" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-foreground">
                {winner.displayName}
              </p>
              <p className="text-xs text-muted">{winner.maskedPhone}</p>
              <p className="mt-1 text-sm font-medium text-brand-700">
                {winner.prizeName}
              </p>
              <p className="text-xs text-muted">
                {winner.campaignTitle} · {formatDate(winner.drawnAt ?? "")}
              </p>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
