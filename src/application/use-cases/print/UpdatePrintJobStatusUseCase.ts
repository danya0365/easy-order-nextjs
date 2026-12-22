import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IPrintJobRepository } from "@/src/application/repositories/IPrintJobRepository";
import type { PrintJob, PrintJobStatus } from "@/src/domain/entities";
import { canTransition } from "@/src/domain/services/print-job";
import { isPrintEffective } from "@/src/domain/services/print-gates";
import { PrintServiceError } from "./print-member";

const STATUSES: readonly PrintJobStatus[] = [
  "received",
  "printing",
  "ready",
  "completed",
  "cancelled",
];

export interface UpdatePrintJobStatusInput {
  jobId: string;
  shopId: string;
  status: PrintJobStatus;
}

/** Change a job's status — tenant-scoped + enforces the state machine. */
export class UpdatePrintJobStatusUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly jobs: IPrintJobRepository,
  ) {}

  async execute(input: UpdatePrintJobStatusInput): Promise<PrintJob> {
    if (!STATUSES.includes(input.status)) {
      throw new PrintServiceError("invalid_input");
    }
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new PrintServiceError("not_found");
    if (!isPrintEffective(shop)) throw new PrintServiceError("print_disabled");

    const job = await this.jobs.findById(input.jobId);
    if (!job) throw new PrintServiceError("not_found");
    if (job.shopId !== input.shopId) throw new PrintServiceError("forbidden");
    if (!canTransition(job.status, input.status)) {
      throw new PrintServiceError("invalid_transition");
    }
    // Pay-before-print: a job can only enter printing once it is paid.
    if (input.status === "printing" && job.paymentStatus !== "paid") {
      throw new PrintServiceError("unpaid");
    }
    return this.jobs.updateStatus(job.id, input.status);
  }
}
