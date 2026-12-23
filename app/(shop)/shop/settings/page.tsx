import Link from "next/link";
import { ArrowRight, BookOpenCheck, UserCog } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { getBillingState } from "@/src/infrastructure/auth/billing-guard";
import { PAUSE_MAX_PER_30D } from "@/src/domain/services/subscription-status";
import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { SettingsForm } from "@/src/presentation/components/shop/SettingsForm";
import { ShopProfileForm } from "@/src/presentation/components/shop/ShopProfileForm";
import { ShopImagesManager } from "@/src/presentation/components/shop/ShopImagesManager";
import { PauseShopControl } from "@/src/presentation/components/shop/PauseShopControl";
import { ContactAdminButton } from "@/src/presentation/components/shop/ContactAdminButton";
import { OrderAccessQrCard } from "@/src/presentation/components/shop/OrderAccessQrCard";
import { LoyaltyModuleForm } from "@/src/presentation/components/loyalty/LoyaltyModuleForm";
import { PromotionsModuleForm } from "@/src/presentation/components/promotions/PromotionsModuleForm";
import { PrintModuleForm } from "@/src/presentation/components/print-jobs/PrintModuleForm";
import { RetailModuleForm } from "@/src/presentation/components/retail/RetailModuleForm";
import { RentalModuleForm } from "@/src/presentation/components/rental/RentalModuleForm";
import { LuckyDrawModuleForm } from "@/src/presentation/components/lucky-draw/LuckyDrawModuleForm";
import { SettingsTabs } from "@/src/presentation/components/settings/SettingsTabs";
import { buildOrderAccessQr } from "@/src/infrastructure/request/order-qr";

export const dynamic = "force-dynamic";

export default async function ShopSettingsPage() {
  const { shopId } = await requireShopAccess();
  const t = await getTranslations("shopPages");
  const tLoyalty = await getTranslations("loyalty");
  const tPromo = await getTranslations("promotions");
  const tPrint = await getTranslations("print");
  const tRetail = await getTranslations("retail");
  const tRental = await getTranslations("rental");
  const tLucky = await getTranslations("luckyDraw");
  const shop = await container.shopRepository.findById(shopId);
  if (!shop) return null;
  const [
    subscription,
    billing,
    pauseCapPeek,
    pauseCdPeek,
    categories,
    images,
    profile,
  ] = await Promise.all([
    container.subscriptionRepository.findByShop(shop.id),
    getBillingState(shop.id),
    container.rateLimitRepository.peek(`shop_pause_cap:${shop.id}`),
    container.rateLimitRepository.peek(`shop_pause_cd:${shop.id}`),
    container.shopCategoryRepository.listActive(),
    container.shopImageRepository.listByShop(shop.id),
    container.shopProfileRepository.get(shop.id),
  ]);

  // Pause quota/cooldown snapshot for the UI (read-only — does not consume).
  const pausesUsed = pauseCapPeek?.count ?? 0;
  const cooldownRemainingSec = pauseCdPeek
    ? Math.max(
        0,
        Math.ceil(
          (new Date(pauseCdPeek.resetAt).getTime() - new Date().getTime()) /
            1000,
        ),
      )
    : 0;

  // Shop QR gate: claim QR for the online-order page (fresh token per render).
  const orderAccessQr = await buildOrderAccessQr(shop);

  const tabs = [
    {
      id: "shop",
      label: t("tabShop"),
      icon: "shop" as const,
      content: (
        <>
          <Card>
            <CardHeader
              title={t("shopGeneralTitle")}
              subtitle={t("shopGeneralSubtitle")}
            />
            <SettingsForm
              name={shop.name}
              categoryId={shop.categoryId}
              categories={categories.map((c) => ({ id: c.id, name: c.name }))}
              promptpayTarget={shop.promptpayTarget ?? ""}
              onlineOrderingEnabled={shop.onlineOrderingEnabled}
              pickupEnabled={shop.pickupEnabled}
              deliveryEnabled={shop.deliveryEnabled}
              deliveryFeeSatang={shop.deliveryFeeSatang}
              deliveryNotes={shop.deliveryNotes}
              minOrderSatang={shop.minOrderSatang}
              memberOtpEnabled={shop.memberOtpEnabled}
            />
            <p className="mt-3 text-xs text-muted">{t("kioskPromptpayHint")}</p>
          </Card>

          {orderAccessQr && (
            <Card>
              <CardHeader
                title={t("orderAccessQrTitle")}
                subtitle={t("orderAccessQrSubtitle")}
              />
              <OrderAccessQrCard
                qrDataUrl={orderAccessQr.qrDataUrl}
                shopName={shop.name}
                shopId={shop.id}
                expiresAtMs={orderAccessQr.expiresAtMs}
              />
              <Link href="/shop/qr" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline print:hidden">
                {t("qrHubLink")} <ArrowRight className="size-4" />
              </Link>
            </Card>
          )}

          <Card>
            <CardHeader
              title={t("memberSettingsTitle")}
              subtitle={t("memberSettingsLinkDesc")}
            />
            <Link
              href="/shop/settings/members"
              className="inline-flex items-center gap-2 rounded-xl bg-brand-500 px-4 py-2.5 text-sm font-semibold text-on-brand transition hover:bg-brand-600"
            >
              <UserCog className="size-4" />
              {t("memberSettingsOpen")}
              <ArrowRight className="size-4" />
            </Link>
          </Card>

          {shop.loyaltyAllowedByAdmin && (
            <Card>
              <CardHeader
                title={tLoyalty("settingsTitle")}
                subtitle={tLoyalty("settingsSubtitle")}
              />
              <LoyaltyModuleForm
                loyaltyEnabled={shop.loyaltyEnabled}
                stampCardEnabled={shop.stampCardEnabled}
                spendPointsEnabled={shop.spendPointsEnabled}
              />
            </Card>
          )}

          {shop.promotionsAllowedByAdmin && (
            <Card>
              <CardHeader
                title={tPromo("settingsTitle")}
                subtitle={tPromo("settingsSubtitle")}
              />
              <PromotionsModuleForm promotionsEnabled={shop.promotionsEnabled} />
            </Card>
          )}

          {shop.printAllowedByAdmin && (
            <Card>
              <CardHeader
                title={tPrint("moduleTitle")}
                subtitle={tPrint("moduleSubtitle")}
              />
              <PrintModuleForm printEnabled={shop.printEnabled} />
            </Card>
          )}

          {shop.retailAllowedByAdmin && (
            <Card>
              <CardHeader
                title={tRetail("moduleTitle")}
                subtitle={tRetail("moduleSubtitle")}
              />
              <RetailModuleForm retailEnabled={shop.retailEnabled} />
            </Card>
          )}

          {shop.rentalAllowedByAdmin && (
            <div id="rental" className="scroll-mt-24">
              <Card>
                <CardHeader
                  title={tRental("moduleTitle")}
                  subtitle={tRental("moduleSubtitle")}
                />
                <RentalModuleForm
                  rentalEnabled={shop.rentalEnabled}
                  requireApproval={shop.rentalBookingRequireApproval}
                  depositSatang={shop.rentalBookingDepositSatang}
                />
              </Card>
            </div>
          )}

          {shop.luckyDrawAllowedByAdmin && (
            <div id="lucky-draw" className="scroll-mt-24">
              <Card>
                <CardHeader
                  title={tLucky("moduleTitle")}
                  subtitle={tLucky("moduleSubtitle")}
                />
                <LuckyDrawModuleForm
                  luckyDrawEnabled={shop.luckyDrawEnabled}
                />
              </Card>
            </div>
          )}

          <Card>
            <CardHeader
              title={t("pauseShopTitle")}
              subtitle={t("pauseShopSubtitle")}
            />
            <PauseShopControl
              paused={!!subscription?.pausedAt}
              daysUntilDue={billing.status.daysUntilDue}
              frozenDaysSoFar={billing.status.frozenDaysSoFar}
              pausesUsed={pausesUsed}
              pauseCap={PAUSE_MAX_PER_30D}
              cooldownRemainingSec={cooldownRemainingSec}
            />
          </Card>
        </>
      ),
    },
    {
      id: "details",
      label: t("tabDetails"),
      icon: "info" as const,
      content: (
        <Card>
          <CardHeader
            title={t("shopDetailsTitle")}
            subtitle={t("shopDetailsSubtitle", { slug: shop.slug })}
          />
          <ShopProfileForm profile={profile} />
        </Card>
      ),
    },
    {
      id: "images",
      label: t("tabImages"),
      icon: "image" as const,
      content: (
        <Card>
          <CardHeader
            title={t("shopImagesTitle")}
            subtitle={t("shopImagesSubtitle")}
          />
          <ShopImagesManager images={images} />
        </Card>
      ),
    },
  ];

  const tGuides = await getTranslations("guides");
  return (
    <SettingsTabs
      tabs={tabs}
      footer={
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title={tGuides("title")} subtitle={tGuides("subtitle")} />
            <Link
              href="/shop/guides"
              data-testid="settings-guides-link"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline"
            >
              <BookOpenCheck className="size-4" />
              {tGuides("open")}
            </Link>
          </Card>
          <Card>
            <CardHeader
              title={t("securityTitle")}
              subtitle={t("securitySubtitle")}
            />
            <Link
              href="/shop/security"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline"
            >
              <ArrowRight className="size-4" />
              {t("openSecurity")}
            </Link>
          </Card>

          <Card>
            <CardHeader
              title={t("contactAdminTitle")}
              subtitle={t("contactAdminSubtitle")}
            />
            <ContactAdminButton />
          </Card>
        </div>
      }
    />
  );
}
