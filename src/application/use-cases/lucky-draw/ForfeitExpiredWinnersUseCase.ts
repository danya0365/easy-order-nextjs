import type { ILuckyDrawRepository } from "@/src/application/repositories/ILuckyDrawRepository";

/** Cron/maintenance: mark unclaimed winners past their claim deadline as forfeited. */
export class ForfeitExpiredWinnersUseCase {
  constructor(private readonly luckyDraw: ILuckyDrawRepository) {}

  async execute(now: Date = new Date()): Promise<{ forfeited: number }> {
    const forfeited = await this.luckyDraw.forfeitExpiredWinners(
      now.toISOString(),
    );
    return { forfeited };
  }
}
