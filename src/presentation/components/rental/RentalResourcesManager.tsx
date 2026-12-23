"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Gamepad2, Minus, Plus } from "lucide-react";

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
import { Modal } from "@/src/presentation/components/ui/Modal";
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

  const editResource = editId
    ? resources.find((r) => r.id === editId) ?? null
    : null;
  const formOpen = showAdd || editResource !== null;

  function closeForm() {
    if (pending) return;
    setShowAdd(false);
    setEditId(null);
  }

  function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const input = readResourceForm(form);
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
    const form = new FormData(e.currentTarget);
    const input = readResourceForm(form);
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
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-lg font-bold text-foreground sm:text-xl">
            {t("resourcesTitle")}
          </h1>
          <p className="mt-0.5 text-sm text-muted">
            {t("resourcesSubtitle")}
          </p>
        </div>
        <Button
          size="sm"
          className="shrink-0"
          onClick={() => {
            setEditId(null);
            setShowAdd(true);
          }}
        >
          <Plus className="size-4" />
          {t("addResource")}
        </Button>
      </div>

      <section className="flex min-h-0 flex-1 flex-col rounded-2xl bg-card p-3 shadow-sm ring-1 ring-border">
        <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">
            {t("machinesTitle")}
          </h2>
          <span className="text-xs text-muted">
            {t("resourceCount", { count: resources.length })}
          </span>
        </div>

        {resources.length === 0 ? (
          <p className="flex flex-1 items-center justify-center py-10 text-center text-sm text-muted">
            {t("emptyResources")}
          </p>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
            {resources.map((r) => (
              <Card
                key={r.id}
                className="flex flex-wrap items-start justify-between gap-2 p-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Gamepad2 className="size-4 text-muted" />
                    <p className="text-sm font-semibold text-foreground">
                      {r.name}
                    </p>
                    <Badge tone={r.isActive ? "success" : "neutral"}>
                      {r.isActive ? t("active") : t("inactive")}
                    </Badge>
                    <Badge tone="brand">
                      {r.kind === "ps5" ? t("kindPs5") : t("kindOther")}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-foreground sm:text-sm">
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
                <div className="flex shrink-0 flex-wrap gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setShowAdd(false);
                      setEditId(r.id);
                    }}
                  >
                    {t("edit")}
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
              </Card>
            ))}
          </div>
        )}
      </section>

      <Modal
        open={formOpen}
        onClose={closeForm}
        title={editResource ? t("editResourceTitle") : t("addResource")}
        size="lg"
      >
        <form
          key={editResource ? editResource.id : "new"}
          onSubmit={(e) =>
            editResource
              ? handleUpdate(e, editResource.id)
              : handleCreate(e)
          }
          className="flex flex-col gap-3"
        >
          <ResourceFormFields resource={editResource ?? undefined} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={closeForm}>
              {t("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {t("save")}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
