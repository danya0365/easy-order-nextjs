"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";

import {
  STAFF_PERMISSIONS,
  type StaffPermission,
} from "@/src/domain/types/permissions";
import { updateStaffPermissionsAction } from "@/src/presentation/actions/shop-actions";
import { Button } from "@/src/presentation/components/ui/Button";
import { useToast } from "@/src/presentation/components/ui/Toast";
import { cn } from "@/src/presentation/components/ui/cn";

const LABEL_KEY = {
  pos_sell: "permPosSell",
  pos_refund: "permPosRefund",
  pos_shift: "permPosShift",
  rental_manage: "permRentalManage",
  credit_collect: "permCreditCollect",
} as const satisfies Record<StaffPermission, string>;

/** Owner toggles which POS modules a branch_staff account may use. */
export function StaffPermissionsForm({
  userId,
  permissions,
}: {
  userId: string;
  permissions: StaffPermission[];
}) {
  const t = useTranslations("shop");
  const toast = useToast();
  const [selected, setSelected] = useState<StaffPermission[]>(permissions);
  const [pending, start] = useTransition();

  function toggle(permission: StaffPermission) {
    setSelected((prev) =>
      prev.includes(permission)
        ? prev.filter((p) => p !== permission)
        : [...prev, permission],
    );
  }

  function save() {
    start(async () => {
      const res = await updateStaffPermissionsAction(userId, selected);
      if (res.ok) toast.success(t("staffPermissionsSaved"));
      else toast.error(res.error || t("staffPermissionsSaveError"));
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-medium text-muted">
        {t("staffPermissionsLabel")}
      </span>
      {STAFF_PERMISSIONS.map((permission) => {
        const on = selected.includes(permission);
        return (
          <button
            key={permission}
            type="button"
            onClick={() => toggle(permission)}
            aria-pressed={on}
            className={cn(
              "rounded-full px-2.5 py-1 text-xs font-medium transition",
              on
                ? "bg-brand-500 text-on-brand hover:bg-brand-600"
                : "bg-muted-surface text-muted hover:text-foreground",
            )}
          >
            {t(LABEL_KEY[permission])}
          </button>
        );
      })}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={pending}
        loading={pending}
        onClick={save}
      >
        {t("staffPermissionsSave")}
      </Button>
    </div>
  );
}
