"use client";

import { useActionState, useEffect } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { Printer } from "lucide-react";

import {
  updatePrintModuleAction,
  type PrintActionState,
} from "@/src/presentation/actions/print-actions";
import { Button } from "@/src/presentation/components/ui/Button";
import { useToast } from "@/src/presentation/components/ui/Toast";

export function PrintModuleForm({ printEnabled }: { printEnabled: boolean }) {
  const t = useTranslations("print");
  const toast = useToast();
  const [state, action, pending] = useActionState<PrintActionState, FormData>(
    updatePrintModuleAction,
    {},
  );

  useEffect(() => {
    if (state.error) toast.error(state.error);
    if (state.success) toast.success(t("actionSaved"));
  }, [state, toast, t]);

  return (
    <div className="space-y-4">
      <form action={action} className="space-y-3">
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            name="printEnabled"
            defaultChecked={printEnabled}
            className="size-4 accent-brand-500"
          />
          <Printer className="size-4 text-muted" />
          {t("moduleEnabled")}
        </label>
        <Button type="submit" size="sm" loading={pending}>
          {t("moduleSave")}
        </Button>
      </form>
      <Link
        href="/shop/print"
        className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline"
      >
        {t("moduleOpenQueue")}
      </Link>
    </div>
  );
}
