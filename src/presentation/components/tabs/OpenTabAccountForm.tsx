"use client";

import { useCallback, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { openCreditAccountAction } from "@/src/presentation/actions/credit-tab-actions";
import { Button } from "@/src/presentation/components/ui/Button";
import { FormField } from "@/src/presentation/components/ui/FormField";
import { Input } from "@/src/presentation/components/ui/Input";
import { useToast } from "@/src/presentation/components/ui/Toast";
import { CreditIdCardFields } from "./CreditIdCardFields";

/** Owner opens a credit line for one customer (defaults: 1,000฿ · 7 days). */
export function OpenTabAccountForm({
  customerId,
  defaultLimitBaht = "1000",
  defaultDueDays = 7,
}: {
  customerId: string;
  defaultLimitBaht?: string;
  defaultDueDays?: number;
}) {
  const t = useTranslations("tabs");
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [idCardReady, setIdCardReady] = useState(false);
  const onIdCardReady = useCallback((ready: boolean) => setIdCardReady(ready), []);

  function submit(formData: FormData) {
    start(async () => {
      const res = await openCreditAccountAction(formData);
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("openedToast"));
        router.refresh();
      }
    });
  }

  return (
    <form action={submit} className="flex flex-col gap-3">
      <input type="hidden" name="customerId" value={customerId} />
      <div className="grid grid-cols-2 gap-3">
        <FormField label={t("creditLimit")} htmlFor="tab-limit" hint={t("limitHint")}>
          <Input
            id="tab-limit"
            name="limitBaht"
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            defaultValue={defaultLimitBaht}
            required
          />
        </FormField>
        <FormField label={t("dueDays")} htmlFor="tab-due-days" hint={t("dueDaysHint")}>
          <Input
            id="tab-due-days"
            name="dueDays"
            type="number"
            min="0"
            max="90"
            step="1"
            defaultValue={defaultDueDays}
            required
          />
        </FormField>
      </div>
      <FormField label={t("accountNote")} htmlFor="tab-open-note">
        <Input id="tab-open-note" name="note" maxLength={200} />
      </FormField>
      <label className="flex items-start gap-2 text-sm text-foreground">
        <input
          type="checkbox"
          name="autoIncreaseEnabled"
          value="1"
          className="mt-0.5 size-4 accent-brand-500"
        />
        <input type="hidden" name="autoIncreaseEnabled" value="0" />
        <span>
          <span className="font-medium">{t("autoIncreaseLabel")}</span>
          <span className="block text-xs text-muted">
            {t("autoIncreaseHint")}
          </span>
        </span>
      </label>
      <CreditIdCardFields
        disabled={pending}
        onReadyChange={onIdCardReady}
      />
      <Button type="submit" loading={pending} disabled={pending || !idCardReady}>
        {pending ? t("opening") : t("openSubmit")}
      </Button>
    </form>
  );
}
