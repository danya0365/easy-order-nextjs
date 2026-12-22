"use client";

import { useActionState, useEffect } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { Package } from "lucide-react";

import {
  updateRetailModuleAction,
  type RetailActionState,
} from "@/src/presentation/actions/retail-actions";
import { Button } from "@/src/presentation/components/ui/Button";
import { useToast } from "@/src/presentation/components/ui/Toast";

export function RetailModuleForm({ retailEnabled }: { retailEnabled: boolean }) {
  const t = useTranslations("retail");
  const toast = useToast();
  const [state, action, pending] = useActionState<RetailActionState, FormData>(
    updateRetailModuleAction,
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
            name="retailEnabled"
            defaultChecked={retailEnabled}
            className="size-4 accent-brand-500"
          />
          <Package className="size-4 text-muted" />
          {t("moduleEnabled")}
        </label>
        <Button type="submit" size="sm" loading={pending}>
          {t("moduleSave")}
        </Button>
      </form>
      {retailEnabled && (
        <Link
          href="/shop/products"
          className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline"
        >
          {t("moduleOpen")}
        </Link>
      )}
    </div>
  );
}
