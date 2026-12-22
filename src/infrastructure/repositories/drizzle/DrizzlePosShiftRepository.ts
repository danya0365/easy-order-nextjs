import "server-only";

import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/src/infrastructure/db/client";
import type { PosShift } from "@/src/domain/entities";
import type {
  ClosePosShiftInput,
  CreatePosShiftInput,
  IPosShiftRepository,
} from "@/src/application/repositories/IPosShiftRepository";

type ShiftRow = typeof schema.posShifts.$inferSelect;

function toShift(r: ShiftRow): PosShift {
  return {
    id: r.id,
    shopId: r.shopId,
    openedBy: r.openedBy ?? null,
    openedAt: r.openedAt,
    openingFloatSatang: r.openingFloatSatang,
    closedBy: r.closedBy ?? null,
    closedAt: r.closedAt ?? null,
    expectedCashSatang: r.expectedCashSatang ?? null,
    countedCashSatang: r.countedCashSatang ?? null,
    varianceSatang: r.varianceSatang ?? null,
    status: r.status,
    note: r.note ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export class DrizzlePosShiftRepository implements IPosShiftRepository {
  async create(input: CreatePosShiftInput): Promise<PosShift> {
    const [r] = await db
      .insert(schema.posShifts)
      .values({
        shopId: input.shopId,
        openedBy: input.openedBy ?? null,
        openedAt: input.openedAt,
        openingFloatSatang: input.openingFloatSatang,
        note: input.note ?? null,
        status: "open",
      })
      .returning();
    return toShift(r);
  }

  async findById(shopId: string, id: string): Promise<PosShift | null> {
    const r = await db.query.posShifts.findFirst({
      where: and(
        eq(schema.posShifts.shopId, shopId),
        eq(schema.posShifts.id, id),
      ),
    });
    return r ? toShift(r) : null;
  }

  async findOpenByShop(shopId: string): Promise<PosShift | null> {
    const r = await db.query.posShifts.findFirst({
      where: and(
        eq(schema.posShifts.shopId, shopId),
        eq(schema.posShifts.status, "open"),
      ),
    });
    return r ? toShift(r) : null;
  }

  async listByShop(shopId: string, limit = 50): Promise<PosShift[]> {
    const rows = await db
      .select()
      .from(schema.posShifts)
      .where(eq(schema.posShifts.shopId, shopId))
      .orderBy(desc(schema.posShifts.openedAt))
      .limit(Math.min(200, Math.max(1, limit)));
    return rows.map(toShift);
  }

  async close(
    shopId: string,
    id: string,
    input: ClosePosShiftInput,
  ): Promise<PosShift | null> {
    const [r] = await db
      .update(schema.posShifts)
      .set({
        status: "closed",
        closedBy: input.closedBy ?? null,
        closedAt: input.closedAt,
        expectedCashSatang: input.expectedCashSatang,
        countedCashSatang: input.countedCashSatang,
        varianceSatang: input.varianceSatang,
        ...(input.note !== undefined ? { note: input.note } : {}),
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(schema.posShifts.shopId, shopId),
          eq(schema.posShifts.id, id),
          eq(schema.posShifts.status, "open"),
        ),
      )
      .returning();
    return r ? toShift(r) : null;
  }
}
