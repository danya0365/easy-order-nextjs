"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Minus, PackagePlus, Plus, X } from "lucide-react";

import type { Product } from "@/src/domain/entities";
import {
  adjustStockAction,
  createProductAction,
  setProductActiveAction,
  updateProductAction,
  type ProductFormInput,
} from "@/src/presentation/actions/retail-actions";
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

function ProductFormFields({
  product,
  includeInitialStock,
}: {
  product?: Product;
  includeInitialStock?: boolean;
}) {
  const t = useTranslations("retail");
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1 text-sm sm:col-span-2">
        <span className="font-medium text-foreground">{t("name")}</span>
        <Input name="name" required maxLength={80} defaultValue={product?.name ?? ""} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-foreground">{t("category")}</span>
        <Input name="category" maxLength={40} defaultValue={product?.category ?? ""} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-foreground">{t("unit")}</span>
        <Input name="unit" maxLength={20} defaultValue={product?.unit ?? t("unitDefault")} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-foreground">{t("sku")}</span>
        <Input name="sku" maxLength={64} defaultValue={product?.sku ?? ""} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-foreground">{t("barcode")}</span>
        <Input name="barcode" maxLength={64} defaultValue={product?.barcode ?? ""} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-foreground">{t("priceBaht")}</span>
        <Input
          name="priceBaht"
          type="number"
          inputMode="decimal"
          min={0}
          step="0.01"
          required
          defaultValue={bahtStr(product?.priceSatang ?? 0)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-foreground">{t("costBaht")}</span>
        <Input
          name="costBaht"
          type="number"
          inputMode="decimal"
          min={0}
          step="0.01"
          defaultValue={bahtStr(product?.costSatang)}
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="trackStock"
          defaultChecked={product ? product.trackStock : true}
          className="size-4 accent-brand-500"
        />
        <span className="font-medium text-foreground">{t("trackStock")}</span>
      </label>
      {includeInitialStock && (
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-foreground">{t("stockQty")}</span>
          <Input name="stockQty" type="number" inputMode="numeric" min={0} step={1} defaultValue="0" />
        </label>
      )}
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-foreground">{t("lowStockThreshold")}</span>
        <Input
          name="lowStockThreshold"
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          defaultValue={product?.lowStockThreshold ?? 0}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-foreground">{t("sortOrder")}</span>
        <Input
          name="sortOrder"
          type="number"
          inputMode="numeric"
          step={1}
          defaultValue={product?.sortOrder ?? 0}
        />
      </label>
    </div>
  );
}

function readProductForm(form: FormData): ProductFormInput {
  const num = (k: string): number | undefined => {
    const raw = String(form.get(k) ?? "").trim();
    if (raw === "") return undefined;
    const n = Number(raw);
    return Number.isFinite(n) ? n : undefined;
  };
  const text = (k: string): string | undefined => {
    const v = String(form.get(k) ?? "").trim();
    return v || undefined;
  };
  const cost = num("costBaht");
  return {
    name: String(form.get("name") ?? "").trim(),
    category: text("category") ?? null,
    sku: text("sku") ?? null,
    barcode: text("barcode") ?? null,
    priceBaht: num("priceBaht") ?? 0,
    costBaht: cost === undefined ? null : cost,
    unit: text("unit") ?? null,
    trackStock: form.get("trackStock") === "on",
    stockQty: num("stockQty"),
    lowStockThreshold: num("lowStockThreshold") ?? 0,
    sortOrder: num("sortOrder") ?? 0,
  };
}

function StockAdjustBox({
  product,
  onDone,
}: {
  product: Product;
  onDone: () => void;
}) {
  const t = useTranslations("retail");
  const toast = useToast();
  const [type, setType] = useState<"purchase" | "adjust" | "waste" | "return">("purchase");
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();

  function submit(e: FormEvent) {
    e.preventDefault();
    const raw = Number(qty);
    if (!Number.isFinite(raw) || raw === 0) {
      toast.error(t("errors.invalid_input"));
      return;
    }
    const delta =
      type === "purchase" || type === "return"
        ? Math.abs(Math.trunc(raw))
        : type === "waste"
          ? -Math.abs(Math.trunc(raw))
          : Math.trunc(raw);
    start(async () => {
      const res = await adjustStockAction({
        productId: product.id,
        type,
        qty: delta,
        note: note.trim() || null,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("saveStock"));
        setQty("");
        setNote("");
        onDone();
      }
    });
  }

  return (
    <form onSubmit={submit} className="mt-3 flex flex-col gap-2 rounded-xl bg-muted-surface/60 p-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <select
          value={type}
          onChange={(e) =>
            setType(e.target.value as "purchase" | "adjust" | "waste" | "return")
          }
          className="rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground"
        >
          <option value="purchase">{t("typePurchase")}</option>
          <option value="return">{t("typeReturn")}</option>
          <option value="waste">{t("typeWaste")}</option>
          <option value="adjust">{t("typeAdjust")}</option>
        </select>
        <Input
          type="number"
          inputMode="numeric"
          step={1}
          placeholder={t("qty")}
          value={qty}
          onChange={(e) => setQty(e.target.value)}
        />
        <Input
          placeholder={t("note")}
          maxLength={200}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      <p className="text-xs text-muted">{t("qtyHint")}</p>
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={pending}>
          {t("saveStock")}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          {t("cancel")}
        </Button>
      </div>
    </form>
  );
}

export function ProductsManager({ products }: { products: Product[] }) {
  const t = useTranslations("retail");
  const toast = useToast();
  const [showAdd, setShowAdd] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [stockId, setStockId] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const input = readProductForm(form);
    start(async () => {
      const res = await createProductAction(input);
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("save"));
        setShowAdd(false);
      }
    });
  }

  function handleUpdate(e: FormEvent<HTMLFormElement>, productId: string) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const input = readProductForm(form);
    const { stockQty: _ignored, ...patch } = input;
    void _ignored;
    start(async () => {
      const res = await updateProductAction(productId, patch);
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("save"));
        setEditId(null);
      }
    });
  }

  function toggleActive(p: Product) {
    start(async () => {
      const res = await setProductActiveAction(p.id, !p.isActive);
      if (res.error) toast.error(res.error);
      else toast.success(t("save"));
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Button size="sm" onClick={() => setShowAdd((v) => !v)}>
          {showAdd ? <X className="size-4" /> : <Plus className="size-4" />}
          {t("addTitle")}
        </Button>
      </div>

      {showAdd && (
        <Card>
          <h2 className="mb-3 text-base font-semibold text-foreground">{t("addTitle")}</h2>
          <form onSubmit={handleCreate} className="flex flex-col gap-3">
            <ProductFormFields includeInitialStock />
            <div className="flex gap-2">
              <Button type="submit" loading={pending}>
                {pending ? t("saving") : t("save")}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setShowAdd(false)}>
                {t("cancel")}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {products.length === 0 && !showAdd && (
        <Card>
          <p className="py-6 text-center text-sm text-muted">{t("empty")}</p>
        </Card>
      )}

      <div className="flex flex-col gap-3">
        {products.map((p) => {
          const low =
            p.trackStock && p.isActive && p.stockQty <= p.lowStockThreshold;
          const editing = editId === p.id;
          return (
            <Card key={p.id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-base font-semibold text-foreground">{p.name}</p>
                    <Badge tone={p.isActive ? "success" : "neutral"}>
                      {p.isActive ? t("active") : t("inactive")}
                    </Badge>
                    {low && <Badge tone="warning">{t("lowStockBadge")}</Badge>}
                  </div>
                  <p className="mt-0.5 text-sm text-muted">
                    ฿{satangToBaht(p.priceSatang)}
                    {p.category ? ` · ${p.category}` : ""}
                    {p.sku ? ` · SKU ${p.sku}` : ""}
                  </p>
                  <p className="mt-1 text-sm text-foreground">
                    {p.trackStock ? (
                      <>
                        {t("stockLabel")}: <strong>{p.stockQty}</strong> {p.unit}
                        {p.lowStockThreshold > 0
                          ? ` (≤ ${p.lowStockThreshold})`
                          : ""}
                      </>
                    ) : (
                      <span className="text-muted">{t("untracked")}</span>
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {p.trackStock && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setStockId(stockId === p.id ? null : p.id)}
                    >
                      <PackagePlus className="size-3.5" />
                      {t("adjustStock")}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setEditId(editing ? null : p.id)}
                  >
                    {editing ? t("close") : t("edit")}
                  </Button>
                  <Button
                    size="sm"
                    variant={p.isActive ? "ghost" : "primary"}
                    loading={pending}
                    onClick={() => toggleActive(p)}
                  >
                    {p.isActive ? (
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

              {stockId === p.id && (
                <StockAdjustBox product={p} onDone={() => setStockId(null)} />
              )}

              {editing && (
                <form
                  onSubmit={(e) => handleUpdate(e, p.id)}
                  className="mt-4 flex flex-col gap-3 border-t border-border pt-4"
                >
                  <ProductFormFields product={p} />
                  <div className="flex gap-2">
                    <Button type="submit" loading={pending}>
                      {t("save")}
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => setEditId(null)}>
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
