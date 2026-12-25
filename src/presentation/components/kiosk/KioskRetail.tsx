"use client";

import { useCallback, useEffect, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Check, Minus, Plus, ShoppingBag } from "lucide-react";

import type { OrderPaymentMethod, Product } from "@/src/domain/entities";
import { placeOrderAction, selfConfirmOrderAction, type PlaceOrderResult } from "@/src/presentation/actions/order-actions";
import { satangToBaht } from "@/src/presentation/lib/money";
import { formatDate } from "@/src/presentation/lib/format-date";
import { Button } from "@/src/presentation/components/ui/Button";
import { Input } from "@/src/presentation/components/ui/Input";
import { Textarea } from "@/src/presentation/components/ui/Textarea";
import { Modal } from "@/src/presentation/components/ui/Modal";
import { EmptyState } from "@/src/presentation/components/ui/EmptyState";
import { useToast } from "@/src/presentation/components/ui/Toast";
import { cn } from "@/src/presentation/components/ui/cn";

type ReceiptLine = { name: string; qty: number; lineSatang: number };

// Same next-customer timers as the ordering kiosk.
const RESULT_RESET_MS = 60_000;
const SELF_PAY_TIMEOUT_MS = 180_000;
const SELF_DONE_RESET_MS = 25_000;
const MAX_QTY = 99;

export function KioskRetail({
  products,
  hasPromptpay,
  selfService = false,
  tabOption = null,
}: {
  products: Product[];
  hasPromptpay: boolean;
  selfService?: boolean;
  /** Credit ("ลงบัญชี") availability for THIS device's member — null = hide. */
  tabOption?: { dueLabel: string } | null;
}) {
  const t = useTranslations("kiosk");
  const toast = useToast();
  const router = useRouter();

  const [qty, setQty] = useState<Record<string, number>>({});
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [note, setNote] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [method, setMethod] = useState<OrderPaymentMethod>(
    hasPromptpay ? "promptpay_qr" : "cash",
  );
  const [result, setResult] = useState<PlaceOrderResult | null>(null);
  const [receipt, setReceipt] = useState<ReceiptLine[]>([]);
  const [paid, setPaid] = useState(false);
  const [pending, start] = useTransition();
  const [confirming, startConfirm] = useTransition();

  const lines = products
    .map((product) => ({ product, qty: qty[product.id] ?? 0 }))
    .filter((line) => line.qty > 0);
  const count = lines.reduce((sum, line) => sum + line.qty, 0);
  const totalSatang = lines.reduce(
    (sum, line) => sum + line.product.priceSatang * line.qty,
    0,
  );

  function maxQtyFor(product: Product): number {
    const cap = product.trackStock ? Math.max(0, product.stockQty) : MAX_QTY;
    return Math.min(MAX_QTY, cap);
  }

  function setQtyFor(product: Product, next: number) {
    const clamped = Math.max(0, Math.min(next, maxQtyFor(product)));
    setQty((prev) => ({ ...prev, [product.id]: clamped }));
  }

  function placeOrder() {
    if (lines.length === 0) return;
    start(async () => {
      const res = await placeOrderAction({
        cart: lines.map((line) => ({
          productId: line.product.id,
          quantity: line.qty,
        })),
        paymentMethod: method,
        note: note.trim() || null,
        customerName: customerName.trim() || null,
        customerPhone: customerPhone.trim() || null,
      });
      if (res.ok) {
        setReceipt(
          lines.map((line) => ({
            name: line.product.name,
            qty: line.qty,
            lineSatang: line.product.priceSatang * line.qty,
          })),
        );
        setResult(res);
        setCheckoutOpen(false);
        setQty({});
        router.refresh();
      } else {
        toast.error(res.error || t("orderError"));
        // Stock may have changed since the page was rendered.
        router.refresh();
      }
    });
  }

  const reset = useCallback(() => {
    setQty({});
    setNote("");
    setCustomerName("");
    setCustomerPhone("");
    setMethod(hasPromptpay ? "promptpay_qr" : "cash");
    setResult(null);
    setReceipt([]);
    setPaid(false);
    router.refresh();
  }, [hasPromptpay, router]);

  function selfConfirm() {
    if (!result?.orderId) return;
    startConfirm(async () => {
      const res = await selfConfirmOrderAction(result.orderId!);
      if (res.ok) setPaid(true);
      else toast.error(res.error || t("orderError"));
    });
  }

  useEffect(() => {
    if (!result?.ok) return;
    const ms =
      selfService && !paid
        ? SELF_PAY_TIMEOUT_MS
        : selfService && paid
          ? SELF_DONE_RESET_MS
          : RESULT_RESET_MS;
    const id = setTimeout(reset, ms);
    return () => clearTimeout(id);
  }, [result?.ok, paid, selfService, reset]);

  if (result?.ok) {
    const wrap = (children: ReactNode) => (
      <div className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center gap-5 px-6 py-10 text-center">
        {children}
      </div>
    );
    const receiptBlock = receipt.length > 0 && (
      <div className="w-full rounded-2xl border border-border bg-card p-4 text-left">
        <p className="mb-2 text-sm font-semibold text-foreground">
          {t("resultItemsTitle")}
        </p>
        <ul className="flex flex-col divide-y divide-border">
          {receipt.map((line, i) => (
            <li
              key={i}
              className="flex items-center justify-between gap-2 py-1.5 text-sm"
            >
              <span className="min-w-0 truncate text-foreground">
                {line.name} ×{line.qty}
              </span>
              <span className="shrink-0 text-muted">
                {satangToBaht(line.lineSatang)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    );
    const bindQrBlock = result.bindQrDataUrl && (
      <div className="mt-2 flex flex-col items-center gap-2 rounded-2xl border border-border bg-card p-4">
        <p className="text-base font-semibold text-foreground">
          {t("historyQrTitle")}
        </p>
        {/* eslint-disable-next-line @next/next/no-img-element -- data URL QR, not a remote asset */}
        <img
          src={result.bindQrDataUrl}
          alt={t("historyQrTitle")}
          className="size-48 rounded-xl border border-border bg-card p-2"
        />
        <p className="max-w-xs text-center text-sm text-muted">
          {t("historyQrHint")}
        </p>
      </div>
    );

    if (selfService && !paid) {
      return wrap(
        <>
          <p className="text-xl font-semibold text-foreground">
            {t("resultTotal", { amount: satangToBaht(result.totalSatang ?? 0) })}
          </p>
          {receiptBlock}
          {result.paymentMethod === "promptpay_qr" && result.qrDataUrl ? (
            <div className="flex flex-col items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- data URL QR, not a remote asset */}
              <img
                src={result.qrDataUrl}
                alt={t("qrAlt")}
                className="size-64 rounded-xl border border-border bg-card p-2"
              />
              <p className="text-base text-muted">{t("selfPayHintQr")}</p>
            </div>
          ) : (
            <p className="text-base text-muted">{t("selfPayHintCash")}</p>
          )}
          <Button
            size="lg"
            fullWidth
            onClick={selfConfirm}
            disabled={confirming}
            loading={confirming}
            className="mt-2"
          >
            <Check className="size-5" />
            {t("selfPayConfirm")}
          </Button>
        </>,
      );
    }

    if (selfService && paid) {
      return wrap(
        <>
          <span className="grid size-16 place-items-center rounded-full bg-success-surface text-success">
            <Check className="size-9" />
          </span>
          <p className="text-lg font-semibold text-success">{t("selfDoneTitle")}</p>
          <p className="text-sm text-muted">{t("resultQueueTitle")}</p>
          <p className="text-7xl font-extrabold text-brand-600">{result.orderNo}</p>
          <p className="text-xl font-semibold text-foreground">{t("selfServeNow")}</p>
          {bindQrBlock}
          <Button size="lg" fullWidth onClick={reset} className="mt-4">
            {t("startNew")}
          </Button>
        </>,
      );
    }

    return wrap(
      <>
        <p className="text-lg text-muted">{t("resultQueueTitle")}</p>
        <p className="text-7xl font-extrabold text-brand-600">{result.orderNo}</p>
        <p className="text-xl font-semibold text-foreground">
          {t("resultTotal", { amount: satangToBaht(result.totalSatang ?? 0) })}
        </p>
        {receiptBlock}
        {result.paymentMethod === "promptpay_qr" && result.qrDataUrl ? (
          <div className="flex flex-col items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- data URL QR, not a remote asset */}
            <img
              src={result.qrDataUrl}
              alt={t("qrAlt")}
              className="size-64 rounded-xl border border-border bg-card p-2"
            />
            <p className="text-base text-muted">{t("resultPromptpay")}</p>
          </div>
        ) : result.paymentMethod === "tab" ? (
          <p className="text-base text-muted">
            {result.tabDueAt
              ? t("resultTab", { date: formatDate(result.tabDueAt) })
              : t("payTab")}
          </p>
        ) : (
          <p className="text-base text-muted">{t("resultCash")}</p>
        )}
        {bindQrBlock}
        <Button size="lg" fullWidth onClick={reset} className="mt-4">
          {t("startNew")}
        </Button>
      </>,
    );
  }

  if (products.length === 0) {
    return (
      <div className="mx-auto max-w-md px-6 py-10">
        <EmptyState
          icon={<ShoppingBag />}
          title={t("retailEmptyTitle")}
          description={t("retailEmptyDesc")}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-28 pt-4">
      <h1 className="mb-1 text-xl font-bold text-foreground">
        {t("retailTitle")}
      </h1>
      <p className="mb-4 text-sm text-muted">{t("retailSubtitle")}</p>

      <div className="grid gap-3 sm:grid-cols-2">
        {products.map((product) => {
          const selectedQty = qty[product.id] ?? 0;
          const max = maxQtyFor(product);
          const soldOut = max <= 0;
          return (
            <div
              key={product.id}
              className="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-card p-4"
              data-testid={`kiosk-product-${product.id}`}
            >
              <div>
                {product.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element -- product image URL from the shop's own data
                  <img
                    src={product.imageUrl}
                    alt={product.name}
                    className="mb-3 aspect-square w-full rounded-xl border border-border bg-muted-surface object-cover"
                  />
                )}
                <p className="font-semibold text-foreground">{product.name}</p>
                {product.sku && (
                  <p className="mt-0.5 text-xs text-muted">{product.sku}</p>
                )}
                <p className="mt-1 text-base font-medium text-brand-700">
                  {t("retailPriceUnit", {
                    amount: satangToBaht(product.priceSatang),
                    unit: product.unit,
                  })}
                </p>
                {product.trackStock && (
                  <p className="mt-0.5 text-xs text-muted">
                    {t("retailStockLeft", {
                      n: product.stockQty,
                      unit: product.unit,
                    })}
                  </p>
                )}
              </div>

              {soldOut ? (
                <Button size="lg" fullWidth disabled>
                  {t("retailSoldOut")}
                </Button>
              ) : selectedQty === 0 ? (
                <Button
                  size="lg"
                  fullWidth
                  onClick={() => setQtyFor(product, 1)}
                >
                  <Plus className="size-5" />
                  {t("add")}
                </Button>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setQtyFor(product, selectedQty - 1)}
                    aria-label="-"
                    className="inline-flex size-12 items-center justify-center rounded-full bg-muted-surface text-foreground transition hover:bg-brand-100"
                  >
                    <Minus className="size-5" />
                  </button>
                  <span className="text-xl font-bold text-foreground">
                    {selectedQty}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQtyFor(product, selectedQty + 1)}
                    disabled={selectedQty >= max}
                    aria-label="+"
                    className="inline-flex size-12 items-center justify-center rounded-full bg-brand-500 text-on-brand transition hover:bg-brand-600 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Plus className="size-5" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card px-4 py-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">
          <div className="mx-auto flex max-w-3xl items-center gap-3">
            <span className="flex items-center gap-2 text-sm font-medium text-foreground">
              <ShoppingBag className="size-5 text-brand-600" />
              {t("cartBar", { count, amount: satangToBaht(totalSatang) })}
            </span>
            <Button
              size="lg"
              className="ml-auto"
              onClick={() => setCheckoutOpen(true)}
            >
              {t("viewCart")}
            </Button>
          </div>
        </div>
      )}

      <Modal
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        title={t("cartTitle")}
      >
        <div className="flex flex-col gap-4">
          {lines.length === 0 ? (
            <p className="text-sm text-muted">{t("cartEmpty")}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {lines.map((line) => (
                <li
                  key={line.product.id}
                  className="flex items-center justify-between gap-2 py-2 text-sm"
                >
                  <span className="min-w-0 truncate text-foreground">
                    {line.product.name} ×{line.qty}
                  </span>
                  <span className="flex shrink-0 items-center gap-2 text-muted">
                    {satangToBaht(line.product.priceSatang * line.qty)}
                    <button
                      type="button"
                      aria-label="-"
                      onClick={() => setQtyFor(line.product, line.qty - 1)}
                      className="inline-flex size-7 items-center justify-center rounded-full bg-muted-surface text-foreground"
                    >
                      <Minus className="size-3.5" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}

          <div>
            <label
              htmlFor="kioskRetailNote"
              className="mb-1 block text-sm font-medium text-foreground"
            >
              {t("noteLabel")}
            </label>
            <Textarea
              id="kioskRetailNote"
              rows={2}
              maxLength={200}
              placeholder={t("notePlaceholder")}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <div>
            <p className="mb-1 text-sm font-medium text-foreground">
              {t("customerTitle")}
            </p>
            <p className="mb-2 text-xs text-muted">{t("customerHint")}</p>
            <div className="flex flex-col gap-2">
              <Input
                id="kioskRetailCustomerName"
                maxLength={80}
                placeholder={t("customerNamePlaceholder")}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
              />
              <Input
                id="kioskRetailCustomerPhone"
                type="tel"
                inputMode="numeric"
                maxLength={20}
                placeholder={t("customerPhonePlaceholder")}
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
              />
            </div>
          </div>

          <div>
            <p className="mb-2 text-sm font-medium text-foreground">
              {t("paymentTitle")}
            </p>
            {hasPromptpay ? (
              <div className="grid grid-cols-2 gap-2">
                <PayChoice
                  active={method === "promptpay_qr"}
                  label={t("payPromptpay")}
                  onClick={() => setMethod("promptpay_qr")}
                />
                <PayChoice
                  active={method === "cash"}
                  label={t("payCash")}
                  onClick={() => setMethod("cash")}
                />
              </div>
            ) : (
              <p className="text-sm text-muted">{t("cashOnly")}</p>
            )}
            {tabOption && (
              <button
                type="button"
                onClick={() => setMethod("tab")}
                aria-pressed={method === "tab"}
                className={cn(
                  "mt-2 flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition",
                  method === "tab"
                    ? "border-brand-500 bg-brand-50 text-foreground"
                    : "border-border bg-card text-foreground hover:bg-muted-surface",
                )}
              >
                <span className="flex flex-col">
                  <span className="font-medium">{t("payTab")}</span>
                  <span className="text-xs text-muted">
                    {t("payTabHint", { date: tabOption.dueLabel })}
                  </span>
                </span>
                {method === "tab" && <Check className="size-5 text-brand-600" />}
              </button>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-border pt-3 text-base font-semibold text-foreground">
            <span>{t("total")}</span>
            <span>{satangToBaht(totalSatang)}</span>
          </div>

          <Button
            size="lg"
            fullWidth
            onClick={placeOrder}
            disabled={count === 0 || pending}
            loading={pending}
          >
            {pending ? t("placing") : t("placeOrder")}
          </Button>
          <Button
            variant="ghost"
            fullWidth
            onClick={() => setCheckoutOpen(false)}
          >
            {t("retailBack")}
          </Button>
        </div>
      </Modal>
    </div>
  );
}

function PayChoice({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "rounded-xl border px-3 py-3 text-sm font-medium transition",
        active
          ? "border-brand-500 bg-brand-50 text-brand-700"
          : "border-border bg-card text-foreground hover:border-brand-300",
      )}
    >
      {label}
    </button>
  );
}
