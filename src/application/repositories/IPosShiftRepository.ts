import type { PosShift } from "@/src/domain/entities";

export interface CreatePosShiftInput {
  shopId: string;
  openedBy?: string | null;
  openedAt: string;
  openingFloatSatang: number;
  note?: string | null;
}

export interface ClosePosShiftInput {
  closedBy?: string | null;
  closedAt: string;
  expectedCashSatang: number;
  countedCashSatang: number;
  varianceSatang: number;
  note?: string | null;
}

export interface IPosShiftRepository {
  create(input: CreatePosShiftInput): Promise<PosShift>;
  findById(shopId: string, id: string): Promise<PosShift | null>;
  findOpenByShop(shopId: string): Promise<PosShift | null>;
  listByShop(shopId: string, limit?: number): Promise<PosShift[]>;
  /** Atomically close an open shift; returns null when it was already closed. */
  close(
    shopId: string,
    id: string,
    input: ClosePosShiftInput,
  ): Promise<PosShift | null>;
}
