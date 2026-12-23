"use client";

import { useCallback, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CreditCard, ShieldAlert, Trash2 } from "lucide-react";

import type { CustomerCreditAccount } from "@/src/domain/entities";
import { hasCreditIdCard } from "@/src/domain/services/credit-tab";
import {
  removeCreditIdCardAction,
  uploadCreditIdCardAction,
} from "@/src/presentation/actions/credit-tab-actions";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { useConfirm } from "@/src/presentation/components/ui/ConfirmDialog";
import { useToast } from "@/src/presentation/components/ui/Toast";
import { formatDateTime } from "@/src/presentation/lib/format-date";
import { CreditIdCardFields } from "./CreditIdCardFields";

/**
 * Owner-only debtor ID-card panel: preview through the private auth-gated
 * route, replace with fresh consent, or remove (PDPA withdrawal/erasure).
 */
export function CreditIdCardPanel({
  customerId,
  account,
}: {
  customerId: string;
  account: CustomerCreditAccount;
}) {
  const t = useTranslations("tabs");
  const toast = useToast();
  const confirm = useConfirm();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [ready, setReady] = useState(false);
  const [showUpload, setShowUpload] = useState(false);

  const hasPhoto = !!account.idCardPhotoKey;
  const complete = hasCreditIdCard(account);
  const readyChange = useCallback((v: boolean) => setReady(v), []);

  function upload(formData: FormData) {
    start(async () => {
      const res = await uploadCreditIdCardAction(formData);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(t("idCardUploadedToast"));
      setReady(false);
      setShowUpload(false);
      router.refresh();
    });
  }

  async function remove() {
    if (
      !(await confirm({
        title: t("idCardRemoveConfirmTitle"),
        message: t("idCardRemoveConfirmDesc"),
        confirmLabel: t("idCardRemove"),
        tone: "danger",
      }))
    )
      return;
    start(async () => {
      const res = await removeCreditIdCardAction(customerId);
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("idCardRemovedToast"));
        setShowUpload(false);
        router.refresh();
      }
    });
  }

  const uploadForm = (
    <form action={upload} className="flex flex-col gap-3">
      <input type="hidden" name="customerId" value={customerId} />
      <CreditIdCardFields
        disabled={pending}
        onReadyChange={readyChange}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          size="sm"
          loading={pending}
          disabled={pending || !ready}
        >
          {hasPhoto ? t("idCardReplaceSubmit") : t("idCardUploadSubmit")}
        </Button>
        {hasPhoto && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowUpload(false)}
            disabled={pending}
          >
            {t("idCardCancel")}
          </Button>
        )}
      </div>
    </form>
  );

  return (
    <Card>
      <CardHeader
        title={t("idCardTitle")}
        subtitle={t("idCardDesc")}
        action={
          <Badge tone={complete ? "success" : "danger"}>
            {complete ? t("idCardCompleteBadge") : t("idCardMissingBadge")}
          </Badge>
        }
      />

      {!complete && (
        <p className="mb-3 flex items-start gap-2 rounded-lg bg-warning-surface px-3 py-2 text-sm text-foreground">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" />
          {t("idCardMissingWarning")}
        </p>
      )}

      {hasPhoto ? (
        <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-start">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/api/credit-id-cards/${customerId}?v=${encodeURIComponent(account.idCardPhotoUploadedAt ?? "")}`}
            alt={t("idCardPhotoPreviewAlt")}
            className="w-full max-w-xs rounded-lg border border-border bg-muted-surface object-contain"
          />
          <div className="flex min-w-0 flex-col gap-1 text-sm">
            <p className="flex items-center gap-1 font-medium text-foreground">
              <CreditCard className="size-4 text-muted" />
              {t("idCardStoredLabel")}
            </p>
            {account.idCardPhotoUploadedAt && (
              <p className="text-xs text-muted">
                {t("idCardUploadedAt", {
                  date: formatDateTime(account.idCardPhotoUploadedAt),
                })}
              </p>
            )}
            {account.idCardConsentAt && (
              <p className="text-xs text-muted">
                {t("idCardConsentRecordedAt", {
                  date: formatDateTime(account.idCardConsentAt),
                })}
              </p>
            )}
            {account.idCardConsentVersion && (
              <p className="text-xs text-muted">
                {t("idCardConsentVersion", {
                  version: account.idCardConsentVersion,
                })}
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowUpload((v) => !v)}
                disabled={pending}
              >
                {showUpload ? t("idCardCancel") : t("idCardReplace")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={remove}
                disabled={pending}
              >
                <Trash2 className="size-4" />
                {t("idCardRemove")}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {(!hasPhoto || showUpload) && uploadForm}
    </Card>
  );
}
