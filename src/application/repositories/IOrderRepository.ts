import type {
  OrderLineOption,
  OrderStatus,
  OrderPaymentMethod,
  OrderChannel,
  FulfillmentType,
  OrderWithItems,
  DeliveryStatus,
  OrderLineKind,
  OrderSaleType,
} from "@/src/domain/entities";
import type { Page, PageOpts } from "./pagination";

export interface CreateOrderItemInput {
  menuItemId: string | null;
  nameSnapshot: string;
  unitPriceSatang: number;
  quantity: number;
  /** Line category (defaults to menu). */
  lineKind?: OrderLineKind;
  /** Source row id for non-menu lines (product/print_job/rental_session). */
  refId?: string | null;
  /** Module-specific snapshot metadata (null = none). */
  metadata?: Record<string, unknown> | null;
  /** Per-unit loyalty bonus captured when the order is placed (default 0). */
  bonusPointsSnapshot?: number;
  /** Chosen options snapshot (price already folded into unitPriceSatang). */
  options?: OrderLineOption[];
}

export interface CreateOrderInput {
  shopId: string;
  /** What kind of sale (defaults to food). */
  saleType?: OrderSaleType;
  paymentMethod: OrderPaymentMethod;
  note?: string | null;
  /** Optional customer (walk-ins stay null). name/phone are snapshotted. */
  customerId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  /** Operator who placed it from the counter UI; null for kiosk self-serve. */
  performedBy?: string | null;
  /** Origin of the order (defaults to kiosk). */
  channel?: OrderChannel;
  /** Credit ("tab") orders only: ISO instant the bill is due. */
  dueAt?: string | null;
  /** Credit ("tab") orders only: prepaid deposit collected at the counter. */
  depositSatang?: number;
  /** How it reaches the customer (defaults to pickup). */
  fulfillmentType?: FulfillmentType;
  /** Drop-off address for delivery orders; null otherwise. */
  deliveryAddress?: string | null;
  deliveryLat?: number | null;
  deliveryLng?: number | null;
  deliveryLandmark?: string | null;
  /** Delivery charge (satang) the repo adds to the total. */
  deliveryFeeSatang?: number;
  /** Bill-level discount (satang) subtracted from the total. */
  discountSatang?: number;
  /** Cashier shift that closed the sale (optional). */
  shiftId?: string | null;
  items: CreateOrderItemInput[];
}

export interface IOrderRepository {
  /**
   * Insert an order + its line items. The repo computes line/subtotal/total
   * from the items and assigns the next per-shop daily order number.
   */
  create(input: CreateOrderInput): Promise<OrderWithItems>;
  findById(shopId: string, id: string): Promise<OrderWithItems | null>;
  /** Open orders (pending/preparing/ready) for the live queue — bounded, oldest first. */
  listActiveByShop(shopId: string): Promise<OrderWithItems[]>;
  /** Finished orders (completed/cancelled), newest first, cursor-paginated. */
  pageHistoryByShop(
    shopId: string,
    opts?: PageOpts,
  ): Promise<Page<OrderWithItems>>;
  /** A customer's own orders (any status), newest first — for self-service history. */
  pageByCustomer(
    shopId: string,
    customerId: string,
    opts?: PageOpts,
  ): Promise<Page<OrderWithItems>>;
  /** Move an order to a new status (stamps readyAt/completedAt as appropriate). */
  setStatus(
    shopId: string,
    id: string,
    status: OrderStatus,
  ): Promise<OrderWithItems>;
  /** Mark the order paid (stamps paidAt). */
  markPaid(shopId: string, id: string): Promise<OrderWithItems>;
  /** Update the summary payment method (e.g. to "mixed" after split tenders). */
  setPaymentMethod(
    shopId: string,
    id: string,
    method: OrderPaymentMethod,
  ): Promise<OrderWithItems>;
  /** Reopen a bill after a voided tab payment (points are not clawed back). */
  markUnpaid(shopId: string, id: string): Promise<OrderWithItems>;
  /** All orders (with items) created in [fromISO, toISO), oldest first — reports. */
  listByCreatedRange(
    shopId: string,
    fromISO: string,
    toISO: string,
  ): Promise<OrderWithItems[]>;
  /** Unpaid, non-cancelled orders linked to a shift (blocks closing). */
  countUnpaidByShift(shopId: string, shiftId: string): Promise<number>;
  /** Billable (non-cancelled) orders created in [fromISO, toISO). */
  countBillableBetween(shopId: string, fromISO: string, toISO: string): Promise<number>;
  /** Total orders ever placed at the shop (all statuses) — for billing thresholds. */
  countByShop(shopId: string): Promise<number>;
  /**
   * Customer order stats for new-member limits: `open` = pending/preparing/ready
   * (not cancelled), `finished` = completed or paid.
   */
  customerOrderStats(
    shopId: string,
    customerId: string,
  ): Promise<{ open: number; finished: number }>;
  /** Assign/reassign a rider (sets deliveryStatus=assigned, commission snapshot). */
  assignRider(
    shopId: string,
    id: string,
    riderId: string,
    commissionSatang: number,
  ): Promise<OrderWithItems>;
  /** Advance delivery status (stamps pickedUpAt/deliveredAt). */
  setDeliveryStatus(
    shopId: string,
    id: string,
    status: DeliveryStatus,
  ): Promise<OrderWithItems>;
  /** Rider confirms COD cash collected. */
  markCodCollected(shopId: string, id: string): Promise<OrderWithItems>;
  /** Open job count (assigned/picked_up, not cancelled) per rider id. */
  openJobCountsByRider(shopId: string): Promise<Record<string, number>>;
  /** Open jobs (assigned/picked_up, not cancelled) of these shop memberships, oldest first. */
  listRiderActive(memberships: RiderJobScope[]): Promise<OrderWithItems[]>;
  /** Delivered orders of these shop memberships since an ISO instant, newest first. */
  listRiderDeliveredSince(
    memberships: RiderJobScope[],
    sinceISO: string,
  ): Promise<OrderWithItems[]>;
}

/** One shop membership of a rider: orders are matched on BOTH shop and rider id. */
export interface RiderJobScope {
  shopId: string;
  riderId: string;
}
