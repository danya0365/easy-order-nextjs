"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { setPrintPricingAction } from "@/src/presentation/actions/print-actions";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { FormField } from "@/src/presentation/components/ui/FormField";
import { Input } from "@/src/presentation/components/ui/Input";
import { useToast } from "@/src/presentation/components/ui/Toast";

function toBahtInput(satang: number): string {
  return String(satang / 100);
}

export function PrintPricingForm({
  rule,
  isDefault,
}: {
  rule: {
    bwPriceSatangPerPage: number;
    colorPriceSatangPerPage: number;
    a3SurchargeSatang: number;
    a5SurchargeSatang: number;
    letterSurchargeSatang: number;
    doubleSidedDiscountPercent: number;
    minimumChargeSatang: number;
  };
  isDefault: boolean;
}) {
  const t = useTranslations("print");
  const toast = useToast();
  const router = useRouter();
  const [bw, setBw] = useState(toBahtInput(rule.bwPriceSatangPerPage));
  const [color, setColor] = useState(toBahtInput(rule.colorPriceSatangPerPage));
  const [a3, setA3] = useState(toBahtInput(rule.a3SurchargeSatang));
  const [a5, setA5] = useState(toBahtInput(rule.a5SurchargeSatang));
  const [letter, setLetter] = useState(toBahtInput(rule.letterSurchargeSatang));
  const [discount, setDiscount] = useState(
    String(rule.doubleSidedDiscountPercent),
  );
  const [minimum, setMinimum] = useState(
    toBahtInput(rule.minimumChargeSatang),
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await setPrintPricingAction({
        bwPriceBaht: Number(bw),
        colorPriceBaht: Number(color),
        a3SurchargeBaht: Number(a3),
        a5SurchargeBaht: Number(a5),
        letterSurchargeBaht: Number(letter),
        doubleSidedDiscountPercent: Number(discount),
        minimumChargeBaht: Number(minimum),
      });
      if (res.error) throw new Error(res.error);
      toast.success(t("pricingSaved"));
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

  const numericProps = {
    type: "number",
    step: "0.01",
    min: 0,
    max: 1000,
    disabled: pending,
  } as const;

  return (
    <Card>
      <CardHeader title={t("pricingTitle")} />
      {isDefault && (
        <p className="mb-3 rounded-xl bg-warning-surface px-3 py-2 text-xs text-warning">
          {t("pricingDefaultNotice")}
        </p>
      )}
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label={t("bwPriceLabel")} htmlFor="print-bw">
            <Input
              id="print-bw"
              value={bw}
              onChange={(e) => setBw(e.target.value)}
              {...numericProps}
            />
          </FormField>
          <FormField label={t("colorPriceLabel")} htmlFor="print-color">
            <Input
              id="print-color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              {...numericProps}
            />
          </FormField>
          <FormField label={t("a3SurchargeLabel")} htmlFor="print-a3">
            <Input
              id="print-a3"
              value={a3}
              onChange={(e) => setA3(e.target.value)}
              {...numericProps}
            />
          </FormField>
          <FormField label={t("a5SurchargeLabel")} htmlFor="print-a5">
            <Input
              id="print-a5"
              value={a5}
              onChange={(e) => setA5(e.target.value)}
              {...numericProps}
            />
          </FormField>
          <FormField
            label={t("letterSurchargeLabel")}
            htmlFor="print-letter"
          >
            <Input
              id="print-letter"
              value={letter}
              onChange={(e) => setLetter(e.target.value)}
              {...numericProps}
            />
          </FormField>
          <FormField
            label={t("doubleDiscountLabel")}
            htmlFor="print-discount"
          >
            <Input
              id="print-discount"
              type="number"
              step="1"
              min={0}
              max={100}
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
              disabled={pending}
            />
          </FormField>
          <FormField
            label={t("minimumChargeLabel")}
            htmlFor="print-minimum"
          >
            <Input
              id="print-minimum"
              value={minimum}
              onChange={(e) => setMinimum(e.target.value)}
              type="number"
              step="0.01"
              min={0}
              max={100000}
              disabled={pending}
            />
          </FormField>
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-xl bg-error-surface px-3 py-2 text-sm text-error"
          >
            {error}
          </p>
        )}

        <div>
          <Button type="submit" loading={pending}>
            {t("pricingSave")}
          </Button>
        </div>
      </form>
    </Card>
  );
}
