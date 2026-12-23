import Link from "next/link";
import {
  Gift,
  Bell,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Gamepad2,
  MailCheck,
  MessageSquare,
  MapPinned,
  Package,
  Receipt,
  ShieldAlert,
  Star,
  XCircle,
  type LucideIcon,
} from "lucide-react";

import { useTranslations } from "next-intl";

import type { Notification, NotificationType } from "@/src/domain/entities";
import { EmptyState } from "../ui/EmptyState";
import { formatDateTime } from "@/src/presentation/lib/format-date";
import { cn } from "../ui/cn";

const ICONS: Record<NotificationType, LucideIcon> = {
  payment_submitted: CreditCard,
  payment_approved: CheckCircle2,
  payment_rejected: XCircle,
  contact_request: MessageSquare,
  contact_resolved: MailCheck,
  new_order: Receipt,
  low_stock: Package,
  shop_received_review: Star,
  lead_follow_up_due: MapPinned,
  credit_tab_overdue: Receipt,
  rental_booking_created: Gamepad2,
  rental_booking_reminder: CalendarClock,
  rental_waitlist_joined: CalendarClock,
  rental_waitlist_notified: CalendarClock,
  lucky_draw_drawn: Gift,
  lucky_draw_skipped: Gift,
  security_alert: ShieldAlert,
};

/** A single notification, ready to drop inside an `<li>`. */
export function NotificationRow({ n }: { n: Notification }) {
  const Icon = ICONS[n.type] ?? Bell;
  const inner = (
    <div
      className={cn(
        "flex items-start gap-3 rounded-xl px-3 py-3 transition",
        n.isRead ? "" : "bg-brand-50/60",
        n.linkUrl && "hover:bg-muted-surface",
      )}
    >
      <span className="mt-0.5 text-brand-500">
        <Icon className="size-5 shrink-0" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 font-medium text-foreground">
          <span className="truncate">{n.title}</span>
          {!n.isRead && (
            <span className="size-2 shrink-0 rounded-full bg-brand-500" />
          )}
        </p>
        <p className="mt-0.5 text-sm text-muted">{n.body}</p>
        <p className="mt-1 text-xs text-muted">{formatDateTime(n.createdAt)}</p>
      </div>
    </div>
  );

  return n.linkUrl ? <Link href={n.linkUrl}>{inner}</Link> : inner;
}

export function NotificationList({ items }: { items: Notification[] }) {
  const t = useTranslations("common");
  if (items.length === 0) {
    return (
      <EmptyState
        icon={<Bell />}
        title={t("noNotificationsTitle")}
        description={t("noNotificationsDesc")}
      />
    );
  }
  return (
    <ul className="flex flex-col divide-y divide-border">
      {items.map((n) => (
        <li key={n.id}>
          <NotificationRow n={n} />
        </li>
      ))}
    </ul>
  );
}
