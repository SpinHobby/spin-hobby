/**
 * The official Spin Hobby mascot art. Web-sized copies of the originals in github.com/SpinHobby/official-assets (see
 * public/assets/mascot/README.md). Only official, artist-drawn art goes here: never generated pictures.
 */
export const MASCOTS = {
  /** The chibi used across the shop (hero, welcome, logo). */
  chibi: "/assets/transparent%20mascot%20chibi%20rotated.png",
  /** The full-body mascot (About page). Has its own pink card background. */
  full: "/assets/mascot/mascot-full.png",
  /** The mascot reaching a hand out, by frui2par10r: invitations (welcome email). Cut out from its white background. */
  wave: "/assets/mascot/mascot-wave.png",
  /** Aidi's chibi peeking from behind a clover: empty states (no results, empty cart). */
  clover: "/assets/mascot/clover.png",
  /** The clover saying "Good Luck!". */
  goodLuck: "/assets/mascot/clover-good-luck.png",
  /** The clover saying "Thank You!": order confirmed. */
  thankYou: "/assets/mascot/clover-thank-you.png",
  /** A hand-drawn sparkle, 42x64: the free-shipping cheer in the cart (the bigger of the two). */
  sparkle: "/assets/mascot/sparkle.png",
  /** A smaller, thinner hand-drawn sparkle, 47x64: the free-shipping cheer (two of them beside the bigger one). */
  sparkleSmall: "/assets/mascot/sparkle-small.png",
  /** A hand-drawn pink heart, 63x64: leaves the wishlist heart when a piece is saved. */
  heartPink: "/assets/mascot/heart-pink.png",
  /** A hand-drawn red heart, 64x61: leaves the wishlist heart together with the pink one. */
  heartRed: "/assets/mascot/heart-red.png",
} as const;

/** The two hand-drawn hearts that leave a heart just turned on (passed to markJustOn). */
export const HEART_ART = { pink: MASCOTS.heartPink, red: MASCOTS.heartRed };
