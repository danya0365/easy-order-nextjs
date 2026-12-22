import type {
  OrderPayment,
  OrderPaymentTenderMethod,
  OrderRefund,
} from "@/src/domain/entities";

export interface CreateOrderPaymentInput {
  shopId: string;
  orderId: string;
  method: OrderPaymentTenderMethod;
  amountSatang: number;
  shiftId?: string | null;
  reference?: string | null;
  performedBy?: string | null;
  idempotencyKey: string;
  createdAt?: string;
}

export interface CreateOrderRefundInput {
  shopId: string;
  orderId: string;
  amountSatang: number;
  reason: string;
  method: OrderPaymentTenderMethod;
  shiftId?: string | null;
  performedBy?: string | null;
  createdAt?: string;
}

export interface IOrderPaymentRepository {
  /** Insert a tender row; returns null on an idempotency-key conflict. */
  createPayment(input: CreateOrderPaymentInput): Promise<OrderPayment | null>;
  findPaymentByIdempotencyKey(
    shopId: string,
    idempotencyKey: string,
  ): Promise<OrderPayment | null>;
  /** All rows (including voided) for an order, oldest first — receipt view. */
  listPaymentsByOrder(shopId: string, orderId: string): Promise<OrderPayment[]>;
  /** Non-voided rows for an order, oldest first. */
  listActivePaymentsByOrder(
    shopId: string,
    orderId: string,
  ): Promise<OrderPayment[]>;
  sumActivePaymentsByOrder(shopId: string, orderId: string): Promise<number>;
  /** Non-voided cash payments collected in a shift. */
  sumCashByShift(shopId: string, shiftId: string): Promise<number>;
  voidPayment(
    shopId: string,
    id: string,
    input: { voidedBy?: string | null; voidReason: string; voidedAt?: string },
  ): Promise<OrderPayment | null>;
  /** All non-voided payments created in [fromISO, toISO), oldest first. */
  listPaymentsBetween(
    shopId: string,
    fromISO: string,
    toISO: string,
  ): Promise<OrderPayment[]>;

  createRefund(input: CreateOrderRefundInput): Promise<OrderRefund>;
  listRefundsByOrder(shopId: string, orderId: string): Promise<OrderRefund[]>;
  sumRefundsByOrder(shopId: string, orderId: string): Promise<number>;
  listRefundsBetween(
    shopId: string,
    fromISO: string,
    toISO: string,
  ): Promise<OrderRefund[]>;
  sumCashRefundsByShift(shopId: string, shiftId: string): Promise<number>;
}
