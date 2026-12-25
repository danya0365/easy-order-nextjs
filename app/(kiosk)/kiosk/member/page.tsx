import Link from "next/link";
import { getTranslations } from "next-intl/server";
import {
  CalendarDays,
  History,
  Phone,
  ReceiptText,
  UserRound,
} from "lucide-react";

import { getKioskShopId } from "@/src/infrastructure/auth/kiosk";
import { getMemberToken } from "@/src/infrastructure/auth/member";
import { container } from "@/src/infrastructure/di/container";
import { renderQrDataUrl } from "@/src/infrastructure/services/qr";
import { GetMemberCardUseCase } from "@/src/application/use-cases/member/GetMemberCardUseCase";
import { maskPhone } from "@/src/domain/services/customer-crm";
import { formatDate } from "@/src/presentation/lib/format-date";
import { KioskNotActive } from "@/src/presentation/components/kiosk/KioskNotActive";
import { KioskBackLink } from "@/src/presentation/components/kiosk/KioskBackLink";
import { Card } from "@/src/presentation/components/ui/Card";
import { EmptyState } from "@/src/presentation/components/ui/EmptyState";

export const dynamic = "force-dynamic";

export default async function KioskMemberPage() {
  const shopId = await getKioskShopId();
  if (!shopId) return <KioskNotActive />;

  const t = await getTranslations("kiosk");
  const shop = await container.shopRepository.findById(shopId);
  if (!shop) {
    return (
      <div className="mx-auto max-w-md px-4 py-10">
        <KioskBackLink />
        <EmptyState
          title={t("moduleUnavailableTitle")}
          description={t("moduleUnavailableDesc")}
        />
      </div>
    );
  }

  const token = await getMemberToken(shop.slug);
  const device = token
    ? await container.customerDeviceRepository.findByToken(token)
    : null;
  const bound =
    device &&
    device.customer.shopId === shop.id &&
    !device.customer.blockedAt
      ? device
      : null;

  if (!bound) {
    return (
      <div className="mx-auto w-full max-w-md px-4 pb-10 pt-3">
        <KioskBackLink />
        <div className="mt-4">
          <EmptyState
            icon={<UserRound />}
            title={t("memberUnboundTitle")}
            description={t("memberUnboundDesc")}
            action={
              <Link
                href="/kiosk/order"
                className="inline-flex items-center justify-center rounded-full bg-brand-500 px-4 py-2.5 text-sm font-medium text-on-brand transition hover:bg-brand-600"
              >
                {t("memberGoOrder")}
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  const customer = bound.customer;
  const [card, qrDataUrl] = await Promise.all([
    new GetMemberCardUseCase(
      container.customerCrmRepository,
      container.loyaltyPointsBalanceRepository,
    ).execute(shop, customer),
    renderQrDataUrl(customer.publicCode),
  ]);
  const name = card.displayName || t("memberNoName");

  return (
    <div className="mx-auto w-full max-w-md px-4 pb-10 pt-3">
      <KioskBackLink />
      <div className="mb-3 mt-2">
        <h1 className="text-xl font-bold text-foreground">
          {t("memberTitle")}
        </h1>
        <p className="mt-0.5 text-sm text-muted">{t("memberSubtitle")}</p>
      </div>

      <div data-testid="kiosk-member-card">
      <Card className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600 ring-1 ring-brand-100">
            <UserRound className="size-6" />
          </span>
          <div className="min-w-0">
            <p className="text-xs text-muted">{t("memberCardLabel")}</p>
            <p
              className="truncate text-base font-bold text-foreground"
              data-testid="kiosk-member-name"
            >
              {name}
            </p>
            <p className="flex items-center gap-1 text-sm text-muted">
              <Phone className="size-3.5" />
              {maskPhone(card.phone)}
            </p>
          </div>
        </div>

        <div
          className="flex items-center gap-3 rounded-xl border border-border bg-muted-surface p-3"
          data-testid="kiosk-member-qr-panel"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- data URL QR */}
          <img
            src={qrDataUrl}
            alt={t("memberQrAlt")}
            className="size-24 shrink-0 rounded-lg border border-border bg-card p-1"
            data-testid="kiosk-member-qr"
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">
              {t("memberQrTitle")}
            </p>
            <p className="mt-0.5 text-xs text-muted">{t("memberQrHint")}</p>
          </div>
        </div>

        <dl
          className={`grid gap-2 text-center ${
            card.points === null ? "grid-cols-2" : "grid-cols-3"
          }`}
        >
          <div className="rounded-xl bg-muted-surface px-2 py-2">
            <dt className="flex items-center justify-center gap-1 text-[11px] text-muted">
              <CalendarDays className="size-3.5" />
              {t("memberSince")}
            </dt>
            <dd className="text-sm font-semibold text-foreground">
              {formatDate(card.memberSince)}
            </dd>
          </div>
          <div className="rounded-xl bg-muted-surface px-2 py-2">
            <dt className="flex items-center justify-center gap-1 text-[11px] text-muted">
              <ReceiptText className="size-3.5" />
              {t("memberOrderCount")}
            </dt>
            <dd className="text-sm font-semibold text-foreground">
              {card.orderCount}
            </dd>
          </div>
          {card.points !== null ? (
            <div className="rounded-xl bg-muted-surface px-2 py-2">
              <dt className="flex items-center justify-center gap-1 text-[11px] text-muted">
                {t("memberPoints")}
              </dt>
              <dd className="text-sm font-semibold text-foreground">
                {card.points.toLocaleString("th-TH")}
              </dd>
            </div>
          ) : null}
        </dl>

        <Link
          href="/kiosk/member/history"
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-brand-300 px-6 py-3 text-base font-medium text-brand-700 transition hover:bg-brand-50"
        >
          <History className="size-4" />
          {t("memberViewHistory")}
        </Link>
      </Card>
      </div>
    </div>
  );
}
