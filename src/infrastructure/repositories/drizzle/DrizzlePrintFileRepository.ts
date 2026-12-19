import "server-only";

import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/src/infrastructure/db/client";
import type { PrintFile } from "@/src/domain/entities";
import type {
  CreatePrintFileInput,
  IPrintFileRepository,
} from "@/src/application/repositories/IPrintFileRepository";

type Row = typeof schema.printFiles.$inferSelect;

function toFile(r: Row): PrintFile {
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

export class DrizzlePrintFileRepository implements IPrintFileRepository {
  async createMany(files: CreatePrintFileInput[]): Promise<PrintFile[]> {
    if (files.length === 0) return [];
    const rows = await db.insert(schema.printFiles).values(files).returning();
    return rows.map(toFile);
  }

  async findById(id: string): Promise<PrintFile | null> {
    const r = await db.query.printFiles.findFirst({
      where: eq(schema.printFiles.id, id),
    });
    return r ? toFile(r) : null;
  }

  async listByJobId(jobId: string): Promise<PrintFile[]> {
    const rows = await db
      .select()
      .from(schema.printFiles)
      .where(eq(schema.printFiles.jobId, jobId))
      .orderBy(asc(schema.printFiles.createdAt));
    return rows.map(toFile);
  }

  async listAllStorageKeys(): Promise<string[]> {
    const rows = await db
      .select({ key: schema.printFiles.storageKey })
      .from(schema.printFiles);
    return rows.map((r) => r.key);
  }
}
