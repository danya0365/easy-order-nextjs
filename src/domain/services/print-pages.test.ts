import { test } from "node:test";
import assert from "node:assert/strict";

import {
  estimatePagesForFile,
  estimatePdfPageCount,
  isImagePrintContentType,
  isPdfPrintContentType,
  summarizePrintPageEstimates,
} from "./print-pages";

const enc = (s: string) => new TextEncoder().encode(s);

test("counts /Type /Page objects but not /Type /Pages", () => {
  const pdf = enc(
    "%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n" +
      "2 0 obj << /Type /Pages /Count 3 /Kids [3 0 R 4 0 R 5 0 R] >> endobj\n" +
      "3 0 obj << /Type /Page /Parent 2 0 R >> endobj\n" +
      "4 0 obj << /Type /Page /Parent 2 0 R >> endobj\n" +
      "5 0 obj << /Type /Page /Parent 2 0 R >> endobj\n%%EOF",
  );
  assert.equal(estimatePdfPageCount(pdf), 3);
});

test("falls back to largest /Count in the page tree", () => {
  const pdf = enc("%PDF-1.5\n2 0 obj << /Type /Pages /Count 12 >> endobj");
  assert.equal(estimatePdfPageCount(pdf), 12);
});

test("empty or unreadable PDF returns 0", () => {
  assert.equal(estimatePdfPageCount(new Uint8Array()), 0);
  assert.equal(estimatePdfPageCount(enc("not a pdf")), 0);
});

test("content type classification + per-file estimates", () => {
  assert.equal(isImagePrintContentType("image/png"), true);
  assert.equal(isImagePrintContentType("image/jpeg; charset=binary"), true);
  assert.equal(isImagePrintContentType("application/pdf"), false);
  assert.equal(isPdfPrintContentType("application/pdf"), true);
  assert.equal(isPdfPrintContentType("IMAGE/PNG"), false);

  assert.equal(estimatePagesForFile("image/webp"), 1);
  assert.equal(estimatePagesForFile("application/pdf", enc("%PDF-1.4 /Type /Page /Type /Page")), 2);
  assert.equal(estimatePagesForFile("application/pdf", null), null);
  assert.equal(estimatePagesForFile("application/pdf", enc("garbage")), null);
  assert.equal(estimatePagesForFile("application/msword"), null);
});

test("summarize flags manual entry when any file is unknown", () => {
  const known = summarizePrintPageEstimates([
    { pages: 3, source: "pdf" },
    { pages: 1, source: "image" },
  ]);
  assert.equal(known.pageCount, 4);
  assert.equal(known.manualRequired, false);
  assert.equal(known.unknownFiles, 0);

  const unknown = summarizePrintPageEstimates([
    { pages: 2, source: "pdf" },
    { pages: null, source: "unknown" },
  ]);
  assert.equal(unknown.pageCount, 2);
  assert.equal(unknown.manualRequired, true);
  assert.equal(unknown.unknownFiles, 1);

  const none = summarizePrintPageEstimates([{ pages: null, source: "unknown" }]);
  assert.equal(none.pageCount, 0);
  assert.equal(none.manualRequired, true);
});
