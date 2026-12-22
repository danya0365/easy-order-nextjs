import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { History } from "lucide-react";

import { shopBySlug } from "@/src/infrastructure/request/shop-lookups";
import { container } from "@/src/infrastructure/di/container";
import { getMemberToken } from "@/src/infrastructure/auth/member";
import { isPrintEffective } from "@/src/domain/services/print-gates";
import { GetMyPrintJobsUseCase } from "@/src/application/use-cases/print/GetMyPrintJobsUseCase";
import { PrintServiceError } from "@/src/application/use-cases/print/print-member";
import { PrintUploadForm } from "@/src/presentation/components/print-jobs/PrintUploadForm";
import { PrintJobsList } from "@/src/presentation/components/print-jobs/PrintJobsList";
import { PrintGateCard } from "@/src/presentation/components/print-jobs/PrintGateCard";

export const dynamic = "force-dynamic";

export default async function ShopPrintPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const shop = await shopBySlug(slug);
  if (!shop) notFound();
  if (!isPrintEffective(shop)) notFound();

  const t = await getTranslations("print");
  const token = await getMemberToken(slug);

  let data: Awaited<ReturnType<GetMyPrintJobsUseCase["execute"]>> | null = null;
  let gate: "not_member" | "blocked" = "not_member";
  try {
    data = await new GetMyPrintJobsUseCase(
      container.shopRepository,
      container.customerDeviceRepository,
      container.printJobRepository,
    ).execute({ slug, memberToken: token });
  } catch (e) {
    if (e instanceof PrintServiceError) {
      if (e.code === "not_member") gate = "not_member";
      else if (e.code === "blocked") gate = "blocked";
      else if (e.code === "print_disabled") notFound();
      else throw e;
    } else {
      throw e;
    }
  }

  if (!data) {
    return (
      <main className="mx-auto w-full max-w-md px-4 pt-8 pb-24">
        <PrintGateCard
          title={gate === "blocked" ? t("blockedTitle") : t("notMemberTitle")}
          description={
            gate === "blocked" ? t("blockedDesc") : t("notMemberDesc")
          }
          href={`/s/${slug}`}
          cta={t("notMemberCta")}
        />
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 pt-6 pb-24">
      <div>
        <h1 className="text-xl font-bold text-foreground">{t("customerTitle")}</h1>
        <p className="mt-0.5 text-sm text-muted">{t("customerSubtitle")}</p>
      </div>

      <PrintUploadForm
        slug={slug}
        defaultName={data.customer.displayName ?? ""}
        defaultPhone={data.customer.phone ?? ""}
      />

      {data.jobs.length > 0 && (
        <div className="mt-2 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-foreground">
              {t("historyTitle")}
            </h2>
            <Link
              href={`/s/${slug}/print/jobs`}
              className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline"
            >
              <History className="size-4" />
              {t("historyLink")}
            </Link>
          </div>
          <PrintJobsList jobs={data.jobs.slice(0, 3)} slug={slug} />
        </div>
      )}
    </main>
  );
}
