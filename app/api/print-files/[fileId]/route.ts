import { container } from "@/src/infrastructure/di/container";
import { getSession } from "@/src/infrastructure/auth/session";
import { getAllMemberTokens } from "@/src/infrastructure/auth/member";
import { GetPrintFileUseCase } from "@/src/application/use-cases/print/GetPrintFileUseCase";

/**
 * Auth-gated download of a print file. Allowed for platform admins, staff of
 * the owning shop, or the customer who owns the job (via member device cookie).
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ fileId: string }> },
) {
  const { fileId } = await params;
  try {
    const user = await getSession();
    const memberTokens = user ? [] : await getAllMemberTokens();
    const file = await new GetPrintFileUseCase(
      container.printFileRepository,
      container.printJobRepository,
      container.customerDeviceRepository,
    ).execute(fileId, {
      user: user ? { role: user.role, shopId: user.shopId } : null,
      memberTokens,
    });

    const stored = await container.slipStorage.read(file.storageKey);
    if (!stored) return new Response("Not found", { status: 404 });

    const download = new URL(request.url).searchParams.has("download");
    const headers: Record<string, string> = {
      "Content-Type": file.contentType || stored.contentType,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    };
    if (download) {
      headers["Content-Disposition"] =
        `attachment; filename="${encodeURIComponent(file.fileName)}"`;
    }
    return new Response(Buffer.from(stored.bytes), { headers });
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "forbidden") return new Response("Forbidden", { status: 403 });
    if (code === "not_found") return new Response("Not found", { status: 404 });
    return new Response("Internal error", { status: 500 });
  }
}
