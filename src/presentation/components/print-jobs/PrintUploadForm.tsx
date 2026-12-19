"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { FileUp, Plus, Trash2 } from "lucide-react";

import {
  createPrintJobAction,
  requestPrintUploadUrlsAction,
} from "@/src/presentation/actions/print-actions";
import { Button } from "@/src/presentation/components/ui/Button";
import { Input } from "@/src/presentation/components/ui/Input";
import { Textarea } from "@/src/presentation/components/ui/Textarea";
import { FormField } from "@/src/presentation/components/ui/FormField";
import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { useToast } from "@/src/presentation/components/ui/Toast";
import { cn } from "@/src/presentation/components/ui/cn";

const MAX_FILES = 20;
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const ACCEPT =
  ".pdf,.png,.jpg,.jpeg,.webp,.heic,.doc,.docx,.xls,.xlsx,.ppt,.pptx,application/pdf,image/png,image/jpeg,image/webp,image/heic,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation";

type ColorMode = "color" | "bw";
type PaperSize = "A4" | "A3" | "A5" | "letter";
type Sided = "single" | "double";

const chipBase =
  "rounded-full border px-3.5 py-1.5 text-sm font-medium transition disabled:opacity-60";

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function PrintUploadForm({
  slug,
  defaultName,
  defaultPhone,
}: {
  slug: string;
  defaultName: string;
  defaultPhone: string;
}) {
  const t = useTranslations("print");
  const toast = useToast();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [files, setFiles] = useState<File[]>([]);
  const [customerName, setCustomerName] = useState(defaultName);
  const [customerPhone, setCustomerPhone] = useState(defaultPhone);
  const [copies, setCopies] = useState(1);
  const [colorMode, setColorMode] = useState<ColorMode>("bw");
  const [paperSize, setPaperSize] = useState<PaperSize>("A4");
  const [sided, setSided] = useState<Sided>("single");
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successCode, setSuccessCode] = useState<string | null>(null);

  function addFiles(list: FileList | null) {
    if (!list) return;
    setError(null);
    const incoming = Array.from(list);
    for (const f of incoming) {
      if (f.size > MAX_FILE_BYTES) {
        setError(t("errors.file_size"));
        continue;
      }
      setFiles((prev) => {
        if (prev.length >= MAX_FILES) return prev;
        return [...prev, f];
      });
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function removeFile(index: number) {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessCode(null);
    if (files.length === 0) {
      setError(t("selectFilesFirst"));
      return;
    }
    setPending(true);
    try {
      // 1) Ask the server for upload targets (validates member + file specs).
      const req = await requestPrintUploadUrlsAction({
        slug,
        files: files.map((f) => ({
          fileName: f.name,
          contentType: f.type || "application/octet-stream",
          sizeBytes: f.size,
        })),
      });
      if (req.error || !req.targets) {
        throw new Error(req.error ?? t("errors.invalid_input"));
      }

      // 2) PUT files directly to storage (presigned or fallback route).
      const total = req.targets.length;
      for (let i = 0; i < total; i++) {
        setProgress(t("uploading", { done: i + 1, total }));
        const target = req.targets[i];
        const file = files[i];
        const res = await fetch(target.uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": target.contentType },
          body: file,
        });
        if (!res.ok) {
          throw new Error(t("errors.invalid_input"));
        }
      }

      // 3) Create the job with the verified storage keys.
      setProgress(t("creating"));
      const created = await createPrintJobAction({
        slug,
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.trim() || undefined,
        copies,
        colorMode,
        paperSize,
        sided,
        note: note.trim() || undefined,
        files: req.targets.map((target, i) => ({
          storageKey: target.storageKey,
          fileName: target.fileName,
          sizeBytes: files[i].size,
          contentType: target.contentType,
        })),
      });
      if (created.error || !created.code) {
        throw new Error(created.error ?? t("errors.invalid_input"));
      }
      setSuccessCode(created.code);
      setFiles([]);
      toast.success(t("successTitle"));
      router.refresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : t("errors.invalid_input");
      setError(message);
      toast.error(message);
    } finally {
      setPending(false);
      setProgress(null);
    }
  }

  if (successCode) {
    return (
      <Card>
        <CardHeader title={t("successTitle")} />
        <p className="text-sm text-foreground">
          {t("successDesc", { code: successCode })}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link
            href={`/s/${slug}/print/jobs`}
            className="inline-flex items-center justify-center rounded-full bg-brand-500 px-4 py-2.5 text-sm font-medium text-on-brand transition hover:bg-brand-600"
          >
            {t("viewJobs")}
          </Link>
          <Button variant="outline" onClick={() => setSuccessCode(null)}>
            <Plus className="size-4" />
            {t("anotherJob")}
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Card>
        <CardHeader title={t("uploadTitle")} subtitle={t("uploadHint")} />
        <input
          ref={fileInputRef}
          id="print-files"
          type="file"
          multiple
          accept={ACCEPT}
          className="sr-only"
          onChange={(e) => addFiles(e.target.files)}
          disabled={pending}
        />
        <label
          htmlFor="print-files"
          className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted-surface/40 px-4 py-6 text-center text-sm text-muted transition hover:border-brand-400 hover:text-foreground"
        >
          <FileUp className="size-7 text-brand-500" />
          <span className="font-medium text-foreground">{t("chooseFiles")}</span>
          <span className="text-xs">{t("uploadHint")}</span>
        </label>

        {files.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{t("emptyFiles")}</p>
        ) : (
          <>
            <p className="mt-3 text-sm font-medium text-foreground">
              {t("filesSelected", { count: files.length })}
            </p>
            <ul className="mt-2 flex flex-col divide-y divide-border">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate text-foreground">{f.name}</span>
                  <span className="shrink-0 text-xs text-muted">{formatSize(f.size)}</span>
                  <button
                    type="button"
                    onClick={() => removeFile(i)}
                    disabled={pending}
                    aria-label={`${t("removeFile")} ${f.name}`}
                    className="shrink-0 rounded-full p-1.5 text-muted transition hover:bg-muted-surface hover:text-error"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      <Card>
        <CardHeader title={t("specsTitle")} />
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label={t("nameLabel")} htmlFor="print-customer-name">
              <Input
                id="print-customer-name"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                maxLength={80}
                required
                disabled={pending}
              />
            </FormField>
            <FormField label={t("phoneLabel")} htmlFor="print-customer-phone">
              <Input
                id="print-customer-phone"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                maxLength={30}
                inputMode="tel"
                disabled={pending}
              />
            </FormField>
          </div>

          <FormField label={t("copiesLabel")} htmlFor="print-copies" hint={t("copiesHint")}>
            <Input
              id="print-copies"
              type="number"
              min={1}
              max={999}
              value={copies}
              onChange={(e) => setCopies(Math.max(1, Math.min(999, Number(e.target.value) || 1)))}
              disabled={pending}
              className="w-28"
            />
          </FormField>

          <div>
            <p className="mb-1.5 text-sm font-medium text-foreground">{t("colorLabel")}</p>
            <div className="flex flex-wrap gap-2">
              {([
                ["bw", t("bw")],
                ["color", t("color")],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={colorMode === value}
                  onClick={() => setColorMode(value)}
                  disabled={pending}
                  className={cn(
                    chipBase,
                    colorMode === value
                      ? "border-brand-500 bg-brand-500 text-on-brand"
                      : "border-border bg-card text-foreground hover:border-brand-300",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-sm font-medium text-foreground">{t("paperLabel")}</p>
            <div className="flex flex-wrap gap-2">
              {(["A4", "A3", "A5", "letter"] as const).map((size) => (
                <button
                  key={size}
                  type="button"
                  aria-pressed={paperSize === size}
                  onClick={() => setPaperSize(size)}
                  disabled={pending}
                  className={cn(
                    chipBase,
                    paperSize === size
                      ? "border-brand-500 bg-brand-500 text-on-brand"
                      : "border-border bg-card text-foreground hover:border-brand-300",
                  )}
                >
                  {size}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-sm font-medium text-foreground">{t("sidedLabel")}</p>
            <div className="flex flex-wrap gap-2">
              {([
                ["single", t("single")],
                ["double", t("double")],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={sided === value}
                  onClick={() => setSided(value)}
                  disabled={pending}
                  className={cn(
                    chipBase,
                    sided === value
                      ? "border-brand-500 bg-brand-500 text-on-brand"
                      : "border-border bg-card text-foreground hover:border-brand-300",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <FormField label={t("noteLabel")} htmlFor="print-note">
            <Textarea
              id="print-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={300}
              rows={2}
              placeholder={t("notePlaceholder")}
              disabled={pending}
            />
          </FormField>
        </div>
      </Card>

      {error && (
        <p role="alert" className="rounded-xl bg-error-surface px-4 py-3 text-sm text-error">
          {error}
        </p>
      )}

      <Button type="submit" size="lg" fullWidth loading={pending} disabled={files.length === 0}>
        {progress ?? t("submit")}
      </Button>
    </form>
  );
}
