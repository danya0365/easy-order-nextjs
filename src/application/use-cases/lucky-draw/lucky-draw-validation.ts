import {
  LUCKY_DRAW_BUDGET_MODES,
  LUCKY_DRAW_MODULES,
  LUCKY_DRAW_SCHEDULE_TYPES,
  LUCKY_DRAW_TICKET_BASES,
  type LuckyDrawBudgetConfig,
  type LuckyDrawEligibilityConfig,
  type LuckyDrawModule,
  type LuckyDrawScheduleConfig,
  type LuckyDrawScheduleType,
} from "@/src/domain/entities";
import {
  LUCKY_DRAW_MAX_PRIZES,
  LUCKY_DRAW_MAX_PRIZE_UNITS,
} from "@/src/domain/services/lucky-draw-budget";
import type { LuckyDrawPrizeInput } from "@/src/application/repositories/ILuckyDrawRepository";
import { LuckyDrawServiceError } from "./lucky-draw-errors";

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function bad(message: string): never {
  throw new LuckyDrawServiceError("invalid_input", message);
}

function uniqueModules(input: unknown): LuckyDrawModule[] {
  if (!Array.isArray(input)) return [];
  const out: LuckyDrawModule[] = [];
  for (const raw of input) {
    if (
      typeof raw === "string" &&
      (LUCKY_DRAW_MODULES as readonly string[]).includes(raw) &&
      !out.includes(raw as LuckyDrawModule)
    ) {
      out.push(raw as LuckyDrawModule);
    }
  }
  return out;
}

function intInRange(
  value: unknown,
  min: number,
  max: number,
  label: string,
): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) {
    bad(`${label}ไม่ถูกต้อง`);
  }
  return n;
}

export function normalizeScheduleType(input: unknown): LuckyDrawScheduleType {
  if (
    typeof input === "string" &&
    (LUCKY_DRAW_SCHEDULE_TYPES as readonly string[]).includes(input)
  ) {
    return input as LuckyDrawScheduleType;
  }
  bad("ประเภทตารางจับรางวัลไม่ถูกต้อง");
}

export function normalizeScheduleConfig(
  type: LuckyDrawScheduleType,
  input: unknown,
): LuckyDrawScheduleConfig {
  if (type === "manual") return {};
  const raw = (input ?? {}) as Record<string, unknown>;
  const day =
    raw.dayOfMonth === undefined || raw.dayOfMonth === null || raw.dayOfMonth === ""
      ? 1
      : intInRange(raw.dayOfMonth, 1, 31, "วันที่จับรางวัล");
  const time =
    typeof raw.time === "string" && TIME_RE.test(raw.time)
      ? raw.time
      : raw.time === undefined || raw.time === null || raw.time === ""
        ? "09:00"
        : bad("เวลาจับรางวัลไม่ถูกต้อง");
  return { dayOfMonth: day, time };
}

export function normalizeEligibilityConfig(
  input: unknown,
): LuckyDrawEligibilityConfig {
  const raw = (input ?? {}) as Record<string, unknown>;
  const modules = uniqueModules(raw.modules);
  if (modules.length === 0) bad("กรุณาเลือกโมดูลที่ร่วมรายการอย่างน้อย 1 โมดูล");
  const ticketBasisRaw = raw.ticketBasis ?? "per_order";
  if (
    typeof ticketBasisRaw !== "string" ||
    !(LUCKY_DRAW_TICKET_BASES as readonly string[]).includes(ticketBasisRaw)
  ) {
    bad(" طريقةคิดตั๋วไม่ถูกต้อง");
  }
  const ticketBasis = ticketBasisRaw as LuckyDrawEligibilityConfig["ticketBasis"];
  const stepSatang =
    raw.stepSatang === undefined || raw.stepSatang === ""
      ? 10_000
      : intInRange(raw.stepSatang, 1, 100_000_000, "ยอดต่อ 1 ตั๋ว");
  const maxTicketsPerCustomer =
    raw.maxTicketsPerCustomer === undefined ||
    raw.maxTicketsPerCustomer === null ||
    raw.maxTicketsPerCustomer === ""
      ? 20
      : intInRange(raw.maxTicketsPerCustomer, 0, 10_000, "เพดานตั๋วต่อลูกค้า");
  return { modules, ticketBasis, stepSatang, maxTicketsPerCustomer };
}

function percentMap(
  input: unknown,
  label: string,
): Partial<Record<LuckyDrawModule, number>> | undefined {
  if (!input || typeof input !== "object") return undefined;
  const out: Partial<Record<LuckyDrawModule, number>> = {};
  for (const m of LUCKY_DRAW_MODULES) {
    const v = (input as Record<string, unknown>)[m];
    if (v === undefined || v === null || v === "") continue;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > 100) bad(`${label}ไม่ถูกต้อง`);
    out[m] = n;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function normalizeBudgetConfig(input: unknown): LuckyDrawBudgetConfig {
  const raw = (input ?? {}) as Record<string, unknown>;
  const modeRaw = raw.mode ?? "combined";
  if (
    typeof modeRaw !== "string" ||
    !(LUCKY_DRAW_BUDGET_MODES as readonly string[]).includes(modeRaw)
  ) {
    bad("โหมดงบรางวัลไม่ถูกต้อง");
  }
  const modules = uniqueModules(raw.modules);
  if (modules.length === 0) bad("กรุณาเลือกโมดูลสำหรับคำนวณงบอย่างน้อย 1 โมดูล");
  const ratioRaw = Number(raw.ratioPercent ?? 5);
  if (!Number.isFinite(ratioRaw) || ratioRaw < 0 || ratioRaw > 100) {
    bad("สัดส่วนงบจากกำไรไม่ถูกต้อง (0–100%)");
  }
  const minSatang =
    raw.minSatang === undefined || raw.minSatang === ""
      ? 0
      : intInRange(raw.minSatang, 0, 100_000_000_000, "งบขั้นต่ำ");
  const maxSatang =
    raw.maxSatang === undefined || raw.maxSatang === ""
      ? 0
      : intInRange(raw.maxSatang, 0, 100_000_000_000, "งบสูงสุด");
  if (maxSatang > 0 && maxSatang < minSatang) {
    bad("งบสูงสุดต้องไม่น้อยกว่างบขั้นต่ำ");
  }
  const overrideReason =
    typeof raw.overrideReason === "string" && raw.overrideReason.trim()
      ? raw.overrideReason.trim().slice(0, 500)
      : null;
  return {
    mode: modeRaw as LuckyDrawBudgetConfig["mode"],
    modules,
    ratioPercent: ratioRaw,
    ...(percentMap(raw.moduleRatios, "สัดส่วนต่อโมดูล")
      ? { moduleRatios: percentMap(raw.moduleRatios, "สัดส่วนต่อโมดูล") }
      : {}),
    ...(percentMap(raw.estimatedCostPercents, "ค่าประมาณต้นทุน")
      ? {
          estimatedCostPercents: percentMap(
            raw.estimatedCostPercents,
            "ค่าประมาณต้นทุน",
          ),
        }
      : {}),
    minSatang,
    maxSatang,
    overrideReason,
  };
}

export function normalizePrizes(input: unknown): LuckyDrawPrizeInput[] {
  if (!Array.isArray(input)) bad("กรุณาเพิ่มรางวัลอย่างน้อย 1 รางวัล");
  if (input.length === 0) bad("กรุณาเพิ่มรางวัลอย่างน้อย 1 รางวัล");
  if (input.length > LUCKY_DRAW_MAX_PRIZES) {
    bad(`เพิ่มรางวัลได้สูงสุด ${LUCKY_DRAW_MAX_PRIZES} รายการ`);
  }
  const out: LuckyDrawPrizeInput[] = [];
  let units = 0;
  for (let i = 0; i < input.length; i++) {
    const raw = (input[i] ?? {}) as Record<string, unknown>;
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    if (!name) bad(`กรุณากรอกชื่อรางวัลรายการที่ ${i + 1}`);
    if (name.length > 120) bad("ชื่อรางวัลยาวเกินไป");
    const quantity = intInRange(raw.quantity ?? 1, 1, 1000, "จำนวนรางวัล");
    const valueSatang =
      raw.valueSatang === undefined || raw.valueSatang === ""
        ? 0
        : intInRange(raw.valueSatang, 0, 100_000_000_000, "มูลค่ารางวัล");
    units += quantity;
    if (units > LUCKY_DRAW_MAX_PRIZE_UNITS) {
      bad(`จำนวนรางวัลรวมต้องไม่เกิน ${LUCKY_DRAW_MAX_PRIZE_UNITS} ชิ้น`);
    }
    out.push({
      rank: intInRange(raw.rank ?? i + 1, 1, 999, "ลำดับรางวัล"),
      name,
      description:
        typeof raw.description === "string" && raw.description.trim()
          ? raw.description.trim().slice(0, 500)
          : null,
      quantity,
      valueSatang,
      sortOrder: i,
    });
  }
  return out;
}

export function validateCampaignWindow(
  startsAt: unknown,
  endsAt: unknown,
): { startsAt: string; endsAt: string } {
  const s = typeof startsAt === "string" ? Date.parse(startsAt) : NaN;
  const e = typeof endsAt === "string" ? Date.parse(endsAt) : NaN;
  if (!Number.isFinite(s) || !Number.isFinite(e)) bad("ช่วงเวลาแคมเปญไม่ถูกต้อง");
  if (e <= s) bad("วันสิ้นสุดต้องหลังวันเริ่ม");
  if (e - s > 366 * 24 * 60 * 60 * 1000 * 3) bad("ช่วงเวลาแคมเปญยาวเกินไป");
  return {
    startsAt: new Date(s).toISOString(),
    endsAt: new Date(e).toISOString(),
  };
}

export function normalizeClaimDeadlineDays(input: unknown): number {
  if (input === undefined || input === null || input === "") return 14;
  return intInRange(input, 1, 365, "ระยะเวลารับรางวัล (วัน)");
}

export function assertCampaignTitle(input: unknown): string {
  const title = typeof input === "string" ? input.trim() : "";
  if (!title) bad("กรุณากรอกชื่อแคมเปญ");
  if (title.length > 120) bad("ชื่อแคมเปญยาวเกินไป");
  return title;
}

export function optionalDescription(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const t = input.trim();
  if (!t) return null;
  if (t.length > 1000) bad("รายละเอียดยาวเกินไป");
  return t;
}

export function assertModulesOverlap(
  a: readonly LuckyDrawModule[],
  b: readonly LuckyDrawModule[],
): boolean {
  return a.some((m) => b.includes(m));
}

export function periodsOverlap(
  aStartsAt: string,
  aEndsAt: string,
  bStartsAt: string,
  bEndsAt: string,
): boolean {
  return Date.parse(aStartsAt) < Date.parse(bEndsAt) && Date.parse(aEndsAt) > Date.parse(bStartsAt);
}
