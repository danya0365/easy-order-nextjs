import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { FocusShell } from "./FocusShell";

test("FocusShell: explicit back link, title/subtitle, content only (no nav chrome)", () => {
  const html = renderToStaticMarkup(
    FocusShell({
      backHref: "/staff/pos",
      backLabel: "กลับหน้าขาย",
      title: "เปิดออเดอร์ให้ลูกค้า",
      subtitle: "พนักงาน",
      children: createElement("p", null, "เนื้อหา"),
    }),
  );
  assert.match(html, /data-testid="focus-shell"/);
  assert.match(html, /data-testid="focus-back-link"/);
  assert.match(html, /href="\/staff\/pos"/);
  assert.match(html, /กลับหน้าขาย/);
  assert.match(html, /เปิดออเดอร์ให้ลูกค้า/);
  assert.match(html, /พนักงาน/);
  assert.match(html, /เนื้อหา/);
  // No global shell chrome (tab bar / nav / logout) leaks into the focus shell.
  assert.doesNotMatch(html, /<nav/);
  assert.doesNotMatch(html, /ออกจากระบบ/);
  assert.doesNotMatch(html, /easyorder|@/i);
});
