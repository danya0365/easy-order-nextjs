import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { MonitorOff } from "lucide-react";

import { endKioskSession } from "@/src/infrastructure/auth/kiosk";
import { Button } from "@/src/presentation/components/ui/Button";
import { EmptyState } from "@/src/presentation/components/ui/EmptyState";

/**
 * Friendly screen shown when the device is not in a valid kiosk session.
 * Clears any stale eo_kiosk cookie before leaving so the proxy lockdown doesn't
 * bounce /login straight back into kiosk mode.
 */
export async function KioskNotActive() {
  const t = await getTranslations("kiosk");
  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center px-6 py-10">
      <EmptyState
        icon={<MonitorOff />}
        title={t("notActiveTitle")}
        description={t("notActiveDesc")}
        action={
          <form
            action={async () => {
              "use server";
              await endKioskSession();
              redirect("/login");
            }}
          >
            <Button type="submit">{t("goToLogin")}</Button>
          </form>
        }
      />
    </div>
  );
}
