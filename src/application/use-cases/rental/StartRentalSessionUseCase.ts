import type { RentalSession } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import type { ICustomerRepository } from "@/src/application/repositories/ICustomerRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { RENTAL_MAX_PLANNED_MINUTES } from "@/src/domain/services/rental-billing";
import { RentalServiceError } from "./rental-errors";

export interface StartRentalSessionInput {
  shopId: string;
  resourceId: string;
  customerId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  plannedEndAt?: string | null;
  note?: string | null;
  performedBy?: string | null;
  /** Server clock (tests may pin it). */
  now?: Date;
}

/** Start a rental session for an available resource. */
export class StartRentalSessionUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
    private readonly customers: ICustomerRepository,
  ) {}

  async execute(input: StartRentalSessionInput): Promise<RentalSession> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    const resource = await this.rental.findResourceById(
      input.shopId,
      input.resourceId,
    );
    if (!resource) throw new RentalServiceError("not_found");
    if (!resource.isActive) throw new RentalServiceError("resource_inactive");

    const now = input.now ?? new Date();
    let plannedEndAt: string | null = null;
    if (input.plannedEndAt) {
      const ms = Date.parse(input.plannedEndAt);
      if (!Number.isFinite(ms)) {
        throw new RentalServiceError("invalid_input", "เวลาสิ้นสุดไม่ถูกต้อง");
      }
      if (ms <= now.getTime()) {
        throw new RentalServiceError(
          "invalid_input",
          "เวลาสิ้นสุดที่วางแผนต้องอยู่ในอนาคต",
        );
      }
      if (ms - now.getTime() > RENTAL_MAX_PLANNED_MINUTES * 60_000) {
        throw new RentalServiceError(
          "invalid_input",
          "เวลาที่วางแผนยาวเกิน 24 ชั่วโมง",
        );
      }
      plannedEndAt = new Date(ms).toISOString();
    }

    const customerId = input.customerId?.trim() || null;
    if (customerId) {
      const customer = await this.customers.findById(input.shopId, customerId);
      if (!customer) throw new RentalServiceError("not_found");
    }

    const name = input.customerName?.trim() || null;
    if (name && name.length > 80) {
      throw new RentalServiceError("invalid_input", "ชื่อลูกค้ายาวเกินไป");
    }
    const phone = input.customerPhone?.trim() || null;
    if (phone && phone.length > 30) {
      throw new RentalServiceError("invalid_input", "เบอร์โทรยาวเกินไป");
    }
    const note = input.note?.trim() || null;
    if (note && note.length > 300) {
      throw new RentalServiceError("invalid_input", "บันทึกยาวเกินไป");
    }

    try {
      return await this.rental.startSession({
        shopId: input.shopId,
        resourceId: resource.id,
        customerId,
        customerName: name,
        customerPhone: phone,
        plannedEndAt,
        note,
        performedBy: input.performedBy ?? null,
        now,
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      if (message.includes("กำลังถูกใช้งาน")) {
        throw new RentalServiceError("resource_busy", message);
      }
      if (message.includes("ปิดให้บริการ")) {
        throw new RentalServiceError("resource_inactive", message);
      }
      if (message.includes("ไม่พบเครื่อง")) {
        throw new RentalServiceError("not_found", message);
      }
      throw e;
    }
  }
}
