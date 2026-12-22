"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";

import { createWalkInPrintJobAction } from "@/src/presentation/actions/print-actions";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { FormField } from "@/src/presentation/components/ui/FormField";
import { Input } from "@/src/presentation/components/ui/Input";
import { Textarea } from "@/src/presentation/components/ui/Textarea";
import { useToast } from "@/src/presentation/components/ui/Toast";
import { cn } from "@/src/presentation/components/ui/cn";
import { satangToBaht } from "@/src/presentation/lib/money";

type ColorMode = "color" | "bw";
type PaperSize = "A4" | "A3" | "A5" | "letter";
type Sided = "single" | "double";
type PaymentMethod = "cash" | "promptpay_qr";

const chipBase =
  "rounded-full border px-3 py-1 text-sm font-medium transition disabled:opacity-60";

export function WalkInPrintForm() {
  const t = useTranslations("print");
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [copies, setCopies] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [colorMode, setColorMode] = useState<ColorMode>("bw");
  const [paperSize, setPaperSize] = useState<PaperSize>("A4");
  const [sided, setSided] = useState<Sided>("single");
  const [note, setNote] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!customerName.trim()) {
      setError(t("errors.invalid_input"));
      return;
    }
    setPending(true);
    try {
      const res = await createWalkInPrintJobAction({
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim() || undefined,
        copies,
        pageCount,
        colorMode,
        paperSize,
        sided,
        note: note.trim() || undefined,
        paymentMethod,
      });
      if (res.error || !res.code) {
        throw new Error(res.error ?? t("errors.invalid_input"));
      }
      toast.success(
        t("walkInCreatedPrice", {
          code: res.code,
          price: satangToBaht(res.priceSatang ?? 0),
        }),
      );
      setCustomerName("");
      setCustomerPhone("");
      setCopies(1);
      setPageCount(1);
      setNote("");
      setOpen(false);
      router.refresh();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : t("errors.invalid_input");
      setError(message);
      toast.error(message);
    } finally {
      setPending(false);
    }
  }

  if (!open) {
    return (
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        <Plus className="size-4" />
        {t("walkInTitle")}
      </Button>
    );
  }

  return (
    <Card>
      <CardHeader title={t("walkInTitle")} subtitle={t("walkInSubtitle")} />
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label={t("walkInName")} htmlFor="walkin-name">
            <Input
              id="walkin-name"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              maxLength={80}
              required
              disabled={pending}
            />
          </FormField>
          <FormField label={t("walkInPhone")} htmlFor="walkin-phone">
            <Input
              id="walkin-phone"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              maxLength={30}
              inputMode="tel"
              disabled={pending}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <FormField label={t("copiesLabel")} htmlFor="walkin-copies">
            <Input
              id="walkin-copies"
              type="number"
              min={1}
              max={999}
              value={copies}
              onChange={(e) =>
                setCopies(
                  Math.max(1, Math.min(999, Number(e.target.value) || 1)),
                )
              }
              disabled={pending}
            />
          </FormField>
          <FormField label={t("walkInPageCount")} htmlFor="walkin-pages">
            <Input
              id="walkin-pages"
              type="number"
              min={1}
              max={10000}
              value={pageCount}
              onChange={(e) =>
                setPageCount(
                  Math.max(1, Math.min(10000, Number(e.target.value) || 1)),
                )
              }
              disabled={pending}
            />
          </FormField>
        </div>

        <div>
          <p className="mb-1.5 text-sm font-medium text-foreground">
            {t("colorLabel")}
          </p>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["bw", t("bw")],
                ["color", t("color")],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={colorMode === value}
                onClick={() => setColorMode(value)}
                disabled={pending}
                className={cn(
                  chipBase,
                  colorMode === value
                    ? "border-brand-500 bg-brand-500 text-on-brand"
                    : "border-border bg-card text-foreground hover:border-brand-300",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-sm font-medium text-foreground">
            {t("paperLabel")}
          </p>
          <div className="flex flex-wrap gap-2">
            {(["A4", "A3", "A5", "letter"] as const).map((size) => (
              <button
                key={size}
                type="button"
                aria-pressed={paperSize === size}
                onClick={() => setPaperSize(size)}
                disabled={pending}
                className={cn(
                  chipBase,
                  paperSize === size
                    ? "border-brand-500 bg-brand-500 text-on-brand"
                    : "border-border bg-card text-foreground hover:border-brand-300",
                )}
              >
                {size}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-sm font-medium text-foreground">
            {t("sidedLabel")}
          </p>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["single", t("single")],
                ["double", t("double")],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={sided === value}
                onClick={() => setSided(value)}
                disabled={pending}
                className={cn(
                  chipBase,
                  sided === value
                    ? "border-brand-500 bg-brand-500 text-on-brand"
                    : "border-border bg-card text-foreground hover:border-brand-300",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-sm font-medium text-foreground">
            {t("paymentLabel")}
          </p>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["cash", t("paymentCash")],
                ["promptpay_qr", t("paymentPromptPay")],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={paymentMethod === value}
                onClick={() => setPaymentMethod(value)}
                disabled={pending}
                className={cn(
                  chipBase,
                  paymentMethod === value
                    ? "border-brand-500 bg-brand-500 text-on-brand"
                    : "border-border bg-card text-foreground hover:border-brand-300",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <FormField label={t("noteLabel")} htmlFor="walkin-note">
          <Textarea
            id="walkin-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={300}
            rows={2}
            disabled={pending}
          />
        </FormField>

        {error && (
          <p
            role="alert"
            className="rounded-xl bg-error-surface px-3 py-2 text-sm text-error"
          >
            {error}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={pending}>
            {t("walkInSubmit")}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={pending}
          >
            {t("cancel")}
          </Button>
        </div>
      </form>
    </Card>
  );
}
