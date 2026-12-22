import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { ICustomerDeviceRepository } from "@/src/application/repositories/ICustomerDeviceRepository";
import type { IPrintJobRepository } from "@/src/application/repositories/IPrintJobRepository";
import type { Customer, Shop } from "@/src/domain/entities";
import { genTrackCode } from "@/src/domain/services/print-job";
import { isPrintEffective } from "@/src/domain/services/print-gates";

export type PrintErrorCode =
  | "print_disabled"
  | "not_member"
  | "blocked"
  | "invalid_files"
  | "too_many_files"
  | "file_type"
  | "file_size"
  | "invalid_input"
  | "not_found"
  | "forbidden"
  | "invalid_transition"
  | "rate_limited"
  | "code_failed"
  | "unpaid"
  | "already_paid"
  | "page_count_required"
  | "tab_denied"
  | "promptpay_unavailable";

export class PrintServiceError extends Error {
  constructor(
    readonly code: PrintErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "PrintServiceError";
  }
}

/**
 * Resolve the shop + bound member for the print service. Requires the print
 * module effective for the shop, a valid member device cookie for THAT shop,
 * and a customer that is not blocked.
 */
export async function resolvePrintMember(
  shops: IShopRepository,
  devices: ICustomerDeviceRepository,
  slug: string,
  memberToken: string | null | undefined,
): Promise<{ shop: Shop; customer: Customer }> {
  const shop = await shops.findBySlug(slug);
  if (!shop) throw new PrintServiceError("not_found");
  if (!isPrintEffective(shop)) throw new PrintServiceError("print_disabled");
  if (!memberToken) throw new PrintServiceError("not_member");
  const device = await devices.findByToken(memberToken);
  if (!device || device.customer.shopId !== shop.id) {
    throw new PrintServiceError("not_member");
  }
  if (device.customer.blockedAt) throw new PrintServiceError("blocked");
  return { shop, customer: device.customer };
}

/** Generate a tracking code not already used by any job (retries on collision). */
export async function generateUniquePrintCode(
  jobs: IPrintJobRepository,
): Promise<string> {
  for (let i = 0; i < 10; i++) {
    const code = genTrackCode();
    const existing = await jobs.findByCodeWithFiles(code);
    if (!existing) return code;
  }
  throw new PrintServiceError("code_failed");
}
