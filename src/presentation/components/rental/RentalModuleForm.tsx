"use client";

import { useActionState, useEffect } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { Gamepad2 } from "lucide-react";

import {
  updateRentalModuleAction,
  type RentalActionState,
} from "@/src/presentation/actions/rental-actions";
import { Button } from "@/src/presentation/components/ui/Button";
import { useToast } from "@/src/presentation/components/ui/Toast";

export function RentalModuleForm({ rentalEnabled }: { rentalEnabled: boolean }) {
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
