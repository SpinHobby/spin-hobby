/**
 * The shop's line icons: one set, one weight, drawn in the colour of the text around them, so a theme recolours them with
 * everything else. They stand where emoji used to (a truck, a lock, a flame): emoji look different on every phone and made the
 * shop read as a template.
 *
 * <ShopIcon name="truck" /> beside words needs no label. Alone in a button, give the button its own aria-label.
 */
import type { ReactNode } from "react";

const PATHS = {
  // a cart with a plus: "add this to the cart" on a product card
  cartAdd: (
    <>
      <path d="M3 4h2.2l2.1 10.2a1.5 1.5 0 0 0 1.5 1.2h7.9a1.5 1.5 0 0 0 1.5-1.2L19.4 9" />
      <circle cx="9.5" cy="19.3" r="1.2" />
      <circle cx="16.8" cy="19.3" r="1.2" />
      <path d="M13 3.2v6M10 6.2h6" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  bell: (
    <>
      <path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5H5z" />
      <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
    </>
  ),
  chat: <path d="M5 5.5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-7.5L7 20v-3.5H5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z" />,
  heart: <path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z" />,
  truck: (
    <>
      <path d="M2.5 6.5h11v9.5h-11zM13.5 9.5h4l3 3.2V16h-7" />
      <circle cx="7" cy="17.5" r="1.8" />
      <circle cx="17" cy="17.5" r="1.8" />
    </>
  ),
  box: (
    <>
      <path d="M3.5 8L12 3.5 20.5 8v8.5L12 21l-8.5-4.5z" />
      <path d="M3.5 8L12 12.5 20.5 8M12 12.5V21M7.7 5.8l8.5 4.5" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="9.5" rx="2" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    </>
  ),
  // a shield with a tick: genuine, licensed goods
  genuine: (
    <>
      <path d="M12 3l7.5 2.8V11c0 4.6-3.1 8.3-7.5 10-4.4-1.7-7.5-5.4-7.5-10V5.8z" />
      <path d="M8.7 11.8l2.4 2.4 4.3-4.6" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" />
      <circle cx="12" cy="10" r="2.3" />
    </>
  ),
  calendar: (
    <>
      <rect x="4" y="5.5" width="16" height="14.5" rx="2" />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  // a rising line: a place in this week's ranking
  trend: <path d="M3.5 17l5.5-5.5 4 4L20.5 8M15.5 8h5v5" />,
  gift: (
    <>
      <path d="M4 11h16v9H4zM3 7.5h18V11H3zM12 7.5V20" />
      <path d="M12 7.5C10.5 4 7 4 7 6s2.5 1.5 5 1.5zM12 7.5C13.5 4 17 4 17 6s-2.5 1.5-5 1.5z" />
    </>
  ),
  // a market stall: our table at a convention
  booth: (
    <>
      <path d="M4 10.5l1.5-5.5h13L20 10.5M4 10.5h16M4 10.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0" />
      <path d="M5.5 13v7h13v-7M10 20v-4.5h4V20" />
    </>
  ),
  arrow: <path d="M5 12h14M13.5 6.5L19 12l-5.5 5.5" />,
  // corners pulled apart: see the whole photo
  expand: <path d="M14.5 4.5h5v5M19.5 4.5l-6 6M9.5 19.5h-5v-5M4.5 19.5l6-6" />,
  // four tiles and nine tiles: the Grid and Compact views of a product list
  grid: <path d="M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z" />,
  gridDense: (
    <path d="M4 4h3.6v3.6H4zM10.2 4h3.6v3.6h-3.6zM16.4 4H20v3.6h-3.6zM4 10.2h3.6v3.6H4zM10.2 10.2h3.6v3.6h-3.6zM16.4 10.2H20v3.6h-3.6zM4 16.4h3.6V20H4zM10.2 16.4h3.6V20h-3.6zM16.4 16.4H20V20h-3.6z" />
  ),
} satisfies Record<string, ReactNode>;

export type ShopIconName = keyof typeof PATHS;

export function ShopIcon({
  name,
  size = 18,
  filled = false,
  className = "",
}: {
  name: ShopIconName;
  /** Width and height in pixels. */
  size?: number;
  /** A solid shape, not an outline (a wished-for heart). */
  filled?: boolean;
  className?: string;
}) {
  return (
    <svg
      className={`sh-icon ${className}`}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
