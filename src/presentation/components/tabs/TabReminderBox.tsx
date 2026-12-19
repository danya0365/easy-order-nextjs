"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy, MessageCircle, MessageSquare, Phone } from "lucide-react";

import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { useToast } from "@/src/presentation/components/ui/Toast";
import { cn } from "@/src/presentation/components/ui/cn";
import { satangToBaht } from "@/src/presentation/lib/money";
import { formatDate } from "@/src/presentation/lib/format-date";

type Template = "beforeDue" | "overdue" | "thanks";

const ORDER: readonly Template[] = ["beforeDue", "overdue", "thanks"];

const LABEL_KEY = {
  beforeDue: "tplBeforeDue",
  overdue: "tplOverdue",
  thanks: "tplThanks",
} as const satisfies Record<Template, string>;

/**
 * Pre-written payment reminders for a tab customer: pick a template, preview
 * the message, copy it, send via SMS, or share it through LINE. The shop sends
 * from their own phone (no gateway/provider involved).
 */
export function TabReminderBox({
  shopName,
  phone,
  outstandingSatang,
  oldestOverdueDueAt,
  nextDueAt,
}: {
  shopName: string;
  phone: string;
  outstandingSatang: number;
  oldestOverdueDueAt: string | null;
  nextDueAt: string | null;
}) {
  const t = useTranslations("tabs");
  const toast = useToast();
  const [picked, setPicked] = useState<Template | null>(null);
  const [copied, setCopied] = useState(false);

  const amount = satangToBaht(outstandingSatang);
  const defaultTemplate: Template =
    outstandingSatang > 0
      ? oldestOverdueDueAt
        ? "overdue"
        : "beforeDue"
      : "thanks";
  const active = picked ?? defaultTemplate;

  function bodyFor(kind: Template): string {
    if (kind === "thanks") {
      return outstandingSatang > 0
        ? t("thanksBody", { shop: shopName, amount })
        : t("thanksBodySettled", { shop: shopName });
    }
    if (kind === "overdue") {
      return oldestOverdueDueAt
        ? t("overdueBody", {
            shop: shopName,
            amount,
            date: formatDate(oldestOverdueDueAt),
          })
        : t("beforeDueBodyNoDue", { shop: shopName, amount });
    }
    return nextDueAt
      ? t("beforeDueBody", {
          shop: shopName,
          amount,
          date: formatDate(nextDueAt),
        })
      : t("beforeDueBodyNoDue", { shop: shopName, amount });
  }

  const body = bodyFor(active);

  async function copy() {
    try {
      await navigator.clipboard.writeText(body);
      setCopied(true);
      toast.success(t("copied"));
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error(t("copyFailed"));
    }
  }

  return (
    <Card>
      <CardHeader title={t("reminderTitle")} subtitle={t("reminderDesc")} />
      <div className="flex flex-wrap gap-1.5">
        {ORDER.map((kind) => (
          <button
            key={kind}
            type="button"
            onClick={() => setPicked(kind)}
            aria-pressed={active === kind}
            className={cn(
              "rounded-full px-3 py-1 text-xs font-medium transition",
              active === kind
                ? "bg-brand-500 text-on-brand"
                : "bg-muted-surface text-muted hover:text-foreground",
            )}
          >
            {t(LABEL_KEY[kind])}
          </button>
        ))}
      </div>
      <p className="mt-3 whitespace-pre-wrap rounded-xl bg-muted-surface px-3 py-2 text-sm text-foreground">
        {body}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-sm text-foreground hover:bg-muted-surface"
        >
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
          {t("copyMessage")}
        </button>
        <a
          href={`sms:${phone}?&body=${encodeURIComponent(body)}`}
          className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-sm text-foreground hover:bg-muted-surface"
        >
          <MessageSquare className="size-4" />
          {t("smsCustomer")}
        </a>
        <a
          href={`https://line.me/R/msg/text/?${encodeURIComponent(body)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-sm text-foreground hover:bg-muted-surface"
        >
          <MessageCircle className="size-4" />
          {t("shareLine")}
        </a>
        <a
          href={`tel:${phone}`}
          className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-sm text-foreground hover:bg-muted-surface"
        >
          <Phone className="size-4" />
          {t("callCustomer")}
        </a>
      </div>
    </Card>
  );
}
