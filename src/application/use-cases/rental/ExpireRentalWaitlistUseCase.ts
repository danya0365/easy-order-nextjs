import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";

/** Cron: mark waitlist entries whose requested window already ended as expired. */
export class ExpireRentalWaitlistUseCase {
  constructor(private readonly rental: IRentalRepository) {}

  async execute(now: Date = new Date()): Promise<{ expired: number }> {
    const expired = await this.rental.expireWaitlistBefore(now.toISOString());
    return { expired };
  }
}
