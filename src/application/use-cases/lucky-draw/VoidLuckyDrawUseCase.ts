import type { LuckyDrawDraw } from "@/src/domain/entities";
import type { ILuckyDrawRepository } from "@/src/application/repositories/ILuckyDrawRepository";
import { LuckyDrawServiceError } from "./lucky-draw-errors";

/** Void a draw only when no winner has already claimed a prize. */
export class VoidLuckyDrawUseCase {
  constructor(private readonly luckyDraw: ILuckyDrawRepository) {}

  async execute(input: {
    shopId: string;
    drawId: string;
    reason: string;
    voidedBy: string | null;
    now?: Date;
  }): Promise<LuckyDrawDraw> {
    const reason = input.reason.trim();
    if (!reason) {
      throw new LuckyDrawServiceError("invalid_input", "กรุณาระบุเหตุผลการยกเลิก");
    }
    const draw = await this.luckyDraw.findDrawById(input.shopId, input.drawId);
    if (!draw) throw new LuckyDrawServiceError("not_found", "ไม่พบงวดที่ต้องการ");
    if (draw.status !== "drawn") {
      throw new LuckyDrawServiceError(
        "draw_not_voidable",
        "ยกเลิกได้เฉพาะงวดที่จับรางวัลแล้วเท่านั้น",
      );
    }
    const winners = await this.luckyDraw.listWinnerViewsByDraw(
      input.shopId,
      input.drawId,
    );
    if (winners.some((w) => w.status === "claimed")) {
      throw new LuckyDrawServiceError(
        "draw_not_voidable",
        "มีผู้รับรางวัลแล้ว ไม่สามารถยกเลิกงวดนี้ได้",
      );
    }
    const updated = await this.luckyDraw.voidDraw(input.shopId, input.drawId, {
      voidedAt: (input.now ?? new Date()).toISOString(),
      voidedBy: input.voidedBy,
      voidReason: reason.slice(0, 500),
    });
    if (!updated) {
      throw new LuckyDrawServiceError("not_found", "ไม่พบงวดที่ต้องการ");
    }
    return updated;
  }
}
