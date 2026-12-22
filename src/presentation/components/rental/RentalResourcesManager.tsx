"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Gamepad2, Minus, Plus, X } from "lucide-react";

import type { RentalResource, RentalResourceKind } from "@/src/domain/entities";
import {
  createRentalResourceAction,
  updateRentalResourceAction,
  type RentalResourceFormInput,
} from "@/src/presentation/actions/rental-actions";
import { satangToBaht } from "@/src/presentation/lib/money";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card } from "@/src/presentation/components/ui/Card";
import { Input } from "@/src/presentation/components/ui/Input";
import { useToast } from "@/src/presentation/components/ui/Toast";

function bahtStr(satang: number | null | undefined): string {
  if (satang === null || satang === undefined) return "";
  return String(satang / 100);
}

function ResourceFormFields({ resource }: { resource?: RentalResource }) {
  const t = useTranslations("rental");
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-foreground">{t("resourceName")}</span>
        <Input
          name="name"
          required
          maxLength={60}
          placeholder={t("resourceNamePlaceholder")}
          defaultValue={resource?.name ?? ""}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-foreground">{t("resourceKind")}</span>
        <select
          name="kind"
          defaultValue={resource?.kind ?? "ps5"}
          className="rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground"
        >
          <option value="ps5">{t("kindPs5")}</option>
          <option value="other">{t("kindOther")}</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-foreground">{t("hourlyRateBaht")}</span>
        <Input
          name="hourlyRateBaht"
          type="number"
          inputMode="decimal"
          min={0}
          step="0.01"
          required
          defaultValue={bahtStr(resource?.hourlyRateSatang ?? 0)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-foreground">{t("overtimeRateBaht")}</span>
        <Input
          name="overtimeRateBaht"
          type="number"
          inputMode="decimal"
          min={0}
          step="0.01"
          placeholder={t("overtimeRatePlaceholder")}
          defaultValue={bahtStr(resource?.overtimeRateSatang)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-foreground">{t("billingUnitMinutes")}</span>
        <Input
          name="billingUnitMinutes"
          type="number"
          inputMode="numeric"
          min={1}
          max={1440}
          step={1}
          defaultValue={resource?.billingUnitMinutes ?? 60}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-foreground">{t("minimumMinutes")}</span>
        <Input
          name="minimumMinutes"
          type="number"
          inputMode="numeric"
          min={0}
          max={1440}
          step={1}
          defaultValue={resource?.minimumMinutes ?? 60}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-foreground">{t("graceMinutes")}</span>
        <Input
          name="graceMinutes"
          type="number"
          inputMode="numeric"
          min={0}
          max={1440}
          step={1}
          defaultValue={resource?.graceMinutes ?? 0}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-foreground">{t("sortOrder")}</span>
        <Input
          name="sortOrder"
          type="number"
          inputMode="numeric"
          step={1}
          defaultValue={resource?.sortOrder ?? 0}
        />
      </label>
    </div>
  );
}

function readResourceForm(form: FormData): RentalResourceFormInput {
  const num = (k: string): number | undefined => {
    const raw = String(form.get(k) ?? "").trim();
    if (raw === "") return undefined;
    const n = Number(raw);
    return Number.isFinite(n) ? n : undefined;
  };
  const overtime = num("overtimeRateBaht");
  const kind = form.get("kind") === "other" ? "other" : "ps5";
  return {
    name: String(form.get("name") ?? "").trim(),
    kind: kind as RentalResourceKind,
    hourlyRateBaht: num("hourlyRateBaht") ?? 0,
    overtimeRateBaht: overtime === undefined ? null : overtime,
    billingUnitMinutes: num("billingUnitMinutes") ?? 60,
    minimumMinutes: num("minimumMinutes") ?? 60,
    graceMinutes: num("graceMinutes") ?? 0,
    sortOrder: num("sortOrder") ?? 0,
  };
}

export function RentalResourcesManager({
  resources,
}: {
  resources: RentalResource[];
}) {
  const t = useTranslations("rental");
  const toast = useToast();
  const [showAdd, setShowAdd] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const input = readResourceForm(new FormData(e.currentTarget));
    start(async () => {
      const res = await createRentalResourceAction(input);
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("savedToast"));
        setShowAdd(false);
      }
    });
  }

  function handleUpdate(e: FormEvent<HTMLFormElement>, resourceId: string) {
    e.preventDefault();
    const input = readResourceForm(new FormData(e.currentTarget));
    start(async () => {
      const res = await updateRentalResourceAction(resourceId, input);
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("savedToast"));
        setEditId(null);
      }
    });
  }

  function toggleActive(r: RentalResource) {
    start(async () => {
      const res = await updateRentalResourceAction(r.id, {
        isActive: !r.isActive,
      });
      if (res.error) toast.error(res.error);
      else toast.success(t("savedToast"));
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Button size="sm" onClick={() => setShowAdd((v) => !v)}>
          {showAdd ? <X className="size-4" /> : <Plus className="size-4" />}
          {t("addResource")}
        </Button>
      </div>

      {showAdd && (
        <Card>
          <h2 className="mb-3 text-base font-semibold text-foreground">
            {t("addResource")}
          </h2>
          <form onSubmit={handleCreate} className="flex flex-col gap-3">
            <ResourceFormFields />
            <div className="flex gap-2">
              <Button type="submit" loading={pending}>
                {t("save")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setShowAdd(false)}
              >
                {t("cancel")}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {resources.length === 0 && !showAdd && (
        <Card>
          <p className="py-6 text-center text-sm text-muted">
            {t("emptyResources")}
          </p>
        </Card>
      )}

      <div className="flex flex-col gap-3">
        {resources.map((r) => {
          const editing = editId === r.id;
          return (
            <Card key={r.id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Gamepad2 className="size-4 text-muted" />
                    <p className="text-base font-semibold text-foreground">
                      {r.name}
                    </p>
                    <Badge tone={r.isActive ? "success" : "neutral"}>
                      {r.isActive ? t("active") : t("inactive")}
                    </Badge>
                    <Badge tone="brand">
                      {r.kind === "ps5" ? t("kindPs5") : t("kindOther")}
                    </Badge>
                  </div>
                  <p className="mt-1 text-sm text-foreground">
                    ฿{satangToBaht(r.hourlyRateSatang)}
                    {t("perHour")}
                    {r.overtimeRateSatang !== null
                      ? ` · ${t("overtimeShort", {
                          amount: satangToBaht(r.overtimeRateSatang),
                        })}`
                      : ""}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {t("ruleSummary", {
                      unit: r.billingUnitMinutes,
                      minimum: r.minimumMinutes,
                      grace: r.graceMinutes,
                    })}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setEditId(editing ? null : r.id)}
                  >
                    {editing ? t("close") : t("edit")}
                  </Button>
                  <Button
                    size="sm"
                    variant={r.isActive ? "ghost" : "primary"}
                    loading={pending}
                    onClick={() => toggleActive(r)}
                  >
                    {r.isActive ? (
                      <>
                        <Minus className="size-3.5" />
                        {t("deactivate")}
                      </>
                    ) : (
                      <>
                        <Plus className="size-3.5" />
                        {t("activate")}
                      </>
                    )}
                  </Button>
                </div>
              </div>

              {editing && (
                <form
                  onSubmit={(e) => handleUpdate(e, r.id)}
                  className="mt-4 flex flex-col gap-3 border-t border-border pt-4"
                >
                  <ResourceFormFields resource={r} />
                  <div className="flex gap-2">
                    <Button type="submit" loading={pending}>
                      {t("save")}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setEditId(null)}
                    >
                      {t("cancel")}
                    </Button>
                  </div>
                </form>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
