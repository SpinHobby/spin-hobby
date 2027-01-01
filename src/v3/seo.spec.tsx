import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useDocumentHead, type DocumentHead } from "./seo";

/** A page as the build wrote it: the shop's own block, and the block of the page at this address. */
function prebuilt(path: string) {
  for (const [type, mark] of [
    ["OnlineStore", null],
    ["Product", path],
  ]) {
    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.textContent = JSON.stringify({ "@type": type, name: "as built" });
    if (mark) Object.assign(script.dataset, { seo: "jsonld-static", path: mark });
    document.head.append(script);
  }
}
const blocks = () =>
  [...document.head.querySelectorAll('script[type="application/ld+json"]')].map((s) => {
    const { "@type": type, name } = JSON.parse(s.textContent ?? "{}") as { "@type": string; name: string };
    return `${type}: ${name}`;
  });
const head = (more: Partial<DocumentHead>) =>
  renderHook((props: Partial<DocumentHead>) => useDocumentHead({ title: "t", description: "d", path: "/product/a/rem", ...props }), {
    initialProps: more,
  });

beforeEach(() => prebuilt("/product/a/rem"));
afterEach(() => {
  cleanup();
  document.head.innerHTML = "";
});

describe("a prebuilt page's data block", () => {
  it("gives way to the page's own, which describes the product as it is now", () => {
    head({ jsonLd: { "@type": "Product", name: "fresh" } });
    expect(blocks()).toEqual(["OnlineStore: as built", "Product: fresh"]);
  });

  it("stays while its page has none of its own yet, in whatever case or with an end slash the address was typed", () => {
    const { rerender } = head({ jsonLd: null });
    rerender({ jsonLd: null, path: "/product/A/Rem/" });
    expect(blocks()).toEqual(["OnlineStore: as built", "Product: as built"]);
  });

  it("goes when another page is shown", () => {
    const { rerender } = head({ jsonLd: null });
    rerender({ jsonLd: null, path: "/product/b/miku" });
    expect(blocks()).toEqual(["OnlineStore: as built"]);
  });

  it("is left alone by a page that does not own the head", () => {
    head({ enabled: false, path: "/", jsonLd: { "@type": "Product", name: "other" } });
    expect(blocks()).toEqual(["OnlineStore: as built", "Product: as built"]);
  });
});
