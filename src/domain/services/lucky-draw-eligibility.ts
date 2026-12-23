import type {
  LuckyDrawEligibilityConfig,
  LuckyDrawModule,
} from "../entities";
import { normalizePhone } from "./phone";

export interface EligibilityOrderItemLike {
  lineKind: string;
  lineTotalSatang: number;
}

export interface EligibilityOrderLike {
  id: string;
  customerId: string | null;
  customerPhone: string | null;
  customerName: string | null;
  status: string;
  paymentStatus: string;
  createdAt: string;
  items: readonly EligibilityOrderItemLike[];
}

export interface LuckyDrawCandidateEntry {
  orderId: string;
  /** Stable customer identity for cap + no-duplicate-wins: cid:<id> or phone:<digits>. */
  customerKey: string;
  customerId: string | null;
  customerPhone: string | null;
  customerName: string | null;
  /** Module with the highest eligible spend on this order. */
  lineKind: LuckyDrawModule;
  spendSatang: number;
  tickets: number;
}

export interface LuckyDrawPoolResult {
  entries: LuckyDrawCandidateEntry[];
  eligibleOrderCount: number;
  anonymousEligibleOrders: number;
  refundedExcludedOrders: number;
  totalTickets: number;
  customerCount: number;
}

const MODULE_ORDER: readonly LuckyDrawModule[] = [
  "menu",
  "product",
  "print",
  "rental",
];

function isModuleIn(
  lineKind: string,
  modules: readonly LuckyDrawModule[],
): lineKind is LuckyDrawModule {
  return (modules as readonly string[]).includes(lineKind);
}

/**
 * Build the eligible ticket pool for a draw period.
 *
 * Rules (MVP, conservative):
 * - paid + non-cancelled only; any refunded order is excluded entirely
 * - eligible spend = line totals of selected modules only (mixed bills work)
 * - identity = customerId, else normalized customerPhone; otherwise anonymous
 * - tickets: per_order = 1; per_spend = floor(spend / stepSatang)
 * - per-customer cap applied oldest-order-first
 */
export function buildLuckyDrawPool(
  orders: readonly EligibilityOrderLike[],
  config: LuckyDrawEligibilityConfig,
  refundedOrderIds: ReadonlySet<string> = new Set(),
): LuckyDrawPoolResult {
  const modules = config.modules;
  const step = Math.max(1, Math.trunc(config.stepSatang || 1));
  const cap =
    config.maxTicketsPerCustomer > 0
      ? Math.trunc(config.maxTicketsPerCustomer)
      : Number.POSITIVE_INFINITY;

  const sorted = [...orders].sort((a, b) => {
    const ta = Date.parse(a.createdAt);
    const tb = Date.parse(b.createdAt);
    if (ta !== tb) return ta - tb;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const ticketsByCustomer = new Map<string, number>();
  const entries: LuckyDrawCandidateEntry[] = [];
  let eligibleOrderCount = 0;
  let anonymousEligibleOrders = 0;
  let refundedExcludedOrders = 0;

  for (const order of sorted) {
    if (order.status === "cancelled" || order.paymentStatus !== "paid") continue;
    if (refundedOrderIds.has(order.id)) {
      refundedExcludedOrders++;
      continue;
    }
    let spend = 0;
    const spendByModule = new Map<LuckyDrawModule, number>();
    for (const item of order.items) {
      if (!isModuleIn(item.lineKind, modules)) continue;
      const line = Math.max(0, Math.trunc(item.lineTotalSatang));
      if (line <= 0) continue;
      spend += line;
      spendByModule.set(item.lineKind, (spendByModule.get(item.lineKind) ?? 0) + line);
    }
    if (spend <= 0) continue;

    const phone = order.customerPhone ? normalizePhone(order.customerPhone) : "";
    const customerId = order.customerId?.trim() || null;
    if (!customerId && !phone) {
      anonymousEligibleOrders++;
      continue;
    }
    // Prefer the normalized phone across channels so the same person's
    // counter/kiosk/print/rental orders merge even when customerId is missing.
    const customerKey = phone ? `phone:${phone}` : `cid:${customerId}`;
    const rawTickets =
      config.ticketBasis === "per_spend" ? Math.floor(spend / step) : 1;
    if (rawTickets <= 0) continue;

    const used = ticketsByCustomer.get(customerKey) ?? 0;
    const remaining = cap - used;
    if (remaining <= 0) continue;
    const tickets = Math.min(rawTickets, remaining);
    ticketsByCustomer.set(customerKey, used + tickets);

    let lineKind: LuckyDrawModule = modules[0] ?? "menu";
    let best = -1;
    for (const m of MODULE_ORDER) {
      const v = spendByModule.get(m) ?? 0;
      if (v > best && v > 0) {
        best = v;
        lineKind = m;
      }
    }

    eligibleOrderCount++;
    entries.push({
      orderId: order.id,
      customerKey,
      customerId,
      customerPhone: phone || null,
      customerName: order.customerName?.trim() || null,
      lineKind,
      spendSatang: spend,
      tickets,
    });
  }

  return {
    entries,
    eligibleOrderCount,
    anonymousEligibleOrders,
    refundedExcludedOrders,
    totalTickets: entries.reduce((s, e) => s + e.tickets, 0),
    customerCount: ticketsByCustomer.size,
  };
}

/** Public phone mask: 0812345678 → "08x-xxx-78". */
export function maskLuckyDrawPhone(phone: string | null | undefined): string {
  const digits = normalizePhone(phone ?? "");
  if (digits.length < 4) return "xxx";
  const head = digits.slice(0, 2);
  const tail = digits.slice(-2);
  return `${head}x-xxx-${tail}`;
}

/** Public name display: keep the given name (bounded), fall back to "ลูกค้า". */
export function maskedCustomerName(name: string | null | undefined): string {
  const trimmed = (name ?? "").trim().replace(/\s+/g, " ");
  if (!trimmed) return "ลูกค้า";
  return trimmed.slice(0, 24);
}
