import type { LuckyDrawWinner } from "@/src/domain/entities";
import type { ILuckyDrawRepository } from "@/src/application/repositories/ILuckyDrawRepository";
import { LuckyDrawServiceError } from "./lucky-draw-errors";

/** Owner marks a winner as contacted (phone/line/in-person). */
export class MarkWinnerNotifiedUseCase {
  constructor(private readonly luckyDraw: ILuckyDrawRepository) {}

  async execute(input: {
    shopId: string;
    winnerId: string;
    actorId: string | null;
    now?: Date;
  }): Promise<LuckyDrawWinner> {
    const winner = await this.luckyDraw.findWinnerById(
      input.shopId,
      input.winnerId,
    );
    if (!winner) {
      throw new LuckyDrawServiceError("winner_not_found", "ไม่พบผู้ชนะ");
    }
    if (winner.status === "claimed") {
      throw new LuckyDrawServiceError("winner_already_claimed", "รับรางวัลแล้ว");
    }
    if (winner.status === "forfeited") {
      throw new LuckyDrawServiceError("winner_forfeited", "สิทธิ์ถูกริบแล้ว");
    }
    const updated = await this.luckyDraw.updateWinner(
      input.shopId,
      input.winnerId,
      {
        status: "notified",
        notifiedAt: (input.now ?? new Date()).toISOString(),
        notifiedBy: input.actorId,
      },
    );
    if (!updated) {
      throw new LuckyDrawServiceError("winner_not_found", "ไม่พบผู้ชนะ");
    }
    return updated;
  }
}
