import {
  normalizeDeliveryPin,
  normalizeLandmark,
  type DeliveryPin,
} from "@/src/domain/services/delivery-location";
import type {
  OrderChannel,
  OrderPaymentMethod,
  FulfillmentType,
  OrderWithItems,
} from "@/src/domain/entities";
import type { IOrderRepository } from "@/src/application/repositories/IOrderRepository";
import type { IProductRepository } from "@/src/application/repositories/IProductRepository";
import type { IMenuItemRepository } from "@/src/application/repositories/IMenuItemRepository";
import type { ICustomerRepository } from "@/src/application/repositories/ICustomerRepository";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import { normalizePhone, isValidThaiPhone } from "@/src/domain/services/phone";
import { effectiveMemberPolicy } from "@/src/domain/services/member-policy";
import {
  menuOptionsEffective,
  resolveOptionSelection,
} from "@/src/domain/services/menu-options";
import type { IMenuOptionRepository } from "@/src/application/repositories/IMenuOptionRepository";
import type { IPlatformSettingsRepository } from "@/src/application/repositories/IPlatformSettingsRepository";
import type { MenuOptionGroup, OrderLineOption } from "@/src/domain/entities";
import { activeBonusPoints } from "@/src/domain/services/menu-item-bonus";
import type { ICustomerCreditRepository } from "@/src/application/repositories/ICustomerCreditRepository";
import { tabDecision, tabDueAt } from "@/src/domain/services/credit-tab";
import { isRetailEffective } from "@/src/domain/services/retail";

export interface CartLine {
  /** Menu item line (menu/kitchen). Exactly one of menuItemId/productId. */
  menuItemId?: string;
  /** Retail product line (counter or kiosk, retail module must be effective). */
  productId?: string;
  quantity: number;
  /** Chosen option choice ids (only honoured when menu options are effective for the shop). */
  optionChoiceIds?: string[];
}

export interface PlaceOrderInput {
  shopId: string;
  paymentMethod: OrderPaymentMethod;
  note?: string | null;
  /** Optional walk-in identity. A phone ties the order to a per-shop customer. */
  customerName?: string | null;
  customerPhone?: string | null;
  /** Operator (owner/staff) placing it from the counter UI; null for kiosk. */
  performedBy?: string | null;
  /**
   * Credit ("tab") orders only: deposit paid at the counter now. The rest (total
   * − deposit) is charged to the credit ledger and must fit the credit limit.
   */
  depositSatang?: number;
  /** Origin of the order (defaults to kiosk). */
  channel?: OrderChannel;
  /** How it reaches the customer (defaults to pickup). */
  fulfillmentType?: FulfillmentType;
  /** Drop-off address — required for online delivery orders. */
  deliveryAddress?: string | null;
  /** Customer map pin (required for online delivery). */
  deliveryLat?: number | null;
  deliveryLng?: number | null;
  /** Optional free-text landmark (จุดสังเกต). */
  deliveryLandmark?: string | null;
  cart: CartLine[];
}

const MAX_NAME_LEN = 80;
const MAX_ADDRESS_LEN = 300;

const MAX_QTY_PER_LINE = 99;
const MAX_LINES = 50;

/**
 * Place a customer order. Prices and names are read from the shop's own menu
 * (NEVER from the client) so a tampered kiosk payload can't change the total.
 * Each item must belong to the shop and be currently available.
 * Online orders must additionally pass the shop's own availability guards:
 * online-ordering on, pickup/delivery toggles, address for delivery, minimum
 * order size — and always carry a name + phone.
 */
export class PlaceOrderUseCase {
  constructor(
    private readonly orders: IOrderRepository,
    private readonly items: IMenuItemRepository,
    private readonly customers: ICustomerRepository,
    private readonly shops: IShopRepository,
    /** Optional: menu options support (omitted = options ignored, legacy behaviour). */
    private readonly menuOptions?: IMenuOptionRepository,
    private readonly platformSettings?: IPlatformSettingsRepository,
    /** Optional: customer credit ("ลงบัญชี") support. */
    private readonly credit?: ICustomerCreditRepository,
    /** Optional: retail product lines (drinks/snacks at the counter). */
    private readonly products?: IProductRepository,
  ) {}

  async execute(input: PlaceOrderInput): Promise<OrderWithItems> {
    const cart = input.cart.filter((l) => l.quantity > 0);
    if (cart.length === 0) throw new Error("ยังไม่ได้เลือกเมนู");
    if (cart.length > MAX_LINES) throw new Error("รายการในออเดอร์มากเกินไป");

    const channel: OrderChannel = input.channel ?? "kiosk";

    // Shop first: needed for the menu-options switch (prices still from DB).
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new Error("ไม่พบร้านค้า");

    const menuCart = cart.filter((l) => !l.productId);
    const productCart = cart.filter((l) => !!l.productId);
    for (const line of cart) {
      if (line.productId && line.menuItemId) {
        throw new Error("รายการไม่ถูกต้อง");
      }
      if (!line.productId && !line.menuItemId) {
        throw new Error("รายการไม่ถูกต้อง");
      }
    }
    if (productCart.length > 0) {
      // Retail products are sold at the counter (POS) or on the shop's own
      // kiosk device — never through the public online channel.
      if (channel !== "counter" && channel !== "kiosk") {
        throw new Error("สินค้าปลีกขายได้เฉพาะที่เคาน์เตอร์");
      }
      if (!isRetailEffective(shop)) {
        throw new Error("โมดูลขายปลีกยังไม่เปิดใช้งาน");
      }
      if (!this.products) {
        throw new Error("ร้านยังไม่รองรับการขายสินค้าปลีก");
      }
    }
    let optionsOn = false;
    if (this.menuOptions && this.platformSettings) {
      const settings = await this.platformSettings.get();
      optionsOn = menuOptionsEffective(
        settings.menuOptionsEnabled,
        shop.menuOptionsAllowedByAdmin,
      );
    }
    const groupsByItem = new Map<string, MenuOptionGroup[]>();
    if (optionsOn && this.menuOptions) {
      const ids = [...new Set(menuCart.map((l) => l.menuItemId).filter((x): x is string => !!x))];
      for (const g of await this.menuOptions.listByItems(input.shopId, ids)) {
        const list = groupsByItem.get(g.menuItemId) ?? [];
        list.push(g);
        groupsByItem.set(g.menuItemId, list);
      }
    }

    const lines: {
      menuItemId: string | null;
      lineKind: "menu" | "product";
      refId: string | null;
      metadata: Record<string, unknown> | null;
      nameSnapshot: string;
      unitPriceSatang: number;
      quantity: number;
      bonusPointsSnapshot: number;
      options: OrderLineOption[];
    }[] = [];
    // Resolve the bonus window once so every line uses the same instant.
    const now = new Date();
    for (const line of menuCart) {
      if (!Number.isInteger(line.quantity) || line.quantity < 1) {
        throw new Error("จำนวนไม่ถูกต้อง");
      }
      if (line.quantity > MAX_QTY_PER_LINE) {
        throw new Error(`สั่งได้สูงสุด ${MAX_QTY_PER_LINE} ต่อรายการ`);
      }
      const item = await this.items.findById(line.menuItemId!);
      if (!item || item.shopId !== input.shopId) {
        throw new Error("ไม่พบเมนูที่เลือกในร้านนี้");
      }
      if (!item.isAvailable) {
        throw new Error(`"${item.name}" หมดชั่วคราว กรุณาเลือกใหม่`);
      }
      // Options: resolved against DB groups; delta folded into the unit price.
      const resolved = optionsOn
        ? resolveOptionSelection(
            item.name,
            groupsByItem.get(item.id) ?? [],
            line.optionChoiceIds ?? [],
          )
        : { deltaSatang: 0, options: [] };
      lines.push({
        menuItemId: item.id,
        lineKind: "menu",
        refId: null,
        metadata: null,
        nameSnapshot: item.name,
        unitPriceSatang: item.priceSatang + resolved.deltaSatang,
        quantity: line.quantity,
        bonusPointsSnapshot: activeBonusPoints(item, now),
        options: resolved.options,
      });
    }
    if (productCart.length > 0 && this.products) {
      for (const line of productCart) {
        if (!Number.isInteger(line.quantity) || line.quantity < 1) {
          throw new Error("จำนวนไม่ถูกต้อง");
        }
        if (line.quantity > MAX_QTY_PER_LINE) {
          throw new Error(`สั่งได้สูงสุด ${MAX_QTY_PER_LINE} ต่อรายการ`);
        }
        const product = await this.products.findById(
          input.shopId,
          line.productId!,
        );
        if (!product || product.shopId !== input.shopId) {
          throw new Error("ไม่พบสินค้าที่เลือกในร้านนี้");
        }
        if (!product.isActive) {
          throw new Error(`"${product.name}" ปิดการขายอยู่`);
        }
        if (product.trackStock && product.stockQty < line.quantity) {
          throw new Error(
            `"${product.name}" สต็อกไม่พอ (เหลือ ${product.stockQty})`,
          );
        }
        lines.push({
          menuItemId: null,
          lineKind: "product",
          refId: product.id,
          metadata: {
            sku: product.sku,
            barcode: product.barcode,
            unit: product.unit,
          },
          nameSnapshot: product.name,
          unitPriceSatang: product.priceSatang,
          quantity: line.quantity,
          bonusPointsSnapshot: 0,
          options: [],
        });
      }
    }

    const note = input.note?.trim() || null;
    if (note && note.length > 200) throw new Error("หมายเหตุยาวเกินไป");

    // Online channel: enforce the shop's own turn-on/off + order rules.
    const fulfillmentType: FulfillmentType = input.fulfillmentType ?? "pickup";
    let deliveryAddress: string | null = null;
    let deliveryPin: DeliveryPin | null = null;
    let deliveryLandmark: string | null = null;
    let deliveryFeeSatang = 0;

    if (channel === "online") {
      if (!shop.onlineOrderingEnabled) {
        throw new Error("ร้านยังไม่เปิดให้สั่งออนไลน์");
      }
      if (fulfillmentType === "dine_in") {
        throw new Error("ร้านยังไม่เปิดให้สั่งออนไลน์แบบทานที่ร้าน");
      }
      if (fulfillmentType === "delivery") {
        if (!shop.deliveryEnabled) {
          throw new Error("ร้านยังไม่เปิดบริการส่งถึงบ้าน");
        }
        const addr = input.deliveryAddress?.trim() || "";
        if (!addr) throw new Error("กรุณากรอกที่อยู่สำหรับจัดส่ง");
        if (addr.length > MAX_ADDRESS_LEN) {
          throw new Error("ที่อยู่ยาวเกินไป");
        }
        deliveryAddress = addr;
        deliveryPin = normalizeDeliveryPin(input.deliveryLat, input.deliveryLng);
        if (!deliveryPin) throw new Error("กรุณาปักหมุดตำแหน่งจัดส่งบนแผนที่");
        deliveryLandmark = normalizeLandmark(input.deliveryLandmark);
        deliveryFeeSatang = shop.deliveryFeeSatang;
      } else if (!shop.pickupEnabled) {
        throw new Error("ร้านยังไม่เปิดให้สั่งแบบมารับเอง");
      }

      const minOrder = shop.minOrderSatang ?? 0;
      const subtotal = lines.reduce(
        (s, l) => s + l.unitPriceSatang * l.quantity,
        0,
      );
      if (minOrder > 0 && subtotal < minOrder) {
        throw new Error(
          `ยอดขั้นต่ำคำสั่งซื้อ ${(minOrder / 100).toFixed(2)} บาท`,
        );
      }

      // Online customers always introduce themselves (this powers their order
      // history) and always order themselves — no operator behind a kiosk.
      if (!input.customerName?.trim() || !input.customerPhone?.trim()) {
        throw new Error("กรุณากรอกชื่อและเบอร์โทรศัพท์สำหรับสั่งออนไลน์");
      }
    }

    // Optional walk-in identity. A valid phone resolves (or creates) a per-shop
    // customer the order links to; the name/phone are also snapshotted on the
    // order. A name alone (no phone) is kept as a snapshot only.
    const customerName = input.customerName?.trim() || null;
    if (customerName && customerName.length > MAX_NAME_LEN) {
      throw new Error("ชื่อลูกค้ายาวเกินไป");
    }
    let customerId: string | null = null;
    let customerPhone: string | null = null;
    if (input.customerPhone?.trim()) {
      const phone = normalizePhone(input.customerPhone);
      if (!isValidThaiPhone(phone)) throw new Error("เบอร์โทรไม่ถูกต้อง");
      const customer = await this.customers.findOrCreate(
        input.shopId,
        phone,
        customerName,
      );
      customerId = customer.id;
      customerPhone = phone;
      if (customer.blockedAt) {
        throw new Error("ร้านไม่สามารถรับออเดอร์จากเบอร์นี้ได้ กรุณาติดต่อร้าน");
      }

      // New static-QR members (approved by the shop, no finished order yet):
      // max 1 open order + order total cap. Dynamic-QR / kiosk customers
      // never have onlineOrderStatus="approved", so they're unaffected.
      if (
        channel === "online" &&
        customer.onlineOrderStatus === "approved" &&
        !customer.newMemberClearedAt
      ) {
        const stats = await this.orders.customerOrderStats(
          input.shopId,
          customer.id,
        );
        const policy = effectiveMemberPolicy(shop.memberPolicyOverrides);
        if (stats.finished === 0) {
          if (stats.open >= policy.newMemberMaxOpenOrders) {
            throw new Error(
              `สมาชิกใหม่มีออเดอร์ค้างได้ไม่เกิน ${policy.newMemberMaxOpenOrders} ออเดอร์ (สั่งได้ครั้งละ ${policy.newMemberMaxOpenOrders} ออเดอร์) จนกว่าออเดอร์แรกจะเสร็จ/ชำระแล้ว`,
            );
          }
          const capSatang = policy.newMemberOrderCapThb * 100;
          const total =
            lines.reduce((s, l) => s + l.unitPriceSatang * l.quantity, 0) +
            deliveryFeeSatang;
          if (capSatang > 0 && total > capSatang) {
            throw new Error(
              `สมาชิกใหม่สั่งได้ไม่เกิน ${policy.newMemberOrderCapThb} บาทต่อออเดอร์ จนกว่าออเดอร์แรกจะเสร็จ`,
            );
          }
        }
      }
    }

    if (customerId && deliveryPin) {
      await this.customers.setLastDeliveryLocation(input.shopId, customerId, {
        ...deliveryPin,
        address: deliveryAddress,
        landmark: deliveryLandmark,
      });
    }

    // Optional counter deposit (credit orders only). Validated against the
    // real order total further down; reject stray values on other methods.
    let depositSatang = 0;
    if (input.depositSatang !== undefined && input.depositSatang !== null) {
      const rawDeposit = Number(input.depositSatang);
      if (!Number.isInteger(rawDeposit) || rawDeposit < 0) {
        throw new Error("มัดจำไม่ถูกต้อง");
      }
      if (rawDeposit > 0 && input.paymentMethod !== "tab") {
        throw new Error("มัดจำใช้ได้เฉพาะออเดอร์ที่ลงบัญชีเท่านั้น");
      }
      depositSatang = rawDeposit;
    }

    // Credit ("ลงบัญชี"): the shop's policy decides — never the client. The
    // charge is written after the order exists so its id can key the ledger.
    let dueAt: string | null = null;
    if (input.paymentMethod === "tab") {
      if (!this.credit) throw new Error("ร้านยังไม่เปิดระบบลงบัญชี");
      if (channel === "online") {
        throw new Error("ยังไม่รองรับการลงบัญชีผ่านช่องทางออนไลน์");
      }
      if (!customerId) {
        throw new Error("ลงบัญชีได้เฉพาะลูกค้าที่มีบัญชีเงินเชื่อกับร้าน");
      }
      const orderTotal =
        lines.reduce((s, l) => s + l.unitPriceSatang * l.quantity, 0) +
        deliveryFeeSatang;
      if (depositSatang > 0) {
        if (channel !== "counter") {
          throw new Error("มัดจำได้เฉพาะออเดอร์ที่สั่งที่เคาน์เตอร์");
        }
        if (depositSatang >= orderTotal) {
          throw new Error("มัดจำต้องน้อยกว่ายอดออเดอร์");
        }
      }
      const account = await this.credit.findAccount(input.shopId, customerId);
      const bills = account
        ? await this.credit.listOpenBills(input.shopId, customerId, now)
        : [];
      // Only the credit portion (after deposit) consumes the credit line.
      const decision = tabDecision({
        account,
        orderTotalSatang: orderTotal - depositSatang,
        hasOverdueBill: bills.some((b) => b.overdue),
      });
      if (!decision.allowed || !account) {
        throw new Error(TAB_DENIED_MESSAGE(decision.code, decision.availableSatang));
      }
      dueAt = tabDueAt(now, account.dueDays);
    }

    const kinds = new Set(lines.map((l) => l.lineKind));
    const saleType =
      kinds.size > 1 ? "mixed" : kinds.has("product") ? "retail" : "food";

    const order = await this.orders.create({
      shopId: input.shopId,
      saleType,
      paymentMethod: input.paymentMethod,
      note,
      customerId,
      customerName,
      customerPhone,
      // Online orders have no counter operator; kiosk/counter pass one through.
      performedBy: channel === "online" ? null : input.performedBy ?? null,
      channel,
      fulfillmentType,
      deliveryAddress,
      deliveryLat: deliveryPin?.lat ?? null,
      deliveryLng: deliveryPin?.lng ?? null,
      deliveryLandmark,
      deliveryFeeSatang,
      dueAt,
      depositSatang,
      items: lines,
    });

    if (input.paymentMethod === "tab" && this.credit && order.customerId) {
      const creditAmount = order.totalSatang - order.depositSatang;
      if (creditAmount > 0) {
        // Idempotent: a retried submit reuses the order id as the ledger key.
        await this.credit.appendEntry({
          shopId: input.shopId,
          customerId: order.customerId,
          kind: "charge",
          amountSatang: creditAmount,
          orderId: order.id,
          idempotencyKey: `charge:${order.id}`,
          note:
            order.depositSatang > 0
              ? `ลงบัญชีออเดอร์ #${order.orderNo} (หักมัดจำ ฿${(order.depositSatang / 100).toFixed(2)})`
              : `ลงบัญชีออเดอร์ #${order.orderNo}`,
          actorUserId: input.performedBy ?? null,
        });
      }
    }

    return order;
  }
}

/** Thai message per denial reason (kept next to the policy call site). */
function TAB_DENIED_MESSAGE(
  code: ReturnType<typeof tabDecision>["code"],
  availableSatang: number,
): string {
  switch (code) {
    case "no-account":
      return "ลูกค้ายังไม่มีบัญชีเงินเชื่อ — ให้พนักงานเปิดบัญชีที่หน้าร้านก่อน";
    case "closed":
      return "บัญชีเงินเชื่อนี้ปิดแล้ว กรุณาจ่ายเงินสด";
    case "suspended":
      return "บัญชีเงินเชื่อถูกระงับ — กรุณาจ่ายบิลที่ค้างหรือติดต่อพนักงาน";
    case "missing-id-card":
      return "บัญชีเงินเชื่อยังไม่มีรูปบัตรประชาชน/ความยินยอม — ให้เจ้าของร้านอัปโหลดที่หน้าบัญชีเงินเชื่อก่อน";
    case "overdue":
      return "มีบิลค้างเลยกำหนดชำระ กรุณาจ่ายก่อนใช้บริการลงบัญชี";
    case "over-limit":
      return `ยอดนี้เกินวงเงินเชื่อที่เหลือ (ใช้ได้อีก ${(availableSatang / 100).toFixed(2)} บาท)`;
    default:
      return "ลงบัญชีไม่ได้ในขณะนี้";
  }
}
