"use client";

import { Printer } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button } from "@/src/presentation/components/ui/Button";

/** Browser print → save as PDF for the customer statement. */
export function StatementPrintButton() {
  const t = useTranslations("tabs");
  return (
    <Button size="sm" onClick={() => window.print()}>
      <Printer className="size-4" />
      {t("printStatement")}
    </Button>
  );
}
