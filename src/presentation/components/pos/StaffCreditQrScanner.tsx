"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Camera, CameraOff, QrCode, Search } from "lucide-react";

import { Button } from "@/src/presentation/components/ui/Button";
import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { FormField } from "@/src/presentation/components/ui/FormField";
import { Input } from "@/src/presentation/components/ui/Input";
import { useToast } from "@/src/presentation/components/ui/Toast";

type Scanner = {
  start: () => Promise<void>;
  stop: () => void;
  destroy: () => void;
};

/**
 * Counter QR scan form for credit collection: opens the device camera with
 * qr-scanner (lazy-loaded), or accepts a pasted/typed customer code. The
 * decoded value is passed as `?code=` and resolved server-side by the shop's
 * tenant-scoped lookup; the client never fetches customer data itself.
 */
export function StaffCreditQrScanner() {
  const t = useTranslations("tabs");
  const toast = useToast();
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scannerRef = useRef<Scanner | null>(null);
  const decodedRef = useRef(false);
  const [value, setValue] = useState("");
  const [scanning, setScanning] = useState(false);

  function openCode(raw: string) {
    const code = raw.trim();
    if (!code) return;
    router.push(`/staff/collect?code=${encodeURIComponent(code)}`);
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    openCode(value);
  }

  useEffect(() => {
    if (!scanning) return;
    let cancelled = false;
    decodedRef.current = false;

    (async () => {
      try {
        const QrScanner = (await import("qr-scanner")).default;
        if (cancelled || !videoRef.current) return;
        const hasCamera = await QrScanner.hasCamera();
        if (cancelled) return;
        if (!hasCamera) {
          setScanning(false);
          toast.error(t("staffCollectScanNoCamera"));
          return;
        }
        const scanner = new QrScanner(
          videoRef.current,
          (result) => {
            if (decodedRef.current) return;
            decodedRef.current = true;
            scanner.stop();
            openCode(result.data);
          },
          {
            returnDetailedScanResult: true,
            maxScansPerSecond: 8,
            highlightScanRegion: true,
          },
        );
        scannerRef.current = scanner;
        await scanner.start();
      } catch {
        if (cancelled) return;
        setScanning(false);
        toast.error(t("staffCollectScanCameraError"));
      }
    })();

    return () => {
      cancelled = true;
      scannerRef.current?.stop();
      scannerRef.current?.destroy();
      scannerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- toast/router stable; restart only when toggled
  }, [scanning]);

  return (
    <Card>
      <CardHeader
        title={
          <span className="inline-flex items-center gap-2">
            <QrCode className="size-5" />
            {t("staffCollectScanTitle")}
          </span>
        }
        subtitle={t("staffCollectScanDesc")}
      />
      <div className="flex flex-col gap-3">
        {scanning && (
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <video
              ref={videoRef}
              muted
              playsInline
              className="aspect-square w-full object-cover"
            />
          </div>
        )}
        <Button
          type="button"
          variant={scanning ? "outline" : "primary"}
          size="lg"
          onClick={() => setScanning((s) => !s)}
          className="w-full sm:w-auto"
        >
          {scanning ? (
            <CameraOff className="size-4" />
          ) : (
            <Camera className="size-4" />
          )}
          {scanning ? t("staffCollectScanStop") : t("staffCollectScanStart")}
        </Button>

        <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <FormField
            label={t("staffCollectScanInputLabel")}
            htmlFor="staff-collect-code"
          >
            <Input
              id="staff-collect-code"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={t("staffCollectScanPlaceholder")}
              autoComplete="off"
              inputMode="text"
            />
          </FormField>
          <Button type="submit" variant="outline" disabled={!value.trim()}>
            <Search className="size-4" />
            {t("staffCollectScanSubmit")}
          </Button>
        </form>
      </div>
    </Card>
  );
}
