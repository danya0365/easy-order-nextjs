import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Trophy } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { container } from "@/src/infrastructure/di/container";
import { getMemberToken } from "@/src/infrastructure/auth/member";
import { isLuckyDrawEffective } from "@/src/domain/services/lucky-draw-gates";
import { GetCustomerLuckyDrawOverviewUseCase } from "@/src/application/use-cases/lucky-draw/GetCustomerLuckyDrawOverviewUseCase";
import { GetPublicWinnersUseCase } from "@/src/application/use-cases/lucky-draw/GetPublicWinnersUseCase";
import { CustomerLuckyDrawRewards } from "@/src/presentation/components/lucky-draw/CustomerLuckyDrawRewards";
import { CustomerWinnersList } from "@/src/presentation/components/lucky-draw/CustomerWinnersList";
import { shopBySlug } from "@/src/infrastructure/request/shop-lookups";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const shop = await shopBySlug(slug);
  const t = await getTranslations("luckyDraw");
  return {
    title: shop
      ? `${t("customerPageTitle")} · ${shop.name}`
      : t("customerPageTitle"),
    manifest: shop ? `/s/${slug}/site.webmanifest` : undefined,
  };
}

export default async function ShopCustomerWinnersPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const shop = await shopBySlug(slug);
  if (!shop || !isLuckyDrawEffective(shop)) notFound();

  const t = await getTranslations("luckyDraw");
  const token = await getMemberToken(slug);
  const [overview, publicResult] = await Promise.all([
    new GetCustomerLuckyDrawOverviewUseCase(
      container.shopRepository,
      container.luckyDrawRepository,
      container.customerDeviceRepository,
    ).execute(slug, token),
    new GetPublicWinnersUseCase(
      container.shopRepository,
      container.luckyDrawRepository,
    ).execute(slug),
  ]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-5 px-4 py-8">
      <Link
        href={`/s/${slug}`}
        className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline"
      >
        <ArrowLeft className="size-4" />
        {t("customerBackHome")}
      </Link>
      <div>
        <h1 className="flex items-center gap-2 text-lg font-bold text-foreground">
          <Trophy className="size-5 text-brand-600" />
          {t("customerPageTitle")}
        </h1>
        <p className="mt-0.5 text-sm text-muted">
          {t("customerPageSubtitle")}
        </p>
      </div>

      <CustomerLuckyDrawRewards rewards={overview?.myRewards ?? []} />

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-foreground">
          {t("customerWinnersTitle")}
        </h2>
        <p className="text-xs text-muted">{t("customerWinnersSubtitle")}</p>
        <CustomerWinnersList winners={publicResult?.winners ?? []} />
      </section>
    </main>
  );
}
