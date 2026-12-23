"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  AlertTriangle,
  Calculator,
  Gift,
  Plus,
  Save,
  Trash2,
  Users,
} from "lucide-react";

import type {
  LuckyDrawCampaign,
  LuckyDrawPrize,
} from "@/src/domain/entities";
import {
  createLuckyDrawCampaignAction,
  previewLuckyDrawAction,
  updateLuckyDrawCampaignAction,
} from "@/src/presentation/actions/lucky-draw-actions";
import type {
  LuckyDrawCampaignFormInput,
  LuckyDrawModuleKey,
  LuckyDrawPreviewResult,
  LuckyDrawPrizeFormRow,
} from "@/src/presentation/lib/lucky-draw-form-types";
import { satangToBaht } from "@/src/presentation/lib/money";
import { isoToBangkokLocal } from "@/src/presentation/lib/bangkok-time";
import { formatDate } from "@/src/presentation/lib/format-date";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { FormField } from "@/src/presentation/components/ui/FormField";
import { Input } from "@/src/presentation/components/ui/Input";
import { Textarea } from "@/src/presentation/components/ui/Textarea";
import { useToast } from "@/src/presentation/components/ui/Toast";

const MODULE_KEYS: LuckyDrawModuleKey[] = ["menu", "product", "print", "rental"];

function toNum(raw: string, fallback = 0): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function toggleModule(
  list: LuckyDrawModuleKey[],
  setList: (next: LuckyDrawModuleKey[]) => void,
  module: LuckyDrawModuleKey,
) {
  setList(
    list.includes(module) ? list.filter((m) => m !== module) : [...list, module],
  );
}

export function LuckyDrawCampaignForm({
  defaultStartsAtLocal,
  defaultEndsAtLocal,
  initial,
}: {
  defaultStartsAtLocal: string;
  defaultEndsAtLocal: string;
  initial?: { campaign: LuckyDrawCampaign; prizes: LuckyDrawPrize[] };
}) {
  const t = useTranslations("luckyDraw");
  const toast = useToast();
  const router = useRouter();
  const c = initial?.campaign;

  const [title, setTitle] = useState(c?.title ?? "");
  const [description, setDescription] = useState(c?.description ?? "");
  const [scheduleType, setScheduleType] = useState<"manual" | "monthly">(
    c?.scheduleType ?? "manual",
  );
  const [dayOfMonth, setDayOfMonth] = useState(
    String(c?.scheduleConfig.dayOfMonth ?? 1),
  );
  const [scheduleTime, setScheduleTime] = useState(
    c?.scheduleConfig.time ?? "09:00",
  );
  const [startsAtLocal, setStartsAtLocal] = useState(
    c ? isoToBangkokLocal(c.startsAt) : defaultStartsAtLocal,
  );
  const [endsAtLocal, setEndsAtLocal] = useState(
    c ? isoToBangkokLocal(c.endsAt) : defaultEndsAtLocal,
  );

  const [modules, setModules] = useState<LuckyDrawModuleKey[]>(
    c?.eligibilityConfig.modules ?? ["menu"],
  );
  const [ticketBasis, setTicketBasis] = useState<"per_order" | "per_spend">(
    c?.eligibilityConfig.ticketBasis ?? "per_order",
  );
  const [stepBaht, setStepBaht] = useState(
    String((c?.eligibilityConfig.stepSatang ?? 10_000) / 100),
  );
  const [maxTickets, setMaxTickets] = useState(
    String(c?.eligibilityConfig.maxTicketsPerCustomer ?? 20),
  );

  const [budgetMode, setBudgetMode] = useState<"combined" | "per_module">(
    c?.budgetConfig.mode ?? "combined",
  );
  const [budgetModules, setBudgetModules] = useState<LuckyDrawModuleKey[]>(
    c?.budgetConfig.modules ?? ["menu"],
  );
  const [ratioPercent, setRatioPercent] = useState(
    String(c?.budgetConfig.ratioPercent ?? 5),
  );
  const [minBaht, setMinBaht] = useState(
    String((c?.budgetConfig.minSatang ?? 0) / 100),
  );
  const [maxBaht, setMaxBaht] = useState(
    String((c?.budgetConfig.maxSatang ?? 0) / 100),
  );
  const [estPrint, setEstPrint] = useState(
    String(c?.budgetConfig.estimatedCostPercents?.print ?? 30),
  );
  const [estRental, setEstRental] = useState(
    String(c?.budgetConfig.estimatedCostPercents?.rental ?? 30),
  );
  const [overrideReason, setOverrideReason] = useState(
    c?.budgetConfig.overrideReason ?? "",
  );

  const [prizes, setPrizes] = useState<LuckyDrawPrizeFormRow[]>(() =>
    initial && initial.prizes.length > 0
      ? initial.prizes.map((p) => ({
          name: p.name,
          description: p.description ?? "",
          quantity: p.quantity,
          valueBaht: p.valueSatang / 100,
        }))
      : [{ name: "", description: "", quantity: 1, valueBaht: 0 }],
  );
  const [claimDeadlineDays, setClaimDeadlineDays] = useState(
    String(c?.claimDeadlineDays ?? 7),
  );
  const [announcePublicly, setAnnouncePublicly] = useState(
    c?.announcePublicly ?? true,
  );

  const [preview, setPreview] = useState<LuckyDrawPreviewResult | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);

  const moduleLabels: Record<LuckyDrawModuleKey, string> = {
    menu: t("moduleMenu"),
    product: t("moduleProduct"),
    print: t("modulePrint"),
    rental: t("moduleRental"),
  };

  function buildInput(): LuckyDrawCampaignFormInput {
    return {
      title,
      description,
      scheduleType,
      scheduleDayOfMonth: toNum(dayOfMonth, 1),
      scheduleTime,
      startsAtLocal,
      endsAtLocal,
      modules,
      ticketBasis,
      stepBaht: toNum(stepBaht),
      maxTicketsPerCustomer: toNum(maxTickets, 20),
      budgetMode,
      budgetModules,
      ratioPercent: toNum(ratioPercent),
      minBaht: toNum(minBaht),
      maxBaht: toNum(maxBaht),
      estimatedCostPrintPercent: toNum(estPrint, 30),
      estimatedCostRentalPercent: toNum(estRental, 30),
      overrideReason,
      prizes,
      claimDeadlineDays: toNum(claimDeadlineDays, 7),
      announcePublicly,
    };
  }

  async function runPreview() {
    setPreviewing(true);
    try {
      const res = await previewLuckyDrawAction(buildInput());
      if (res.error) toast.error(res.error);
      else if (res.preview) {
        setPreview(res.preview);
        toast.success(t("previewSuccess"));
      }
    } catch {
      toast.error(t("errors.generic"));
    } finally {
      setPreviewing(false);
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    try {
      const input = buildInput();
      const res =
        initial !== undefined
          ? await updateLuckyDrawCampaignAction({
              ...input,
              campaignId: initial.campaign.id,
            })
          : await createLuckyDrawCampaignAction(input);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(
        initial !== undefined ? t("updateSuccess") : t("createSuccess"),
      );
      if (res.campaignId) {
        router.push(`/shop/lucky-draw/${res.campaignId}`);
      } else {
        router.push("/shop/lucky-draw");
      }
      router.refresh();
    } catch {
      toast.error(t("errors.generic"));
    } finally {
      setSaving(false);
    }
  }

  function updatePrize(index: number, patch: Partial<LuckyDrawPrizeFormRow>) {
    setPrizes((rows) =>
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <Card>
        <CardHeader title={t("basicSection")} />
        <div className="flex flex-col gap-4">
          <FormField label={t("titleLabel")} htmlFor="luckyDrawTitle">
            <Input
              id="luckyDrawTitle"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("titlePlaceholder")}
              maxLength={160}
              required
            />
          </FormField>
          <FormField label={t("descriptionLabel")} htmlFor="luckyDrawDescription">
            <Textarea
              id="luckyDrawDescription"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("descriptionPlaceholder")}
              rows={3}
              maxLength={2000}
            />
          </FormField>
        </div>
      </Card>

      <Card>
        <CardHeader title={t("periodSection")} />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t("startsAtLabel")} htmlFor="luckyDrawStartsAt">
            <Input
              id="luckyDrawStartsAt"
              type="datetime-local"
              value={startsAtLocal}
              onChange={(e) => setStartsAtLocal(e.target.value)}
              required
            />
          </FormField>
          <FormField label={t("endsAtLabel")} htmlFor="luckyDrawEndsAt">
            <Input
              id="luckyDrawEndsAt"
              type="datetime-local"
              value={endsAtLocal}
              onChange={(e) => setEndsAtLocal(e.target.value)}
              required
            />
          </FormField>
          <FormField label={t("scheduleTypeLabel")} htmlFor="luckyDrawScheduleType">
            <select
              id="luckyDrawScheduleType"
              value={scheduleType}
              onChange={(e) =>
                setScheduleType(e.target.value as "manual" | "monthly")
              }
              className="w-full rounded-lg border border-border bg-card px-3 py-2 text-foreground outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
            >
              <option value="manual">{t("scheduleManual")}</option>
              <option value="monthly">{t("scheduleMonthly")}</option>
            </select>
          </FormField>
          {scheduleType === "monthly" && (
            <>
              <FormField
                label={t("scheduleDayOfMonth")}
                htmlFor="luckyDrawDayOfMonth"
              >
                <Input
                  id="luckyDrawDayOfMonth"
                  type="number"
                  min={1}
                  max={31}
                  value={dayOfMonth}
                  onChange={(e) => setDayOfMonth(e.target.value)}
                />
              </FormField>
              <FormField
                label={t("scheduleTime")}
                htmlFor="luckyDrawScheduleTime"
              >
                <Input
                  id="luckyDrawScheduleTime"
                  type="time"
                  value={scheduleTime}
                  onChange={(e) => setScheduleTime(e.target.value)}
                />
              </FormField>
              <p className="text-xs text-muted sm:col-span-2">
                {t("scheduleMonthlyHint")}
              </p>
            </>
          )}
          <p className="text-xs text-muted sm:col-span-2">{t("timeHint")}</p>
        </div>
      </Card>

      <Card>
        <CardHeader title={t("eligibilitySection")} />
        <div className="flex flex-col gap-4">
          <div>
            <p className="mb-1.5 text-sm font-medium text-foreground">
              {t("eligibleModulesLabel")}
            </p>
            <div className="flex flex-wrap gap-3">
              {MODULE_KEYS.map((m) => (
                <label key={m} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={modules.includes(m)}
                    onChange={() => toggleModule(modules, setModules, m)}
                    className="size-4 accent-brand-500"
                  />
                  {moduleLabels[m]}
                </label>
              ))}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label={t("ticketBasisLabel")} htmlFor="luckyDrawTicketBasis">
              <select
                id="luckyDrawTicketBasis"
                value={ticketBasis}
                onChange={(e) =>
                  setTicketBasis(e.target.value as "per_order" | "per_spend")
                }
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-foreground outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
              >
                <option value="per_order">{t("ticketPerOrder")}</option>
                <option value="per_spend">
                  {t("ticketPerSpend", { step: toNum(stepBaht) })}
                </option>
              </select>
            </FormField>
            <FormField label={t("maxTicketsPerCustomerLabel")} htmlFor="luckyDrawMaxTickets">
              <Input
                id="luckyDrawMaxTickets"
                type="number"
                min={0}
                max={10000}
                value={maxTickets}
                onChange={(e) => setMaxTickets(e.target.value)}
              />
            </FormField>
            {ticketBasis === "per_spend" && (
              <FormField label={t("stepBahtLabel")} htmlFor="luckyDrawStepBaht">
                <Input
                  id="luckyDrawStepBaht"
                  type="number"
                  min={1}
                  step="0.01"
                  value={stepBaht}
                  onChange={(e) => setStepBaht(e.target.value)}
                />
              </FormField>
            )}
          </div>
          <p className="text-xs text-muted">{t("eligibilityHint")}</p>
        </div>
      </Card>

      <Card>
        <CardHeader title={t("budgetSection")} />
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label={t("budgetModeLabel")} htmlFor="luckyDrawBudgetMode">
              <select
                id="luckyDrawBudgetMode"
                value={budgetMode}
                onChange={(e) =>
                  setBudgetMode(e.target.value as "combined" | "per_module")
                }
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-foreground outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
              >
                <option value="combined">{t("budgetCombined")}</option>
                <option value="per_module">{t("budgetPerModule")}</option>
              </select>
            </FormField>
            <FormField label={t("ratioPercentLabel")} htmlFor="luckyDrawRatio">
              <Input
                id="luckyDrawRatio"
                type="number"
                min={0}
                max={100}
                step="0.01"
                value={ratioPercent}
                onChange={(e) => setRatioPercent(e.target.value)}
              />
            </FormField>
          </div>
          <div>
            <p className="mb-1.5 text-sm font-medium text-foreground">
              {t("budgetModulesLabel")}
            </p>
            <div className="flex flex-wrap gap-3">
              {MODULE_KEYS.map((m) => (
                <label key={m} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={budgetModules.includes(m)}
                    onChange={() =>
                      toggleModule(budgetModules, setBudgetModules, m)
                    }
                    className="size-4 accent-brand-500"
                  />
                  {moduleLabels[m]}
                </label>
              ))}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label={t("minBahtLabel")} htmlFor="luckyDrawMinBaht">
              <Input
                id="luckyDrawMinBaht"
                type="number"
                min={0}
                step="0.01"
                value={minBaht}
                onChange={(e) => setMinBaht(e.target.value)}
              />
            </FormField>
            <FormField label={t("maxBahtLabel")} htmlFor="luckyDrawMaxBaht">
              <Input
                id="luckyDrawMaxBaht"
                type="number"
                min={0}
                step="0.01"
                value={maxBaht}
                onChange={(e) => setMaxBaht(e.target.value)}
              />
            </FormField>
          </div>
          <div className="rounded-xl border border-border p-3">
            <p className="text-sm font-medium text-foreground">
              {t("estimatedCostTitle")}
            </p>
            <p className="mb-3 mt-0.5 text-xs text-muted">
              {t("estimatedCostHint")}
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label={t("estimatedCostPrintLabel")}
                htmlFor="luckyDrawEstPrint"
              >
                <Input
                  id="luckyDrawEstPrint"
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={estPrint}
                  onChange={(e) => setEstPrint(e.target.value)}
                />
              </FormField>
              <FormField
                label={t("estimatedCostRentalLabel")}
                htmlFor="luckyDrawEstRental"
              >
                <Input
                  id="luckyDrawEstRental"
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={estRental}
                  onChange={(e) => setEstRental(e.target.value)}
                />
              </FormField>
            </div>
          </div>
          <FormField label={t("overrideReasonLabel")} htmlFor="luckyDrawOverride">
            <Input
              id="luckyDrawOverride"
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder={t("overrideReasonPlaceholder")}
              maxLength={500}
            />
          </FormField>
        </div>
      </Card>

      <Card>
        <CardHeader title={t("prizeSection")} />
        <div className="flex flex-col gap-3">
          {prizes.length === 0 && (
            <p className="text-sm text-muted">{t("noPrizes")}</p>
          )}
          {prizes.map((row, index) => (
            <div
              key={index}
              className="grid gap-3 rounded-xl border border-border p-3 sm:grid-cols-[1fr_120px_140px_auto]"
            >
              <FormField label={t("prizeNameLabel")}>
                <Input
                  value={row.name}
                  onChange={(e) => updatePrize(index, { name: e.target.value })}
                  placeholder={t("prizeNamePlaceholder")}
                  maxLength={120}
                />
              </FormField>
              <FormField label={t("prizeQtyLabel")}>
                <Input
                  type="number"
                  min={1}
                  max={1000}
                  value={row.quantity}
                  onChange={(e) =>
                    updatePrize(index, {
                      quantity: toNum(e.target.value, 1),
                    })
                  }
                />
              </FormField>
              <FormField label={t("prizeValueBahtLabel")}>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={row.valueBaht}
                  onChange={(e) =>
                    updatePrize(index, { valueBaht: toNum(e.target.value) })
                  }
                />
              </FormField>
              <div className="flex items-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setPrizes((rows) => rows.filter((_, i) => i !== index))
                  }
                  aria-label={t("removePrize")}
                >
                  <Trash2 className="size-4" />
                  {t("removePrize")}
                </Button>
              </div>
            </div>
          ))}
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setPrizes((rows) => [
                  ...rows,
                  {
                    name: "",
                    description: "",
                    quantity: 1,
                    valueBaht: 0,
                  },
                ])
              }
            >
              <Plus className="size-4" />
              {t("addPrize")}
            </Button>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title={t("publishSection")} />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label={t("claimDeadlineDaysLabel")}
            htmlFor="luckyDrawClaimDeadline"
          >
            <Input
              id="luckyDrawClaimDeadline"
              type="number"
              min={1}
              max={365}
              value={claimDeadlineDays}
              onChange={(e) => setClaimDeadlineDays(e.target.value)}
            />
          </FormField>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input
              type="checkbox"
              checked={announcePublicly}
              onChange={(e) => setAnnouncePublicly(e.target.checked)}
              className="size-4 accent-brand-500"
            />
            {t("announcePubliclyLabel")}
          </label>
        </div>
      </Card>

      <Card>
        <CardHeader title={t("budgetPreviewTitle")} />
        {!preview ? (
          <p className="text-sm text-muted">{t("noPreviewData")}</p>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-brand-50 p-3 ring-1 ring-brand-100">
                <p className="text-xs text-muted">{t("budgetRecommended")}</p>
                <p className="text-lg font-bold text-brand-700">
                  {satangToBaht(preview.budget.recommendedBudgetSatang)} บาท
                </p>
              </div>
              <div className="rounded-xl border border-border p-3">
                <p className="text-xs text-muted">{t("prizeTotalLabel")}</p>
                <p className="text-lg font-bold text-foreground">
                  {satangToBaht(preview.budget.prizeTotalSatang)} บาท
                </p>
              </div>
              <div className="rounded-xl border border-border p-3">
                <p className="text-xs text-muted">{t("budgetRange")}</p>
                <p className="text-sm font-medium text-foreground">
                  {satangToBaht(preview.budget.minSatang)} –{" "}
                  {preview.budget.maxSatang > 0
                    ? `${satangToBaht(preview.budget.maxSatang)} บาท`
                    : t("detailUnlimited")}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {formatDate(preview.periodStart)} –{" "}
                  {formatDate(preview.periodEnd)}
                </p>
              </div>
            </div>
            {preview.budget.overBudget ? (
              <p className="flex items-center gap-2 rounded-xl bg-warning-surface px-3 py-2 text-sm text-warning">
                <AlertTriangle className="size-4 shrink-0" />
                {t("overBudget")}
              </p>
            ) : (
              <p className="flex items-center gap-2 rounded-xl bg-success-surface px-3 py-2 text-sm text-success">
                <Gift className="size-4 shrink-0" />
                {t("withinBudget")}
              </p>
            )}
            {preview.budget.missingCostQuantity > 0 && (
              <p className="text-xs text-muted">
                {t("missingCost", {
                  count: preview.budget.missingCostQuantity,
                })}
              </p>
            )}
            <div>
              <p className="mb-2 text-sm font-medium text-foreground">
                {t("profitRowsTitle")}
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-muted">
                    <tr>
                      <th className="py-1 pr-2">{t("eligibleModulesLabel")}</th>
                      <th className="py-1 pr-2">{t("profitRevenue")}</th>
                      <th className="py-1 pr-2">{t("profitRefunds")}</th>
                      <th className="py-1 pr-2">{t("profitCogs")}</th>
                      <th className="py-1">{t("profitProfit")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.moduleProfits.map((p) => (
                      <tr key={p.module} className="border-t border-border">
                        <td className="py-1.5 pr-2">{moduleLabels[p.module]}</td>
                        <td className="py-1.5 pr-2">
                          {satangToBaht(p.revenueSatang)}
                        </td>
                        <td className="py-1.5 pr-2">
                          {satangToBaht(p.refundsSatang)}
                        </td>
                        <td className="py-1.5 pr-2">
                          {satangToBaht(p.cogsSatang)}
                          {p.cogsEstimated && (
                            <Badge tone="neutral" className="ml-1">
                              {t("profitEstimated")}
                            </Badge>
                          )}
                        </td>
                        <td className="py-1.5 font-medium">
                          {satangToBaht(p.profitSatang)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <div className="rounded-lg border border-border p-2">
                <p className="text-xs text-muted">{t("eligibleOrdersLabel")}</p>
                <p className="font-semibold">{preview.pool.eligibleOrderCount}</p>
              </div>
              <div className="rounded-lg border border-border p-2">
                <p className="text-xs text-muted">{t("anonymousOrdersLabel")}</p>
                <p className="font-semibold">
                  {preview.pool.anonymousEligibleOrders}
                </p>
              </div>
              <div className="rounded-lg border border-border p-2">
                <p className="text-xs text-muted">{t("refundedOrdersLabel")}</p>
                <p className="font-semibold">
                  {preview.pool.refundedExcludedOrders}
                </p>
              </div>
              <div className="rounded-lg border border-border p-2">
                <p className="text-xs text-muted">{t("customersLabel")}</p>
                <p className="font-semibold">{preview.pool.customerCount}</p>
              </div>
              <div className="rounded-lg border border-border p-2">
                <p className="text-xs text-muted">{t("ticketsLabel")}</p>
                <p className="font-semibold">{preview.pool.totalTickets}</p>
              </div>
            </div>
            <div>
              <p className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-foreground">
                <Users className="size-4 text-muted" />
                {t("sampleTitle")}
              </p>
              {preview.pool.sample.length === 0 ? (
                <p className="text-sm text-muted">{t("emptySample")}</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {preview.pool.sample.map((e) => (
                    <li
                      key={e.orderId}
                      className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg border border-border px-3 py-1.5"
                    >
                      <span className="font-medium">
                        {e.customerName || "—"}
                      </span>
                      <span className="text-muted">{e.customerPhone || "—"}</span>
                      <span className="text-xs text-muted">
                        {moduleLabels[e.lineKind]}
                      </span>
                      <span className="ml-auto text-xs text-muted">
                        {satangToBaht(e.spendSatang)} บาท ·{" "}
                        {t("ticketCount", { count: e.tickets })}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Card>

      <div className="sticky bottom-16 z-20 flex flex-wrap items-center justify-end gap-2 rounded-2xl border border-border bg-card/95 p-3 shadow-sm backdrop-blur">
        <Button
          type="button"
          variant="outline"
          onClick={runPreview}
          loading={previewing}
        >
          <Calculator className="size-4" />
          {previewing ? t("previewing") : t("previewButton")}
        </Button>
        <Button type="submit" loading={saving}>
          <Save className="size-4" />
          {saving
            ? t("saving")
            : initial !== undefined
              ? t("saveChanges")
              : t("saveDraft")}
        </Button>
      </div>
    </form>
  );
}
