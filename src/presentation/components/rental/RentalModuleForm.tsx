"use client";

import { useActionState, useEffect } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { CalendarClock, Gamepad2, Wallet } from "lucide-react";

import {
  updateRentalModuleAction,
  type RentalActionState,
} from "@/src/presentation/actions/rental-actions";
import { Button } from "@/src/presentation/components/ui/Button";
import { FormField } from "@/src/presentation/components/ui/FormField";
import { Input } from "@/src/presentation/components/ui/Input";
import { useToast } from "@/src/presentation/components/ui/Toast";

export function RentalModuleForm({
  rentalEnabled,
  requireApproval,
  depositSatang,
}: {
  rentalEnabled: boolean;
  requireApproval: boolean;
  depositSatang: number;
}) {
  const t = useTranslations("rental");
  const toast = useToast();
  const [state, action, pending] = useActionState<RentalActionState, FormData>(
    updateRentalModuleAction,
    {},
  );

  useEffect(() => {
    if (state.error) toast.error(state.error);
    if (state.success) toast.success(t("moduleSave"));
  }, [state, toast, t]);

  return (
    <div className="space-y-4">
      <form action={action} className="space-y-3">
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            name="rentalEnabled"
            defaultChecked={rentalEnabled}
            className="size-4 accent-brand-500"
          />
          <Gamepad2 className="size-4 text-muted" />
          {t("moduleEnabled")}
        </label>

        <div className="space-y-2 rounded-xl border border-border p-3">
          <p className="text-sm font-medium text-foreground">
            {t("moduleBookingPolicyTitle")}
          </p>
          <label className="flex items-start gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              name="rentalBookingRequireApproval"
              defaultChecked={requireApproval}
              className="mt-0.5 size-4 accent-brand-500"
            />
            <span>
              <span className="flex items-center gap-1.5">
                <CalendarClock className="size-4 text-muted" />
                {t("moduleRequireApproval")}
              </span>
              <span className="mt-0.5 block text-xs text-muted">
                {t("moduleRequireApprovalHint")}
              </span>
            </span>
          </label>
          <FormField
            label={t("moduleDepositBaht")}
            htmlFor="rentalBookingDepositBaht"
          >
            <div className="flex items-center gap-2">
              <Wallet className="size-4 text-muted" />
              <Input
                id="rentalBookingDepositBaht"
                name="rentalBookingDepositBaht"
                type="number"
                min={0}
                max={100000}
                step="0.01"
                defaultValue={depositSatang > 0 ? (depositSatang / 100).toFixed(2) : ""}
                placeholder="0"
              />
            </div>
          </FormField>
          <p className="text-xs text-muted">{t("moduleDepositHint")}</p>
        </div>

        <Button type="submit" size="sm" loading={pending}>
          {t("moduleSave")}
        </Button>
      </form>
      {rentalEnabled && (
        <div className="flex flex-wrap gap-4">
          <Link
            href="/shop/rental"
            className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline"
          >
            {t("moduleOpenBoard")}
          </Link>
          <Link
            href="/shop/rental/resources"
            className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline"
          >
            {t("moduleOpenResources")}
          </Link>
        </div>
      )}
    </div>
  );
}
