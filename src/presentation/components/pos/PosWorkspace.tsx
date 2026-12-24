"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  CheckCircle2,
  Clock,
  Gamepad2,
  Minus,
  Package,
  Plus,
  Printer,
  ReceiptText,
  Trash2,
  UtensilsCrossed,
} from "lucide-react";

import type { KioskMenuSection } from "@/src/application/use-cases/menu/GetKioskMenuUseCase";
import type {
  MenuItem,
  MenuOptionGroup,
  OrderLineOption,
} from "@/src/domain/entities";
import { formatOrderLineOptions } from "@/src/domain/services/menu-options";
import { useMenuCart } from "@/src/presentation/hooks/useMenuCart";
import { posCheckoutAction } from "@/src/presentation/actions/pos-actions";
import { ItemDetailSheet } from "@/src/presentation/components/order/ItemDetailSheet";
import { satangToBaht } from "@/src/presentation/lib/money";
import { formatTime } from "@/src/presentation/lib/format-date";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { Input } from "@/src/presentation/components/ui/Input";
import { Textarea } from "@/src/presentation/components/ui/Textarea";
import { useToast } from "@/src/presentation/components/ui/Toast";
import { cn } from "@/src/presentation/components/ui/cn";
import {
  SplitTenderEditor,
  emptySplitRows,
  splitRowsToTenders,
  splitRowsTotalSatang,
  type SplitTenderRow,
} from "./SplitTenderEditor";

export interface PosProductOption {
  id: string;
  name: string;
  priceSatang: number;
  unit: string;
  stockQty: number;
  trackStock: boolean;
  category: string;
}

export interface PosPrintJobOption {
  id: string;
  code: string;
  customerName: string;
  pageCount: number;
  copies: number;
  priceSatang: number;
}

export interface PosRentalOption {
  id: string;
  resourceName: string;
  customerName: string | null;
  durationMinutes: number;
  chargeSatang: number;
}

type PosTab = "products" | "menu" | "print" | "rental";
type PayMethod = "cash" | "promptpay_qr" | "tab" | "split";

interface CheckoutSuccess {
  orderId: string;
  orderNo: number;
  totalSatang: number;
}

function makeKey(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
      return crypto.randomUUID();
    }
  } catch {
    // fall through
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Unified counter POS: products + menu + unpaid print jobs + ended rental
 * sessions in one cart, with single / tab / split tenders. All prices are
 * re-resolved server-side in CheckoutMixedBillUseCase.
 */
export function PosWorkspace({
  sections,
  optionGroups,
  products,
  printJobs,
  rentalSessions,
  modules,
  hasPromptpay,
  tabEligiblePhones,
  openShift,
  basePath = "/shop",
  canManageShift = true,
}: {
  sections: KioskMenuSection[];
  /** Option groups when menu options are effective for this shop, else []. */
  optionGroups: MenuOptionGroup[];
  products: PosProductOption[];
  printJobs: PosPrintJobOption[];
  rentalSessions: PosRentalOption[];
  modules: { retail: boolean; print: boolean; rental: boolean };
  hasPromptpay: boolean;
  tabEligiblePhones: string[];
  openShift: { openedAt: string; openingFloatSatang: number } | null;
  /** Shell the POS is rendered in — drives receipt/shift links. */
  basePath?: "/shop" | "/staff";
  /** Hide the open/close-shift link when the operator lacks `pos_shift`. */
  canManageShift?: boolean;
}) {
  const t = useTranslations("pos");
  const toast = useToast();
  const [pending, start] = useTransition();

  const availableTabs = useMemo<PosTab[]>(() => {
    const list: PosTab[] = [];
    if (modules.retail) list.push("products");
    list.push("menu");
    if (modules.print) list.push("print");
    if (modules.rental) list.push("rental");
    return list;
  }, [modules]);

  const [tab, setTab] = useState<PosTab>(() => {
    if (modules.retail && products.length > 0) return "products";
    if (sections.some((s) => s.items.length > 0)) return "menu";
    if (modules.print && printJobs.length > 0) return "print";
    if (modules.rental && rentalSessions.length > 0) return "rental";
    return "menu";
  });

  const {
    lines: menuLines,
    groupsByItem,
    setLineQty: setMenuLineQty,
    addLine: addMenuLine,
    qtyOfItem,
    payload: menuPayload,
    clear: clearMenu,
  } = useMenuCart(sections, optionGroups);
  const [sheetItem, setSheetItem] = useState<MenuItem | null>(null);
  const [productQty, setProductQty] = useState<Record<string, number>>({});
  const [printIds, setPrintIds] = useState<string[]>([]);
  const [rentalIds, setRentalIds] = useState<string[]>([]);

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [note, setNote] = useState("");
  const [discountBaht, setDiscountBaht] = useState("");

  const [method, setMethod] = useState<PayMethod>(
    hasPromptpay ? "promptpay_qr" : "cash",
  );
  const [splitRows, setSplitRows] = useState<SplitTenderRow[]>(() =>
    emptySplitRows(hasPromptpay),
  );
  const [result, setResult] = useState<CheckoutSuccess | null>(null);
  const idemRef = useRef<string>("");

  const productById = useMemo(() => {
    const map = new Map<string, PosProductOption>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const printById = useMemo(() => {
    const map = new Map<string, PosPrintJobOption>();
    for (const j of printJobs) map.set(j.id, j);
    return map;
  }, [printJobs]);

  const rentalById = useMemo(() => {
    const map = new Map<string, PosRentalOption>();
    for (const s of rentalSessions) map.set(s.id, s);
    return map;
  }, [rentalSessions]);

  const cartLines = useMemo(() => {
    const lines: {
      key: string;
      name: string;
      unitPriceSatang: number;
      qty: number;
      kind: "menu" | "product" | "print" | "rental";
      options?: OrderLineOption[];
    }[] = [];
    for (const l of menuLines) {
      lines.push({
        key: `m:${l.key}`,
        name: l.item.name,
        unitPriceSatang: l.unitSatang,
        qty: l.qty,
        kind: "menu",
        options: l.options,
      });
    }
    for (const [id, qty] of Object.entries(productQty)) {
      if (qty <= 0) continue;
      const p = productById.get(id);
      if (!p) continue;
      lines.push({
        key: `p:${id}`,
        name: p.name,
        unitPriceSatang: p.priceSatang,
        qty,
        kind: "product",
      });
    }
    for (const id of printIds) {
      const j = printById.get(id);
      if (!j) continue;
      lines.push({
        key: `pr:${id}`,
        name: t("printJobLine", { code: j.code }),
        unitPriceSatang: j.priceSatang,
        qty: 1,
        kind: "print",
      });
    }
    for (const id of rentalIds) {
      const s = rentalById.get(id);
      if (!s) continue;
      lines.push({
        key: `r:${id}`,
        name: t("rentalLine", { name: s.resourceName }),
        unitPriceSatang: s.chargeSatang,
        qty: 1,
        kind: "rental",
      });
    }
    return lines;
  }, [menuLines, productQty, printIds, rentalIds, productById, printById, rentalById, t]);

  const subtotalSatang = cartLines.reduce(
    (s, l) => s + l.unitPriceSatang * l.qty,
    0,
  );
  const parsedDiscount = Number(discountBaht);
  const discountSatang =
    discountBaht.trim() === "" || !Number.isFinite(parsedDiscount)
      ? 0
      : Math.max(0, Math.round(parsedDiscount * 100));
  const invalidDiscount = discountSatang > subtotalSatang;
  const netTotalSatang = Math.max(0, subtotalSatang - discountSatang);
  const itemCount = cartLines.reduce((s, l) => s + l.qty, 0);

  const phoneDigits = customerPhone.replace(/\D/g, "");
  const tabEligible =
    phoneDigits.length > 0 && tabEligiblePhones.includes(phoneDigits);

  function setProduct(id: string, qty: number) {
    setProductQty((prev) => {
      const next = { ...prev };
      if (qty <= 0) delete next[id];
      else next[id] = qty;
      return next;
    });
  }

  function togglePrint(id: string) {
    setPrintIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function toggleRental(id: string) {
    setRentalIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function removeLine(key: string) {
    if (key.startsWith("m:")) setMenuLineQty(key.slice(2), 0);
    else if (key.startsWith("p:")) setProduct(key.slice(2), 0);
    else if (key.startsWith("pr:")) togglePrint(key.slice(3));
    else if (key.startsWith("r:")) toggleRental(key.slice(2));
  }

  function reset() {
    clearMenu();
    setProductQty({});
    setPrintIds([]);
    setRentalIds([]);
    setCustomerName("");
    setCustomerPhone("");
    setNote("");
    setDiscountBaht("");
    setMethod(hasPromptpay ? "promptpay_qr" : "cash");
    setSplitRows(emptySplitRows(hasPromptpay));
    setResult(null);
    idemRef.current = "";
  }

  function submit() {
    if (cartLines.length === 0) {
      toast.error(t("errors.empty_cart"));
      return;
    }
    if (invalidDiscount) {
      toast.error(t("errors.invalid_input"));
      return;
    }
    if (method === "tab" && !tabEligible) {
      toast.error(t("tabNeedsCustomer"));
      return;
    }
    let payments:
      | { method: "cash" | "promptpay_qr" | "tab" | "transfer"; amountSatang: number; reference: string | null }[]
      | undefined;
    if (method === "split" && netTotalSatang > 0) {
      const tenders = splitRowsToTenders(splitRows);
      if (
        tenders.length === 0 ||
        splitRowsTotalSatang(splitRows) !== netTotalSatang
      ) {
        toast.error(t("errors.payment_mismatch"));
        return;
      }
      payments = tenders;
    }
    start(async () => {
      if (!idemRef.current) idemRef.current = makeKey();
      const res = await posCheckoutAction({
        cart: [
          ...menuPayload(),
          ...Object.entries(productQty)
            .filter(([, q]) => q > 0)
            .map(([productId, quantity]) => ({ productId, quantity })),
        ],
        printJobIds: printIds,
        rentalSessionIds: rentalIds,
        paymentMethod:
          netTotalSatang === 0
            ? "cash"
            : method === "split"
              ? "mixed"
              : method,
        ...(payments ? { payments } : {}),
        note: note.trim() || null,
        customerName: customerName.trim() || null,
        customerPhone: customerPhone.trim() || null,
        discountSatang,
        idempotencyKey: idemRef.current,
      });
      if (res.ok && res.orderId && res.orderNo !== undefined) {
        idemRef.current = "";
        setResult({
          orderId: res.orderId,
          orderNo: res.orderNo,
          totalSatang: res.totalSatang ?? netTotalSatang,
        });
      } else {
        toast.error(res.error || t("errors.invalid_input"));
      }
    });
  }

  if (result) {
    return (
      <Card className="mx-auto flex max-w-md flex-col items-center gap-4 py-8 text-center">
        <span className="grid size-16 place-items-center rounded-full bg-success-surface text-success">
          <CheckCircle2 className="size-9" />
        </span>
        <p className="text-lg font-semibold text-foreground">
          {t("successTitle")}
        </p>
        <p className="text-3xl font-extrabold text-brand-600">
          #{result.orderNo}
        </p>
        <p className="text-sm text-muted">
          {t("successOrder", {
            no: result.orderNo,
            amount: satangToBaht(result.totalSatang),
          })}
        </p>
        <div className="flex w-full flex-col gap-2">
          <Link
            href={
              basePath === "/staff"
                ? `/staff/orders/${result.orderId}/receipt`
                : `/shop/orders/${result.orderId}/receipt`
            }
            className="inline-flex items-center justify-center gap-2 rounded-full bg-brand-500 px-5 py-2.5 text-sm font-medium text-on-brand shadow-sm transition hover:bg-brand-600"
          >
            <ReceiptText className="size-4" />
            {t("successPrintReceipt")}
          </Link>
          <Button variant="outline" size="lg" onClick={reset}>
            {t("successNewBill")}
          </Button>
        </div>
      </Card>
    );
  }

  const TABS: { key: PosTab; label: string; icon: typeof Package }[] = [
    { key: "products", label: t("tabProducts"), icon: Package },
    { key: "menu", label: t("tabMenu"), icon: UtensilsCrossed },
    { key: "print", label: t("tabPrint"), icon: Printer },
    { key: "rental", label: t("tabRental"), icon: Gamepad2 },
  ];
  const visibleTabs = TABS.filter((x) => availableTabs.includes(x.key));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-foreground">
            {t("pageTitle")}
          </h1>
          <p className="mt-0.5 text-sm text-muted">{t("pageSubtitle")}</p>
        </div>
        {canManageShift && (
          <Link
            href={basePath === "/staff" ? "/staff/shifts" : "/shop/shifts"}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-sm font-medium text-foreground transition hover:bg-muted-surface"
          >
            <Clock className="size-4" />
            {t("openShiftLink")}
          </Link>
        )}
      </div>

      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm",
          openShift
            ? "bg-success-surface text-success"
            : "bg-warning-surface text-warning",
        )}
      >
        <span>
          {openShift
            ? t("shiftOpenBanner", {
                time: formatTime(openShift.openedAt),
                float: satangToBaht(openShift.openingFloatSatang),
              })
            : t("shiftNoneBanner")}
        </span>
      </div>

      {/* Tab switcher */}
      <div className="flex flex-wrap gap-1.5">
        {visibleTabs.map((x) => {
          const Icon = x.icon;
          const active = tab === x.key;
          return (
            <button
              key={x.key}
              type="button"
              onClick={() => setTab(x.key)}
              aria-pressed={active}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition",
                active
                  ? "bg-brand-500 text-on-brand"
                  : "bg-muted-surface text-muted hover:text-foreground",
              )}
            >
              <Icon className="size-4" />
              {x.label}
            </button>
          );
        })}
      </div>

      {/* Catalog */}
      <Card>
        {tab === "products" && (
          <div>
            <CardHeader title={t("tabProducts")} />
            {products.length === 0 ? (
              <p className="text-sm text-muted">{t("noProducts")}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {products.map((p) => {
                  const qty = productQty[p.id] ?? 0;
                  const out = p.trackStock && p.stockQty <= 0;
                  return (
                    <li
                      key={p.id}
                      className="flex items-center justify-between gap-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-foreground">
                          {p.name}
                        </p>
                        <p className="text-sm text-muted">
                          ฿{satangToBaht(p.priceSatang)}
                          {p.trackStock
                            ? ` · ${t("stockLeft", { qty: `${p.stockQty} ${p.unit}` })}`
                            : ""}
                        </p>
                      </div>
                      {out ? (
                        <Badge tone="warning">{t("stockLeft", { qty: 0 })}</Badge>
                      ) : qty === 0 ? (
                        <Button size="sm" onClick={() => setProduct(p.id, 1)}>
                          <Plus className="size-4" />
                          {t("add")}
                        </Button>
                      ) : (
                        <QtyStepper
                          qty={qty}
                          max={p.trackStock ? p.stockQty : 99}
                          onDec={() => setProduct(p.id, qty - 1)}
                          onInc={() => setProduct(p.id, qty + 1)}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {tab === "menu" && (
          <div className="flex flex-col gap-4">
            {sections.length === 0 ? (
              <p className="text-sm text-muted">{t("noMenu")}</p>
            ) : (
              sections.map((section) => (
                <div key={section.category.id}>
                  <h2 className="mb-1 text-base font-semibold text-foreground">
                    {section.category.name}
                  </h2>
                  <ul className="flex flex-col divide-y divide-border">
                    {section.items.map((item) => {
                      const qty = qtyOfItem(item.id);
                      const hasOptions = (groupsByItem.get(item.id)?.length ?? 0) > 0;
                      return (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground">
                              {item.name}
                            </p>
                            <p className="text-sm text-muted">
                              ฿{satangToBaht(item.priceSatang)}
                              {hasOptions && qty > 0
                                ? ` · ${t("inCart", { qty })}`
                                : ""}
                            </p>
                          </div>
                          {hasOptions ? (
                            <Button size="sm" onClick={() => setSheetItem(item)}>
                              <Plus className="size-4" />
                              {t("add")}
                            </Button>
                          ) : qty === 0 ? (
                            <Button
                              size="sm"
                              onClick={() => setMenuLineQty(item.id, 1)}
                            >
                              <Plus className="size-4" />
                              {t("add")}
                            </Button>
                          ) : (
                            <QtyStepper
                              qty={qty}
                              max={99}
                              onDec={() => setMenuLineQty(item.id, qty - 1)}
                              onInc={() => setMenuLineQty(item.id, qty + 1)}
                            />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))
            )}
          </div>
        )}

        {tab === "print" && (
          <div>
            <CardHeader title={t("tabPrint")} />
            {printJobs.length === 0 ? (
              <p className="text-sm text-muted">{t("noPrintJobs")}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {printJobs.map((j) => {
                  const added = printIds.includes(j.id);
                  return (
                    <li
                      key={j.id}
                      className="flex items-center justify-between gap-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-foreground">
                          {j.code} · {j.customerName}
                        </p>
                        <p className="text-sm text-muted">
                          {j.pageCount} หน้า × {j.copies} ชุด ·{" "}
                          {j.priceSatang > 0
                            ? `฿${satangToBaht(j.priceSatang)}`
                            : t("pendingQuote")}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant={added ? "outline" : "primary"}
                        onClick={() => togglePrint(j.id)}
                      >
                        {added ? t("remove") : t("add")}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {tab === "rental" && (
          <div>
            <CardHeader title={t("tabRental")} />
            {rentalSessions.length === 0 ? (
              <p className="text-sm text-muted">{t("noRentalSessions")}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {rentalSessions.map((s) => {
                  const added = rentalIds.includes(s.id);
                  return (
                    <li
                      key={s.id}
                      className="flex items-center justify-between gap-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-foreground">
                          {s.resourceName}
                          {s.customerName ? ` · ${s.customerName}` : ""}
                        </p>
                        <p className="text-sm text-muted">
                          {s.durationMinutes} นาที · ฿
                          {satangToBaht(s.chargeSatang)}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant={added ? "outline" : "primary"}
                        onClick={() => toggleRental(s.id)}
                      >
                        {added ? t("remove") : t("add")}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </Card>

      {/* Cart */}
      <Card>
        <CardHeader
          title={t("cartTitle")}
          subtitle={t("cartCount", { count: itemCount })}
        />
        {cartLines.length === 0 ? (
          <p className="text-sm text-muted">{t("cartEmpty")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {cartLines.map((line) => (
              <li
                key={line.key}
                className="flex items-center justify-between gap-2 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">
                    {line.name}
                  </p>
                  <p className="text-xs text-muted">
                    ฿{satangToBaht(line.unitPriceSatang)} × {line.qty}
                  </p>
                  {line.options && line.options.length > 0 && (
                    <p className="truncate text-xs text-muted">
                      {formatOrderLineOptions(line.options)}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {line.kind === "menu" && (
                    <QtyStepper
                      qty={line.qty}
                      max={99}
                      onDec={() => setMenuLineQty(line.key.slice(2), line.qty - 1)}
                      onInc={() => setMenuLineQty(line.key.slice(2), line.qty + 1)}
                    />
                  )}
                  {line.kind === "product" && (
                    <QtyStepper
                      qty={line.qty}
                      max={99}
                      onDec={() => setProduct(line.key.slice(2), line.qty - 1)}
                      onInc={() => setProduct(line.key.slice(2), line.qty + 1)}
                    />
                  )}
                  <button
                    type="button"
                    aria-label={t("remove")}
                    onClick={() => removeLine(line.key)}
                    className="inline-flex size-8 items-center justify-center rounded-full text-muted transition hover:bg-muted-surface hover:text-error"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4 flex flex-col gap-1 border-t border-border pt-3 text-sm">
          <div className="flex items-center justify-between">
            <span className="text-muted">{t("subtotal")}</span>
            <span className="text-foreground">
              ฿{satangToBaht(subtotalSatang)}
            </span>
          </div>
          <label className="mt-1 flex items-center justify-between gap-3">
            <span className="text-muted">{t("discount")}</span>
            <Input
              className="w-32 text-right"
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              placeholder="0.00"
              value={discountBaht}
              onChange={(e) => setDiscountBaht(e.target.value)}
            />
          </label>
          <div className="mt-1 flex items-center justify-between text-base font-bold">
            <span className="text-foreground">{t("total")}</span>
            <span className="text-brand-600">
              ฿{satangToBaht(netTotalSatang)}
            </span>
          </div>
          {invalidDiscount && (
            <p className="text-xs text-error">{t("errors.invalid_input")}</p>
          )}
        </div>
      </Card>

      {/* Customer + payment */}
      <Card>
        <CardHeader title={t("paymentTitle")} />
        <div className="grid gap-2 sm:grid-cols-2">
          <Input
            maxLength={80}
            placeholder={t("customerName")}
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
          />
          <Input
            type="tel"
            inputMode="tel"
            maxLength={20}
            placeholder={t("customerPhone")}
            value={customerPhone}
            onChange={(e) => setCustomerPhone(e.target.value)}
          />
        </div>
        <Textarea
          className="mt-2"
          rows={2}
          maxLength={200}
          placeholder={t("note")}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <PayChoice
            active={method === "cash"}
            label={t("payCash")}
            onClick={() => setMethod("cash")}
          />
          {hasPromptpay && (
            <PayChoice
              active={method === "promptpay_qr"}
              label={t("payPromptpay")}
              onClick={() => setMethod("promptpay_qr")}
            />
          )}
          {tabEligible && (
            <PayChoice
              active={method === "tab"}
              label={t("payTab")}
              onClick={() => setMethod("tab")}
            />
          )}
          <PayChoice
            active={method === "split"}
            label={t("paySplit")}
            onClick={() => setMethod("split")}
          />
        </div>
        {method === "tab" && !tabEligible && (
          <p className="mt-2 text-xs text-error">{t("tabNeedsCustomer")}</p>
        )}
        {method === "split" && (
          <div className="mt-3">
            <SplitTenderEditor
              rows={splitRows}
              onChange={setSplitRows}
              totalSatang={netTotalSatang}
              hasPromptpay={hasPromptpay}
            />
          </div>
        )}

        <Button
          size="lg"
          fullWidth
          className="mt-4"
          onClick={submit}
          loading={pending}
          disabled={cartLines.length === 0 || invalidDiscount}
        >
          {pending
            ? t("checkoutProcessing")
            : t("checkout", { amount: satangToBaht(netTotalSatang) })}
        </Button>
      </Card>

      {sheetItem && (
        <ItemDetailSheet
          key={sheetItem.id}
          item={sheetItem}
          groups={groupsByItem.get(sheetItem.id) ?? []}
          onClose={() => setSheetItem(null)}
          onAdd={(choiceIds, qty) =>
            addMenuLine(sheetItem.id, choiceIds, qty)
          }
        />
      )}
    </div>
  );
}

function QtyStepper({
  qty,
  max,
  onDec,
  onInc,
}: {
  qty: number;
  max: number;
  onDec: () => void;
  onInc: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        aria-label="-"
        onClick={onDec}
        className="inline-flex size-9 items-center justify-center rounded-full bg-muted-surface text-foreground transition hover:bg-brand-100"
      >
        <Minus className="size-4" />
      </button>
      <span className="w-6 text-center font-bold text-foreground">{qty}</span>
      <button
        type="button"
        aria-label="+"
        disabled={qty >= max}
        onClick={onInc}
        className="inline-flex size-9 items-center justify-center rounded-full bg-brand-500 text-on-brand transition hover:bg-brand-600 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Plus className="size-4" />
      </button>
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
