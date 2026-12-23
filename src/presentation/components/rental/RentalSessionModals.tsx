"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useTranslations } from "next-intl";

import type { RentalResource } from "@/src/domain/entities";
import {
  extendRentalSessionAction,
  settleRentalSessionAction,
  startRentalSessionAction,
} from "@/src/presentation/actions/rental-actions";
import { satangToBaht } from "@/src/presentation/lib/money";
import { Button } from "@/src/presentation/components/ui/Button";
import { Input } from "@/src/presentation/components/ui/Input";
import { Modal } from "@/src/presentation/components/ui/Modal";
import { useToast } from "@/src/presentation/components/ui/Toast";
import { cn } from "@/src/presentation/components/ui/cn";

const QUICK_HOURS = [
  { value: "0.5", labelKey: "quick30" },
  { value: "1", labelKey: "quick60" },
  { value: "1.5", labelKey: "quick90" },
  { value: "2", labelKey: "quick120" },
  { value: "3", labelKey: "quick180" },
  { value: "", labelKey: "noPlannedEnd" },
] as const;

function toLocalDateTimeValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function StartSessionModal({
  resource,
  onClose,
  onDone,
  collapsedCustomer = false,
}: {
  resource: RentalResource | null;
  onClose: () => void;
  onDone: () => void;
  /** Focus mode: keep customer fields folded away so walk-ins start in one tap. */
  collapsedCustomer?: boolean;
}) {
  const t = useTranslations("rental");
  const toast = useToast();
  const [pending, start] = useTransition();
  const [hours, setHours] = useState("1");
  const [showCustomer, setShowCustomer] = useState(!collapsedCustomer);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!resource) return;
    const form = new FormData(e.currentTarget);
    const plannedHours = Number(hours);
    const plannedEndAt =
      Number.isFinite(plannedHours) && plannedHours > 0
        ? new Date(Date.now() + plannedHours * 3_600_000).toISOString()
        : null;
    start(async () => {
      const res = await startRentalSessionAction({
        resourceId: resource.id,
        customerName: String(form.get("customerName") ?? "").trim() || null,
        customerPhone: String(form.get("customerPhone") ?? "").trim() || null,
        plannedEndAt,
        note: String(form.get("note") ?? "").trim() || null,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("startedToast"));
        onDone();
      }
    });
  }

  return (
    <Modal open={!!resource} onClose={onClose} title={t("startTitle")}>
      {resource && (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <p className="text-sm text-muted">
            {t("startMachine", { name: resource.name })}
          </p>
          <div className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium text-foreground">
              {t("plannedHours")}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_HOURS.map((q) => {
                const active = hours === q.value;
                return (
                  <button
                    key={q.labelKey}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setHours(q.value)}
                    className={cn(
                      "rounded-full px-3 py-1.5 text-xs font-medium transition",
                      active
                        ? "bg-brand-500 text-on-brand"
                        : "border border-border bg-card text-foreground hover:bg-muted-surface",
                    )}
                  >
                    {t(q.labelKey)}
                  </button>
                );
              })}
            </div>
            <Input
              name="plannedHours"
              type="number"
              inputMode="decimal"
              min={0}
              max={24}
              step="0.5"
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              className="mt-1"
            />
          </div>
          {collapsedCustomer && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="self-start"
              onClick={() => setShowCustomer((v) => !v)}
              aria-expanded={showCustomer}
            >
              {t("addCustomer")}
            </Button>
          )}
          {showCustomer && (
            <>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium text-foreground">
                  {t("customerName")}
                </span>
                <Input name="customerName" maxLength={80} />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium text-foreground">
                  {t("customerPhone")}
                </span>
                <Input
                  name="customerPhone"
                  type="tel"
                  inputMode="tel"
                  maxLength={20}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium text-foreground">
                  {t("note")}
                </span>
                <Input name="note" maxLength={300} />
              </label>
            </>
          )}
          <div className="mt-2 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {t("startSession")}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export function ExtendSessionModal({
  session,
  onClose,
  onDone,
}: {
  session: {
    id: string;
    resourceName: string;
    plannedEndAt: string | null;
  } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("rental");
  const toast = useToast();
  const [pending, start] = useTransition();
  const [value, setValue] = useState(() => {
    if (!session) return "";
    const base = session.plannedEndAt
      ? Math.max(Date.parse(session.plannedEndAt), Date.now())
      : Date.now();
    return toLocalDateTimeValue(new Date(base + 60 * 60_000));
  });

  function submit(targetIso: string) {
    if (!session) return;
    start(async () => {
      const res = await extendRentalSessionAction({
        sessionId: session.id,
        plannedEndAt: targetIso,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("extendedToast"));
        onDone();
      }
    });
  }

  function submitForm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const ms = Date.parse(value);
    if (!Number.isFinite(ms)) {
      toast.error(t("errors.invalid_input"));
      return;
    }
    submit(new Date(ms).toISOString());
  }

  function quickAdd(minutes: number) {
    if (!session) return;
    const base = session.plannedEndAt
      ? Math.max(Date.parse(session.plannedEndAt), Date.now())
      : Date.now();
    submit(new Date(base + minutes * 60_000).toISOString());
  }

  return (
    <Modal open={!!session} onClose={onClose} title={t("extendTitle")}>
      {session && (
        <form onSubmit={submitForm} className="flex flex-col gap-3">
          <p className="text-sm text-muted">
            {t("extendMachine", { name: session.resourceName })}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => quickAdd(30)}
            >
              +30 {t("minutesShort")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => quickAdd(60)}
            >
              +1 {t("hoursShort")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => quickAdd(120)}
            >
              +2 {t("hoursShort")}
            </Button>
          </div>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-foreground">
              {t("newPlannedEnd")}
            </span>
            <Input
              type="datetime-local"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
          <div className="mt-2 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {t("extend")}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export interface RentalSettleTarget {
  sessionId: string;
  resourceName: string;
  durationMinutes: number;
  chargeSatang: number;
  customerId: string | null;
}

export function SettleSessionModal({
  target,
  hasPromptpay,
  onClose,
  onDone,
}: {
  target: RentalSettleTarget | null;
  hasPromptpay: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("rental");
  const toast = useToast();
  const [pending, start] = useTransition();
  const [method, setMethod] = useState<"cash" | "promptpay_qr" | "tab">("cash");

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!target) return;
    start(async () => {
      const res = await settleRentalSessionAction({
        sessionId: target.sessionId,
        paymentMethod: method,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("settledToast"));
        onDone();
      }
    });
  }

  return (
    <Modal open={!!target} onClose={onClose} title={t("settleTitle")}>
      {target && (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <p className="text-sm text-muted">
            {t("settleMachine", { name: target.resourceName })}
          </p>
          <div className="rounded-xl bg-muted-surface/60 px-3 py-2 text-sm text-foreground">
            {t("durationLabel", { minutes: target.durationMinutes })}
            <div className="mt-1 text-lg font-semibold">
              ฿{satangToBaht(target.chargeSatang)}
            </div>
          </div>
          <div className="flex flex-col gap-2 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="paymentMethod"
                value="cash"
                checked={method === "cash"}
                onChange={() => setMethod("cash")}
                className="size-4 accent-brand-500"
              />
              {t("paymentCash")}
            </label>
            {hasPromptpay && (
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="paymentMethod"
                  value="promptpay_qr"
                  checked={method === "promptpay_qr"}
                  onChange={() => setMethod("promptpay_qr")}
                  className="size-4 accent-brand-500"
                />
                {t("paymentPromptPay")}
              </label>
            )}
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="paymentMethod"
                value="tab"
                checked={method === "tab"}
                onChange={() => setMethod("tab")}
                disabled={!target.customerId}
                className="size-4 accent-brand-500"
              />
              {t("paymentTab")}
            </label>
            {!target.customerId && (
              <p className="text-xs text-muted">{t("paymentTabNeedsCustomer")}</p>
            )}
          </div>
          <div className="mt-2 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {t("confirmPayment")}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
