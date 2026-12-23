"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Copy,
  Gift,
  Phone,
  Play,
  Save,
  Send,
  Ticket,
  Trophy,
} from "lucide-react";

import type {
  LuckyDrawCampaign,
  LuckyDrawDraw,
  LuckyDrawDrawCandidate,
  LuckyDrawPrize,
  LuckyDrawWinnerView,
} from "@/src/domain/entities";
import type { LuckyDrawStatusAction } from "@/src/application/use-cases/lucky-draw/SetLuckyDrawCampaignStatusUseCase";
import {
  claimWinnerAction,
  executeLuckyDrawAction,
  markWinnerNotifiedAction,
  setLuckyDrawCampaignStatusAction,
  updateLuckyDrawCampaignAction,
  voidLuckyDrawAction,
} from "@/src/presentation/actions/lucky-draw-actions";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { FormField } from "@/src/presentation/components/ui/FormField";
import { Input } from "@/src/presentation/components/ui/Input";
import { Textarea } from "@/src/presentation/components/ui/Textarea";
import { useConfirm } from "@/src/presentation/components/ui/ConfirmDialog";
import { useToast } from "@/src/presentation/components/ui/Toast";
import { formatDate, formatDateTime } from "@/src/presentation/lib/format-date";
import { satangToBaht } from "@/src/presentation/lib/money";

export interface LuckyDrawDetailProps {
  campaign: LuckyDrawCampaign;
  prizes: LuckyDrawPrize[];
  draws: Array<{ draw: LuckyDrawDraw; winners: LuckyDrawWinnerView[] }>;
  latestCandidates: LuckyDrawDrawCandidate[];
  nextScheduledFor: string | null;
  shopName: string;
}

type ModuleKey = "menu" | "product" | "print" | "rental";

const STATUS_ACTION_TARGET: Record<
  LuckyDrawStatusAction,
  LuckyDrawCampaign["status"]
> = {
  activate: "active",
  pause: "paused",
  resume: "active",
  end: "ended",
  archive: "archived",
};

export function LuckyDrawDetail({
  campaign,
  prizes,
  draws,
  latestCandidates,
  nextScheduledFor,
  shopName,
}: LuckyDrawDetailProps) {
  const t = useTranslations("luckyDraw");
  const toast = useToast();
  const router = useRouter();
  const confirm = useConfirm();

  const [title, setTitle] = useState(campaign.title);
  const [description, setDescription] = useState(campaign.description ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [voidingDrawId, setVoidingDrawId] = useState<string | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [claimCode, setClaimCode] = useState("");
  const [claimNote, setClaimNote] = useState("");

  const moduleLabels: Record<ModuleKey, string> = {
    menu: t("moduleMenu"),
    product: t("moduleProduct"),
    print: t("modulePrint"),
    rental: t("moduleRental"),
  };

  const statusLabels: Record<LuckyDrawCampaign["status"], string> = {
    draft: t("statusDraft"),
    active: t("statusActive"),
    paused: t("statusPaused"),
    ended: t("statusEnded"),
    archived: t("statusArchived"),
  };

  const statusTones: Record<
    LuckyDrawCampaign["status"],
    "neutral" | "success" | "warning" | "brand"
  > = {
    draft: "neutral",
    active: "success",
    paused: "warning",
    ended: "neutral",
    archived: "neutral",
  };

  const drawStatusLabels: Record<LuckyDrawDraw["status"], string> = {
    scheduled: t("drawStatusScheduled"),
    drawn: t("drawStatusDrawn"),
    skipped_no_entries: t("drawStatusSkipped"),
    voided: t("drawStatusVoided"),
  };

  const drawStatusTones: Record<
    LuckyDrawDraw["status"],
    "neutral" | "success" | "warning" | "danger" | "brand"
  > = {
    scheduled: "brand",
    drawn: "success",
    skipped_no_entries: "warning",
    voided: "danger",
  };

  const winnerStatusLabels: Record<LuckyDrawWinnerView["status"], string> = {
    pending_notify: t("winnerStatusPendingNotify"),
    notified: t("winnerStatusNotified"),
    claimed: t("winnerStatusClaimed"),
    forfeited: t("winnerStatusForfeited"),
  };

  const winnerStatusTones: Record<
    LuckyDrawWinnerView["status"],
    "neutral" | "success" | "warning" | "danger" | "brand"
  > = {
    pending_notify: "warning",
    notified: "brand",
    claimed: "success",
    forfeited: "danger",
  };

  const isLocked = campaign.rulesLockedAt !== null;
  const manualDrawExists = draws.some(
    (d) => d.draw.periodKey === "manual",
  );

  async function refresh() {
    router.refresh();
  }

  async function saveInfo() {
    setBusy("info");
    try {
      const res = await updateLuckyDrawCampaignAction({
        campaignId: campaign.id,
        title,
        description,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("updateSuccess"));
        await refresh();
      }
    } catch {
      toast.error(t("errors.generic"));
    } finally {
      setBusy(null);
    }
  }

  async function changeStatus(action: LuckyDrawStatusAction) {
    const target = STATUS_ACTION_TARGET[action];
    const label =
      action === "activate"
        ? t("actionActivate")
        : action === "pause"
          ? t("actionPause")
          : action === "resume"
            ? t("actionResume")
            : action === "end"
              ? t("actionEnd")
              : t("actionArchive");
    const ok = await confirm({
      title: t("confirmStatusTitle"),
      message:
        action === "activate"
          ? t("confirmActivateMsg")
          : t("confirmStatusMsg", { status: statusLabels[target] }),
      confirmLabel: label,
      tone: action === "end" || action === "pause" ? "danger" : "default",
    });
    if (!ok) return;
    setBusy(`status:${action}`);
    try {
      const res = await setLuckyDrawCampaignStatusAction(campaign.id, action);
      if (res.error) {
        toast.error(res.error);
      } else {
        toast.success(t("statusChanged"));
        await refresh();
      }
    } catch {
      toast.error(t("errors.generic"));
    } finally {
      setBusy(null);
    }
  }

  async function runDraw() {
    const ok = await confirm({
      title: t("drawConfirmTitle"),
      message: t("drawConfirmMsg"),
      confirmLabel: t("drawNow"),
    });
    if (!ok) return;
    setBusy("draw");
    try {
      const res = await executeLuckyDrawAction(campaign.id);
      if (res.error) {
        toast.error(res.error);
      } else if (res.success === "skipped_no_entries") {
        toast.success(t("drawSkipped"));
        await refresh();
      } else {
        toast.success(t("drawSuccess"));
        await refresh();
      }
    } catch {
      toast.error(t("errors.generic"));
    } finally {
      setBusy(null);
    }
  }

  async function submitVoid(drawId: string) {
    if (!voidReason.trim()) {
      toast.error(t("voidReasonMissing"));
      return;
    }
    setBusy(`void:${drawId}`);
    try {
      const res = await voidLuckyDrawAction(drawId, voidReason);
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("voidSuccess"));
        setVoidingDrawId(null);
        setVoidReason("");
        await refresh();
      }
    } catch {
      toast.error(t("errors.generic"));
    } finally {
      setBusy(null);
    }
  }

  async function notifyWinner(winnerId: string) {
    setBusy(`notify:${winnerId}`);
    try {
      const res = await markWinnerNotifiedAction(winnerId);
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("updateSuccess"));
        await refresh();
      }
    } catch {
      toast.error(t("errors.generic"));
    } finally {
      setBusy(null);
    }
  }

  async function claimWinner(winnerId: string) {
    const ok = await confirm({
      title: t("claimConfirmTitle"),
      message: t("claimConfirmMsg"),
      confirmLabel: t("claimPrize"),
    });
    if (!ok) return;
    setBusy(`claim:${winnerId}`);
    try {
      const res = await claimWinnerAction({ winnerId });
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("claimSuccess"));
        await refresh();
      }
    } catch {
      toast.error(t("errors.generic"));
    } finally {
      setBusy(null);
    }
  }

  async function submitClaimByCode() {
    if (!claimCode.trim()) {
      toast.error(t("errors.generic"));
      return;
    }
    setBusy("claim-code");
    try {
      const res = await claimWinnerAction({
        claimCode: claimCode.trim().toUpperCase(),
        claimNote,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("claimSuccess"));
        setClaimCode("");
        setClaimNote("");
        await refresh();
      }
    } catch {
      toast.error(t("errors.generic"));
    } finally {
      setBusy(null);
    }
  }

  async function copyWinnerMessage(w: LuckyDrawWinnerView) {
    const message = t("winnerMessage", {
      name: w.customerNameSnapshot || t("winnerUnknownName"),
      prize: w.prizeName,
      shop: shopName,
      campaign: w.campaignTitle,
      code: w.claimCode,
      deadline: w.claimDeadlineAt
        ? formatDateTime(w.claimDeadlineAt)
        : "—",
    });
    try {
      await navigator.clipboard.writeText(message);
      toast.success(t("copied"));
    } catch {
      toast.error(t("errors.generic"));
    }
  }

  function renderWinners(
    winners: LuckyDrawWinnerView[],
    campaignTitle: string,
  ) {
    if (winners.length === 0) {
      return <p className="text-sm text-muted">{t("noWinners")}</p>;
    }
    return (
      <div className="flex flex-col gap-2">
        {winners.map((w) => {
          const pending = w.status === "pending_notify" || w.status === "notified";
          return (
            <div
              key={w.id}
              className="rounded-xl border border-border p-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 font-semibold text-foreground">
                    <Trophy className="size-4 shrink-0 text-brand-600" />
                    {w.prizeName}
                  </p>
                  <p className="text-sm text-foreground">
                    {w.customerNameSnapshot || t("winnerUnknownName")}
                    {w.customerPhoneSnapshot && (
                      <>
                        {" · "}
                        <a
                          href={`tel:${w.customerPhoneSnapshot}`}
                          className="inline-flex items-center gap-1 text-brand-700 underline"
                        >
                          <Phone className="size-3" />
                          {w.customerPhoneSnapshot}
                        </a>
                      </>
                    )}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {t("claimCode")}:{" "}
                    <span className="select-all font-mono font-semibold text-foreground">
                      {w.claimCode}
                    </span>
                  </p>
                  <p className="text-xs text-muted">
                    {t("winnerDeadline")}:{" "}
                    {w.claimDeadlineAt
                      ? formatDateTime(w.claimDeadlineAt)
                      : "—"}
                    {w.claimNote ? ` · ${w.claimNote}` : ""}
                  </p>
                </div>
                <Badge tone={winnerStatusTones[w.status]}>
                  {winnerStatusLabels[w.status]}
                </Badge>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => copyWinnerMessage({ ...w, campaignTitle })}
                >
                  <Copy className="size-3.5" />
                  {t("copyMessage")}
                </Button>
                {pending && (
                  <>
                    {w.status === "pending_notify" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        loading={busy === `notify:${w.id}`}
                        onClick={() => notifyWinner(w.id)}
                      >
                        <Send className="size-3.5" />
                        {t("markNotified")}
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      loading={busy === `claim:${w.id}`}
                      onClick={() => claimWinner(w.id)}
                    >
                      <CheckCircle2 className="size-3.5" />
                      {t("claimPrize")}
                    </Button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/shop/lucky-draw"
          className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline"
        >
          <ArrowLeft className="size-4" />
          {t("backToList")}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={statusTones[campaign.status]}>
            {statusLabels[campaign.status]}
          </Badge>
          {isLocked && (
            <span className="text-xs text-muted">{t("rulesLockedHint")}</span>
          )}
        </div>
      </div>

      <div>
        <h1 className="text-xl font-bold text-foreground">{campaign.title}</h1>
        <p className="mt-0.5 text-sm text-muted">{t("detailTitle")}</p>
      </div>

      {campaign.status !== "archived" && (
        <Card>
          <CardHeader title={t("campaignInfo")} />
          <div className="flex flex-col gap-3">
            <FormField label={t("titleLabel")} htmlFor="detailTitle">
              <Input
                id="detailTitle"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={160}
              />
            </FormField>
            <FormField label={t("descriptionLabel")} htmlFor="detailDescription">
              <Textarea
                id="detailDescription"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                maxLength={2000}
              />
            </FormField>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                loading={busy === "info"}
                onClick={saveInfo}
              >
                <Save className="size-4" />
                {t("saveInfo")}
              </Button>
              {!isLocked && (
                <Link
                  href={`/shop/lucky-draw/${campaign.id}/edit`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-sm font-medium text-foreground transition hover:bg-muted-surface"
                >
                  {t("editRules")}
                </Link>
              )}
            </div>
          </div>
        </Card>
      )}

      <Card>
        <CardHeader title={t("rulesTitle")} />
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs text-muted">{t("scheduleTypeLabel")}</p>
            <p className="font-medium">
              {campaign.scheduleType === "monthly"
                ? t("scheduleMonthly")
                : t("scheduleManual")}
              {campaign.scheduleType === "monthly" &&
                ` · ${t("scheduleDayOfMonth")} ${campaign.scheduleConfig.dayOfMonth ?? 1} · ${campaign.scheduleConfig.time ?? "09:00"}`}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted">{t("periodLabel")}</p>
            <p className="font-medium">
              {formatDateTime(campaign.startsAt)} –{" "}
              {formatDateTime(campaign.endsAt)}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted">{t("eligibleModulesLabel")}</p>
            <p className="font-medium">
              {campaign.eligibilityConfig.modules
                .map((m) => moduleLabels[m])
                .join(", ")}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted">{t("ticketBasisLabel")}</p>
            <p className="font-medium">
              {campaign.eligibilityConfig.ticketBasis === "per_spend"
                ? t("ticketPerSpend", {
                    step: campaign.eligibilityConfig.stepSatang / 100,
                  })
                : t("ticketPerOrder")}
              {" · "}
              {t("maxTicketsPerCustomerLabel")}{" "}
              {campaign.eligibilityConfig.maxTicketsPerCustomer}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted">{t("budgetModeLabel")}</p>
            <p className="font-medium">
              {campaign.budgetConfig.mode === "per_module"
                ? t("budgetPerModule")
                : t("budgetCombined")}{" "}
              · {campaign.budgetConfig.ratioPercent}%
            </p>
          </div>
          <div>
            <p className="text-xs text-muted">{t("budgetModulesLabel")}</p>
            <p className="font-medium">
              {campaign.budgetConfig.modules
                .map((m) => moduleLabels[m])
                .join(", ")}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted">{t("budgetRange")}</p>
            <p className="font-medium">
              {satangToBaht(campaign.budgetConfig.minSatang)} –{" "}
              {campaign.budgetConfig.maxSatang > 0
                ? `${satangToBaht(campaign.budgetConfig.maxSatang)} บาท`
                : t("detailUnlimited")}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted">{t("claimDeadlineDaysLabel")}</p>
            <p className="font-medium">{campaign.claimDeadlineDays}</p>
          </div>
          {campaign.budgetConfig.overrideReason && (
            <div className="sm:col-span-2">
              <p className="text-xs text-muted">{t("overrideReasonLabel")}</p>
              <p className="font-medium">{campaign.budgetConfig.overrideReason}</p>
            </div>
          )}
          {!isLocked && (
            <p className="text-xs text-muted sm:col-span-2">
              {t("rulesUnlockedHint")}
            </p>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader title={t("prizeSection")} />
        {prizes.length === 0 ? (
          <p className="text-sm text-muted">{t("noPrizes")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {prizes.map((p) => (
              <li
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="font-medium text-foreground">
                    #{p.rank} {p.name}
                  </p>
                  {p.description && (
                    <p className="text-xs text-muted">{p.description}</p>
                  )}
                </div>
                <div className="text-right text-sm">
                  <p className="font-semibold">
                    {satangToBaht(p.valueSatang)} บาท × {p.quantity}
                  </p>
                  <p className="text-xs text-muted">
                    {satangToBaht(p.valueSatang * p.quantity)} บาท
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title={t("drawsTitle")} />
        <div className="flex flex-col gap-3">
          {campaign.status === "active" && campaign.scheduleType === "manual" && !manualDrawExists && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl bg-brand-50 p-3 ring-1 ring-brand-100">
              <p className="text-sm text-brand-700">
                {t("drawPendingManual")}
              </p>
              <Button
                type="button"
                loading={busy === "draw"}
                onClick={runDraw}
              >
                <Play className="size-4" />
                {busy === "draw" ? t("drawing") : t("drawNow")}
              </Button>
            </div>
          )}
          {campaign.status === "active" && campaign.scheduleType === "monthly" && (
            <div className="rounded-xl bg-brand-50 p-3 ring-1 ring-brand-100">
              <p className="text-sm font-medium text-brand-700">
                {t("drawPendingMonthly")}
              </p>
              {nextScheduledFor && (
                <p className="mt-1 text-sm text-brand-700">
                  {t("drawScheduledLabel")}: {formatDateTime(nextScheduledFor)}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {campaign.status === "draft" && (
              <>
                <Button
                  type="button"
                  loading={busy === "status:activate"}
                  onClick={() => changeStatus("activate")}
                >
                  {t("actionActivate")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  loading={busy === "status:archive"}
                  onClick={() => changeStatus("archive")}
                >
                  {t("actionArchive")}
                </Button>
              </>
            )}
            {campaign.status === "active" && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  loading={busy === "status:pause"}
                  onClick={() => changeStatus("pause")}
                >
                  {t("actionPause")}
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  loading={busy === "status:end"}
                  onClick={() => changeStatus("end")}
                >
                  {t("actionEnd")}
                </Button>
              </>
            )}
            {campaign.status === "paused" && (
              <>
                <Button
                  type="button"
                  loading={busy === "status:resume"}
                  onClick={() => changeStatus("resume")}
                >
                  {t("actionResume")}
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  loading={busy === "status:end"}
                  onClick={() => changeStatus("end")}
                >
                  {t("actionEnd")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  loading={busy === "status:archive"}
                  onClick={() => changeStatus("archive")}
                >
                  {t("actionArchive")}
                </Button>
              </>
            )}
            {campaign.status === "ended" && (
              <Button
                type="button"
                variant="outline"
                loading={busy === "status:archive"}
                onClick={() => changeStatus("archive")}
              >
                {t("actionArchive")}
              </Button>
            )}
          </div>

          {campaign.status === "draft" && prizes.length === 0 && (
            <p className="text-xs text-muted">{t("activateNeedsPrizes")}</p>
          )}

          {draws.length === 0 ? (
            <p className="text-sm text-muted">{t("noDraws")}</p>
          ) : (
            <div className="flex flex-col gap-3">
              {draws.map(({ draw, winners }) => {
                const hasClaimed = winners.some(
                  (w) => w.status === "claimed",
                );
                const canVoid = draw.status === "drawn" && !hasClaimed;
                return (
                  <div
                    key={draw.id}
                    className="rounded-xl border border-border p-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="flex flex-wrap items-center gap-2 font-semibold text-foreground">
                          <Gift className="size-4 text-brand-600" />
                          {draw.periodKey}
                          <Badge tone={drawStatusTones[draw.status]}>
                            {drawStatusLabels[draw.status]}
                          </Badge>
                        </p>
                        <p className="mt-0.5 text-xs text-muted">
                          {t("drawAt")}:{" "}
                          {draw.drawnAt ? formatDateTime(draw.drawnAt) : "—"} ·{" "}
                          {draw.trigger === "cron"
                            ? t("triggerCron")
                            : t("triggerManual")}
                        </p>
                        <p className="mt-0.5 text-xs text-muted">
                          {t("drawRangeLabel")}: {formatDate(draw.periodStart)} –{" "}
                          {formatDate(draw.periodEnd)}
                        </p>
                      </div>
                      {canVoid && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setVoidingDrawId(draw.id);
                            setVoidReason("");
                          }}
                        >
                          <Ban className="size-3.5" />
                          {t("voidDraw")}
                        </Button>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2 text-xs text-muted">
                      <span className="inline-flex items-center gap-1">
                        <Ticket className="size-3.5" />
                        {t("drawStats", {
                          customers: draw.candidateCount,
                          orders: draw.eligibleOrderCount,
                          tickets: draw.totalTickets,
                        })}
                      </span>
                      <span>
                        {t("drawWinnerCount", { count: winners.length })}
                      </span>
                    </div>
                    {draw.budgetSnapshot && (
                      <div className="mt-2 rounded-lg bg-muted-surface px-3 py-2 text-xs">
                        <p className="font-medium text-foreground">
                          {t("budgetSnapshot")}
                        </p>
                        <p className="mt-0.5 text-muted">
                          {t("budgetRecommended")}:{" "}
                          {satangToBaht(
                            draw.budgetSnapshot.recommendedBudgetSatang,
                          )}{" "}
                          บาท · {t("prizeTotalLabel")}:{" "}
                          {satangToBaht(draw.budgetSnapshot.prizeTotalSatang)}{" "}
                          บาท
                        </p>
                        {draw.budgetSnapshot.overBudget && (
                          <p className="mt-1 flex items-center gap-1 text-warning">
                            <AlertTriangle className="size-3.5" />
                            {t("overBudget")}
                            {draw.budgetSnapshot.overrideReason
                              ? ` · ${draw.budgetSnapshot.overrideReason}`
                              : ""}
                          </p>
                        )}
                      </div>
                    )}
                    {draw.status === "voided" && draw.voidReason && (
                      <p className="mt-2 text-xs text-muted">
                        {t("voidReasonLabel")}: {draw.voidReason}
                      </p>
                    )}
                    {voidingDrawId === draw.id && (
                      <div className="mt-3 rounded-lg border border-border p-3">
                        <FormField
                          label={t("voidReasonLabel")}
                          htmlFor={`void-reason-${draw.id}`}
                        >
                          <Textarea
                            id={`void-reason-${draw.id}`}
                            value={voidReason}
                            onChange={(e) => setVoidReason(e.target.value)}
                            placeholder={t("voidReasonPlaceholder")}
                            rows={2}
                          />
                        </FormField>
                        <div className="mt-2 flex gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="danger"
                            loading={busy === `void:${draw.id}`}
                            onClick={() => submitVoid(draw.id)}
                          >
                            {t("voidDraw")}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setVoidingDrawId(null)}
                          >
                            {t("backToList")}
                          </Button>
                        </div>
                      </div>
                    )}
                    <div className="mt-3">
                      {renderWinners(winners, campaign.title)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader title={t("claimByCodeTitle")} />
        <div className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label={t("claimCode")} htmlFor="claimCodeInput">
              <Input
                id="claimCodeInput"
                value={claimCode}
                onChange={(e) => setClaimCode(e.target.value.toUpperCase())}
                placeholder={t("claimCodePlaceholder")}
                className="font-mono uppercase"
              />
            </FormField>
            <FormField label={t("claimNoteLabel")} htmlFor="claimNoteInput">
              <Input
                id="claimNoteInput"
                value={claimNote}
                onChange={(e) => setClaimNote(e.target.value)}
                placeholder={t("claimNotePlaceholder")}
                maxLength={500}
              />
            </FormField>
          </div>
          <div>
            <Button
              type="button"
              size="sm"
              loading={busy === "claim-code"}
              onClick={submitClaimByCode}
            >
              <CheckCircle2 className="size-4" />
              {t("claimButton")}
            </Button>
          </div>
        </div>
      </Card>

      {latestCandidates.length > 0 && (
        <Card>
          <details>
            <summary className="cursor-pointer text-sm font-semibold text-foreground">
              {t("candidatesTitle")} ({latestCandidates.length})
            </summary>
            <ul className="mt-2 flex flex-col gap-1 text-xs text-muted">
              {latestCandidates.slice(0, 100).map((c) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center gap-x-2 rounded-lg border border-border px-2 py-1"
                >
                  <span className="font-medium text-foreground">
                    {moduleLabels[c.lineKind]}
                  </span>
                  <span>#{c.orderId.slice(-8)}</span>
                  <span>{satangToBaht(c.spendSatang)} บาท</span>
                  <span className="ml-auto">
                    {t("ticketCount", { count: c.ticketCount })}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        </Card>
      )}
    </div>
  );
}
