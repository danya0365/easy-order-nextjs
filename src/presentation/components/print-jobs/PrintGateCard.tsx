import Link from "next/link";

import { Card, CardHeader } from "@/src/presentation/components/ui/Card";

export function PrintGateCard({
  title,
  description,
  href,
  cta,
}: {
  title: string;
  description: string;
  href: string;
  cta: string;
}) {
  return (
    <div className="mx-auto w-full max-w-md">
      <Card>
        <CardHeader title={title} subtitle={description} />
        <Link
          href={href}
          className="inline-flex items-center justify-center rounded-full bg-brand-500 px-4 py-2.5 text-sm font-medium text-on-brand transition hover:bg-brand-600"
        >
          {cta}
        </Link>
      </Card>
    </div>
  );
}
