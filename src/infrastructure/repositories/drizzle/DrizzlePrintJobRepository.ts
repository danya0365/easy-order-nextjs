import "server-only";

import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/src/infrastructure/db/client";
import type {
  PrintFile,
  PrintJob,
  PrintJobStatus,
  PrintJobWithFiles,
} from "@/src/domain/entities";
import type {
  CreatePrintJobInput,
  IPrintJobRepository,
} from "@/src/application/repositories/IPrintJobRepository";

type Row = typeof schema.printJobs.$inferSelect;
type FileRow = typeof schema.printFiles.$inferSelect;

function toJob(r: Row): PrintJob {
  return {
    id: r.id,
    shopId: r.shopId,
    customerId: r.customerId ?? null,
    code: r.code,
    customerName: r.customerName,
    customerPhone: r.customerPhone ?? null,
    copies: r.copies,
    colorMode: r.colorMode,
    paperSize: r.paperSize,
    sided: r.sided,
    note: r.note ?? null,
    status: r.status,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function toFile(r: FileRow): PrintFile {
  return {
    id: r.id,
    jobId: r.jobId,
    shopId: r.shopId,
    storageKey: r.storageKey,
    fileName: r.fileName,
    sizeBytes: r.sizeBytes,
    contentType: r.contentType,
    createdAt: r.createdAt,
  };
}

async function attachFiles(rows: Row[]): Promise<PrintJobWithFiles[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const files = await db
    .select()
    .from(schema.printFiles)
    .where(inArray(schema.printFiles.jobId, ids));
  const byJob = new Map<string, PrintFile[]>();
  for (const f of files) {
    const mapped = toFile(f);
    const list = byJob.get(mapped.jobId) ?? [];
    list.push(mapped);
    byJob.set(mapped.jobId, list);
  }
  return rows.map((r) => ({
    ...toJob(r),
    files: byJob.get(r.id) ?? [],
  }));
}

export class DrizzlePrintJobRepository implements IPrintJobRepository {
  async create(input: CreatePrintJobInput): Promise<PrintJob> {
    const [r] = await db
      .insert(schema.printJobs)
      .values({
        shopId: input.shopId,
        customerId: input.customerId,
        code: input.code,
        customerName: input.customerName,
        customerPhone: input.customerPhone ?? null,
        copies: input.copies,
        colorMode: input.colorMode,
        paperSize: input.paperSize,
        sided: input.sided,
        note: input.note ?? null,
      })
      .returning();
    return toJob(r);
  }

  async findById(id: string): Promise<PrintJob | null> {
    const r = await db.query.printJobs.findFirst({
      where: eq(schema.printJobs.id, id),
    });
    return r ? toJob(r) : null;
  }

  async findByCodeWithFiles(
    code: string,
    shopId?: string,
  ): Promise<PrintJobWithFiles | null> {
    const where = shopId
      ? and(eq(schema.printJobs.code, code), eq(schema.printJobs.shopId, shopId))
      : eq(schema.printJobs.code, code);
    const r = await db.query.printJobs.findFirst({ where });
    if (!r) return null;
    const [job] = await attachFiles([r]);
    return job ?? null;
  }

  async findByIdWithFiles(id: string): Promise<PrintJobWithFiles | null> {
    const r = await db.query.printJobs.findFirst({
      where: eq(schema.printJobs.id, id),
    });
    if (!r) return null;
    const [job] = await attachFiles([r]);
    return job ?? null;
  }

  async listByShopWithFiles(shopId: string): Promise<PrintJobWithFiles[]> {
    const rows = await db
      .select()
      .from(schema.printJobs)
      .where(eq(schema.printJobs.shopId, shopId))
      .orderBy(desc(schema.printJobs.createdAt));
    return attachFiles(rows);
  }

  async listByCustomerWithFiles(
    shopId: string,
    customerId: string,
  ): Promise<PrintJobWithFiles[]> {
    const rows = await db
      .select()
      .from(schema.printJobs)
      .where(
        and(
          eq(schema.printJobs.shopId, shopId),
          eq(schema.printJobs.customerId, customerId),
        ),
      )
      .orderBy(desc(schema.printJobs.createdAt));
    return attachFiles(rows);
  }

  async updateStatus(id: string, status: PrintJobStatus): Promise<PrintJob> {
    const [r] = await db
      .update(schema.printJobs)
      .set({ status, updatedAt: new Date().toISOString() })
      .where(eq(schema.printJobs.id, id))
      .returning();
    if (!r) throw new Error("ไม่พบงานพิมพ์");
    return toJob(r);
  }
}
