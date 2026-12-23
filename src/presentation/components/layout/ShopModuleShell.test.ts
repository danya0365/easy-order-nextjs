import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ShopModuleShell } from "./ShopModuleShell";

test("ShopModuleShell: full-height app shell with back link, nav and children", () => {
  const html = renderToStaticMarkup(
    ShopModuleShell({
      backHref: "/shop",
      backLabel: "กลับเมนูร้าน",
      title: "ให้เช่า (PS5)",
      subtitle: "โมดูลให้เช่า",
      nav: createElement("nav", { "data-testid": "fake-module-nav" }, "เมนู"),
      children: createElement("p", null, "เนื้อหาโมดูล"),
    }),
  );
  assert.match(html, /data-testid="shop-module-shell"/);
  assert.match(html, /data-shop-module-fill="true"/);
  assert.match(html, /data-testid="module-back-link"/);
  assert.match(html, /href="\/shop"/);
  assert.match(html, /กลับเมนูร้าน/);
  assert.match(html, /ให้เช่า \(PS5\)/);
  assert.match(html, /data-testid="fake-module-nav"/);
  assert.match(html, /เนื้อหาโมดูล/);
});
