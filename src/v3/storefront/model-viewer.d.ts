// The <model-viewer> element (@google/model-viewer, fetched by modelViewerChunk.ts only when a 3D view opens) as JSX, and the settings it
// reads from the window. Only what the shop uses is declared.
import type { DetailedHTMLProps, HTMLAttributes } from "react";

/** The parts of a <model-viewer> element the shop uses (the package's own type is ModelViewerElement). */
export interface ModelViewerNode extends HTMLElement {
  /** True once the model is in view. */
  readonly loaded: boolean;
  /** True when this device can show the model in AR (worked out after the model's address is set). */
  readonly canActivateAR: boolean;
  /** Starts AR; call it straight from a tap or click. */
  activateAR(): Promise<void>;
  /** The loaded model's bounding box in metres (x wide, y tall, z deep), whatever way it has been turned. */
  getDimensions(): { x: number; y: number; z: number };
}

interface ModelViewerAttributes {
  src: string;
  alt?: string;
  poster?: string;
  "camera-controls"?: boolean;
  /** Tone-mapping exposure multiplier (default 1; model-viewer adds a hidden 1.3 while no environment-image is set). */
  exposure?: number;
  "touch-action"?: "none" | "pan-x" | "pan-y";
  "interaction-prompt"?: "auto" | "none";
  ar?: boolean;
  "ar-modes"?: string;
  "ar-scale"?: "auto" | "fixed";
  "ar-placement"?: "floor" | "wall";
}

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "model-viewer": DetailedHTMLProps<HTMLAttributes<ModelViewerNode>, ModelViewerNode> & ModelViewerAttributes;
    }
  }
}

declare global {
  interface Window {
    /** Read by each <model-viewer> when it is made: where it fetches the decoders a compressed model needs. */
    ModelViewerElement?: {
      dracoDecoderLocation?: string;
      ktx2TranscoderLocation?: string;
      meshoptDecoderLocation?: string;
      lottieLoaderLocation?: string;
    };
  }
}
