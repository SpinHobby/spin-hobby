import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useModalFocus } from "../../components/hooks";
import { isOn } from "../../features";
import { isCutout, photo, photoAlt, photoSources } from "../photo";
import { FullPhoto } from "./FullPhoto";

/** The product page's photos enlarged, one at a time, over the whole window. */
export function Lightbox({
  images,
  cutouts,
  alts,
  productId,
  index,
  name,
  onIndex,
  onClose,
}: {
  images: string[];
  cutouts?: string[];
  /** The photos' own alt texts, by address. */
  alts?: Record<string, string>;
  /** The product, for the background its transparent photos show on. */
  productId?: string;
  index: number;
  name: string;
  onIndex: (n: number) => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // opened from one photo and closed on another: the first is hidden by then, so focus goes to the one now showing
  useModalFocus(box, { onClose, fallback: () => document.querySelector<HTMLElement>(".sf-pp__slide.is-active") });
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const keys = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") onIndex(index - 1);
      if (e.key === "ArrowRight") onIndex(index + 1);
    };
    window.addEventListener("keydown", keys);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", keys);
    };
  }, [index, onIndex]);
  const url = images[index];
  const cutout = isCutout({ cutouts }, url);
  const alt = `${photoAlt({ name, alts }, url)}, photo ${index + 1} of ${images.length}`;
  const full = isOn("fullPhoto");
  // drawn at the top of the site's own root, as the 3D view is: inside the sticky photo column the page header covered its Close button
  return createPortal(
    <div
      ref={box}
      className={`sf-lightbox ${full ? "sf-lightbox--full" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={`${name} photos`}
      onClick={onClose}
    >
      {full ? (
        <FullPhoto
          key={`${index}|${url}`}
          url={url}
          alt={alt}
          cutout={cutout}
          productId={productId}
          onSwipe={images.length > 1 ? (by) => onIndex(index + by) : undefined}
          onClose={onClose}
        />
      ) : (
        <img
          {...photo(url, 1600, cutout, productId)}
          // the enlarged photo fills up to the whole window: the copy that is sharp at that size on this screen
          {...photoSources(url, "min(100vw, 100vh)")}
          alt={alt}
          onClick={(e) => e.stopPropagation()}
        />
      )}
      <button data-autofocus type="button" className="sf-lightbox__close" onClick={onClose} aria-label="Close">
        ×
      </button>
      {images.length > 1 && (
        <>
          <button
            type="button"
            className="sf-lightbox__arrow sf-lightbox__arrow--prev"
            onClick={(e) => {
              e.stopPropagation();
              onIndex(index - 1);
            }}
            aria-label="Previous photo"
          >
            ‹
          </button>
          <button
            type="button"
            className="sf-lightbox__arrow sf-lightbox__arrow--next"
            onClick={(e) => {
              e.stopPropagation();
              onIndex(index + 1);
            }}
            aria-label="Next photo"
          >
            ›
          </button>
          <span className="sf-lightbox__count">
            {index + 1} / {images.length}
          </span>
        </>
      )}
    </div>,
    document.querySelector(".sh") ?? document.body,
  );
}
