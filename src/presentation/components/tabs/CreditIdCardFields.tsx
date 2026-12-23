"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";

import { ImageCropField } from "@/src/presentation/components/ui/ImageCropField";

/**
 * Debtor ID-card upload + explicit PDPA consent. Shared by "open credit
 * account" and "replace ID card" forms. Reports ready=true only once a cropped
 * photo is staged AND the consent checkbox is ticked; the server re-validates
 * both (never trusts the client).
 */
export function CreditIdCardFields({
  disabled,
  onReadyChange,
}: {
  disabled?: boolean;
  onReadyChange?: (ready: boolean) => void;
}) {
  const t = useTranslations("tabs");
  const [photoReady, setPhotoReady] = useState(false);
  const [consent, setConsent] = useState(false);

  useEffect(() => {
    onReadyChange?.(photoReady && consent);
  }, [photoReady, consent, onReadyChange]);

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted-surface p-3">
      <div className="flex items-start gap-2">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand-600" />
        <div className="flex flex-col gap-1">
          <p className="text-sm font-semibold text-foreground">
            {t("idCardTitle")}
          </p>
          <p className="text-xs text-muted">{t("idCardDesc")}</p>
          <Link
            href="/privacy"
            target="_blank"
            className="text-xs font-medium text-brand-600 underline"
          >
            {t("idCardPrivacyNote")}
          </Link>
        </div>
      </div>

      <ImageCropField
        name="idCardPhoto"
        aspect={1.586}
        label={t("idCardUploadLabel")}
        disabled={disabled}
        onReadyChange={setPhotoReady}
      />

      <details className="rounded-lg bg-card px-3 py-2 text-xs text-muted ring-1 ring-border">
        <summary className="cursor-pointer font-medium text-foreground">
          {t("idCardConsentTitle")}
        </summary>
        <div className="mt-2 flex flex-col gap-1.5">
          <p>{t("idCardConsentIntro")}</p>
          <ul className="flex list-disc flex-col gap-1 pl-4">
            <li>{t("idCardConsentBullet1")}</li>
            <li>{t("idCardConsentBullet2")}</li>
            <li>{t("idCardConsentBullet3")}</li>
            <li>{t("idCardConsentBullet4")}</li>
            <li>{t("idCardConsentBullet5")}</li>
          </ul>
        </div>
      </details>

      <label className="flex items-start gap-2 text-sm text-foreground">
        <input
          type="checkbox"
          name="idCardConsent"
          value="1"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          disabled={disabled}
          className="mt-0.5 size-4 accent-brand-500"
        />
        <span>{t("idCardConsentLabel")}</span>
      </label>
      {!photoReady && (
        <p className="text-xs text-warning">{t("idCardRequired")}</p>
      )}
    </div>
  );
}
