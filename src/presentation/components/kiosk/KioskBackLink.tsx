import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";

/** Back link shared by kiosk module screens (defaults to the hub). */
export async function KioskBackLink({
  href = "/kiosk",
  label,
}: {
  href?: string;
  label?: string;
} = {}) {
  const t = await getTranslations("kiosk");
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-1.5 rounded-full px-2 py-1.5 text-sm font-medium text-muted transition hover:bg-muted-surface hover:text-foreground"
    >
      <ArrowLeft className="size-4" />
      {label ?? t("backToHub")}
    </Link>
  );
}
