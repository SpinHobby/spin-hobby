import { isOn } from "../features";

/** What the shop is, under the logo in both footers (SiteFooter.tsx and the storefront's own). */
export const FOOTER_LINE = `${
  isOn("productsHero") ? "Official anime merch: figures, plushies, cards and more." : "Official anime figures, plushies & more."
} We bring the fun to everyone — since 2022.`;
