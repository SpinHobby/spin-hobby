/**
 * The QR code to the shop's website, for the booth: on price tags (labelSheet.ts), on the printable sign and as a plain picture. The
 * files in public/QR are drawn from this address by scripts/make-qr.mjs: run `npm run qr` after changing it.
 *
 * The campaign tag shows booth visits as a line of their own under Admin > Dashboard > Where sales come from > Campaign. A printed code can
 * never be changed, so its address has to keep working.
 */
export const SITE_QR = {
  url: "https://spinhobby.com/?utm_source=con&utm_campaign=booth",
  picture: "/QR/qrcode.svg",
  sign: "/QR/booth-sign.svg",
  /** Squares along one side of the picture, the blank border a scanner needs (4 on each side) included. */
  modules: 41,
};
