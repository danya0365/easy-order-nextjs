import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { shopBySlug } from "@/src/infrastructure/request/shop-lookups";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { FocusShell } from "@/src/presentation/components/layout/FocusShell";

export const dynamic = "force-dynamic";

/** Focus shell for the customer booking flow — back returns to the shop storefront. */
export default async function PublicRentalFocusLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const shop = await shopBySlug(slug);
  if (!shop || !isRentalEffective(shop)) notFound();
  const t = await getTranslations("rental");

  return (
    <FocusShell
      width="form"
      backHref={`/s/${slug}`}
      backLabel={t("focusBackToStorefront")}
      title={t("publicTitle")}
      subtitle={shop.name}
    >
      {children}
    </FocusShell>
  );
}
