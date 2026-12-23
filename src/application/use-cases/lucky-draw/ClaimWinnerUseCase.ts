import type { LuckyDrawWinner } from "@/src/domain/entities";
import type { ILuckyDrawRepository } from "@/src/application/repositories/ILuckyDrawRepository";
import { LuckyDrawServiceError } from "./lucky-draw-errors";

/** Staff confirms in-store handover of a prize by winner id or claim code. */
export class ClaimWinnerUseCase {
  constructor(private readonly luckyDraw: ILuckyDrawRepository) {}

  async execute(input: {
    shopId: string;
    winnerId?: string | null;
    claimCode?: string | null;
    claimedBy: string | null;
    claimNote?: string | null;
    now?: Date;
  }): Promise<LuckyDrawWinner> {
    const now = input.now ?? new Date();
    let winner = null as Awaited<
      ReturnType<ILuckyDrawRepository["findWinnerById"]>
    >;
    if (input.winnerId) {
      winner = await this.luckyDraw.findWinnerById(input.shopId, input.winnerId);
    } else if (input.claimCode) {
      const view = await this.luckyDraw.findWinnerViewByClaimCode(
        input.shopId,
        input.claimCode.trim().toUpperCase(),
      );
      winner = view ? await this.luckyDraw.findWinnerById(input.shopId, view.id) : null;
    }
    if (!winner) {
      throw new LuckyDrawServiceError("winner_not_found", "ไม่พบผู้ชนะ");
    }
    if (winner.status === "claimed") {
      throw new LuckyDrawServiceError(
        "winner_already_claimed",
        "รางวัลนี้ถูกรับไปแล้ว",
      );
    }
    if (winner.status === "forfeited") {
      throw new LuckyDrawServiceError(
        "winner_forfeited",
        "สิทธิ์รับรางวัลนี้ถูกยกเลิกแล้ว",
      );
    }
    if (
      winner.claimDeadlineAt &&
      Date.parse(winner.claimDeadlineAt) < now.getTime()
    ) {
      await this.luckyDraw.updateWinner(input.shopId, winner.id, {
        status: "forfeited",
      });
      throw new LuckyDrawServiceError(
        "claim_expired",
        "เลยกำหนดรับรางวัลแล้ว",
      );
    }
    const updated = await this.luckyDraw.updateWinner(
      input.shopId,
      winner.id,
      {
        status: "claimed",
        claimedAt: now.toISOString(),
        claimedBy: input.claimedBy,
        claimNote: input.claimNote?.trim() || null,
      },
    );
    if (!updated) {
      throw new LuckyDrawServiceError("winner_not_found", "ไม่พบผู้ชนะ");
    }
    return updated;
  }
}
