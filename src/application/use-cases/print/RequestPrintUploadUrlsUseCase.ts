import { nanoid } from "nanoid";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { ICustomerDeviceRepository } from "@/src/application/repositories/ICustomerDeviceRepository";
import type { ISlipStorage } from "@/src/application/services/ISlipStorage";
import {
  PRINT_MAX_FILES,
  PRINT_MAX_FILE_BYTES,
  isAllowedPrintContentType,
  printFileKey,
} from "@/src/application/services/print-media";
import { PrintServiceError, resolvePrintMember } from "./print-member";

export interface RequestedPrintFile {
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

export interface PrintUploadTarget {
  storageKey: string;
  uploadUrl: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

/**
 * Issue upload targets for a bound member: presigned PUT when the storage
 * backend supports it, otherwise the auth-gated fallback upload route.
 */
export class RequestPrintUploadUrlsUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly devices: ICustomerDeviceRepository,
    private readonly storage: ISlipStorage,
  ) {}

  async execute(input: {
    slug: string;
    memberToken: string | null;
    files: RequestedPrintFile[];
  }): Promise<PrintUploadTarget[]> {
    const { shop, customer } = await resolvePrintMember(
      this.shops,
      this.devices,
      input.slug,
      input.memberToken,
    );

    if (!Array.isArray(input.files) || input.files.length === 0) {
      throw new PrintServiceError("invalid_files");
    }
    if (input.files.length > PRINT_MAX_FILES) {
      throw new PrintServiceError("too_many_files");
    }

    const batch = nanoid(12);
    return Promise.all(
      input.files.map(async (f, i) => {
        const fileName = f.fileName.trim();
        if (!fileName) throw new PrintServiceError("invalid_input");
        const contentType = f.contentType.trim().toLowerCase();
        if (!isAllowedPrintContentType(contentType)) {
          throw new PrintServiceError("file_type");
        }
        if (
          !Number.isFinite(f.sizeBytes) ||
          f.sizeBytes <= 0 ||
          f.sizeBytes > PRINT_MAX_FILE_BYTES
        ) {
          throw new PrintServiceError("file_size");
        }
        const storageKey = printFileKey({
          shopId: shop.id,
          customerId: customer.id,
          batch,
          index: i,
          fileName,
        });
        const presigned = this.storage.createUploadUrl
          ? await this.storage.createUploadUrl(storageKey, contentType)
          : null;
        const uploadUrl =
          presigned ??
          `/api/print-upload/${storageKey
            .split("/")
            .map(encodeURIComponent)
            .join("/")}`;
        return {
          storageKey,
          uploadUrl,
          fileName,
          contentType,
          sizeBytes: f.sizeBytes,
        };
      }),
    );
  }
}
