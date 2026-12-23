"use client";

import { useActionState, useEffect } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { Gift } from "lucide-react";

import {
  updateLuckyDrawModuleAction,
  type LuckyDrawActionState,
} from "@/src/presentation/actions/lucky-draw-actions";
import { Button } from "@/src/presentation/components/ui/Button";
import { useToast } from "@/src/presentation/components/ui/Toast";

export function LuckyDrawModuleForm({
  luckyDrawEnabled,
}: {
  luckyDrawEnabled: boolean;
}) {
  const t = useTranslations("luckyDraw");
  const toast = useToast();
  const [state, action, pending] = useActionState<
    LuckyDrawActionState,
    FormData
  >(updateLuckyDrawModuleAction, {});

  useEffect(() => {
    if (state.error) toast.error(state.error);
    if (state.success) toast.success(t("updateSuccess"));
  }, [state, toast, t]);

  return (
    <div className="space-y-4">
      <form action={action} className="space-y-3">
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            name="luckyDrawEnabled"
            defaultChecked={luckyDrawEnabled}
            className="size-4 accent-brand-500"
          />
          <Gift className="size-4 text-muted" />
          {t("moduleEnabled")}
        </label>
        <Button type="submit" size="sm" loading={pending}>
          {t("moduleSave")}
        </Button>
      </form>
      {luckyDrawEnabled && (
        <Link
          href="/shop/lucky-draw"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline"
        >
          <Gift className="size-4" />
          {t("moduleOpen")}
        </Link>
      )}
    </div>
  );
}
