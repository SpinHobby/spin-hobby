/**
 * The 3D viewer's code (@google/model-viewer, with three.js inside it), fetched only when someone opens a product's 3D view: none of it is
 * in the shop's first download. Loaded once and kept; a failed fetch is forgotten so Try again fetches it again (a release deletes the
 * previous build's files, the same reason as admin/photoEditorChunk.ts).
 *
 * Compressed models: model-viewer fetches its Draco and KTX2 decoders from Google's servers (www.gstatic.com) unless told otherwise, and
 * only when a model needs them. The shop's models are plain .glb files with JPEG pictures and need neither, so they are pointed at this
 * site's own /model-decoders/ folder, which the shop does not host, so no code is fetched from another site. A Draco- or KTX2-compressed
 * model then never finishes loading (the site answers that folder with its page, and three's decoder worker dies without an error event),
 * so ModelDialog.tsx calls a load with no progress for 30 s failed and offers Try again. Host the decoders there before using compressed
 * models.
 */
const DECODERS = "/model-decoders/";

let loading: Promise<void> | null = null;

export function loadModelViewer(): Promise<void> {
  loading ??= (async () => {
    // read by each <model-viewer> when it is made, so it is set before the code that defines the element runs
    window.ModelViewerElement = {
      ...window.ModelViewerElement,
      dracoDecoderLocation: `${DECODERS}draco/`,
      ktx2TranscoderLocation: `${DECODERS}basis/`,
      lottieLoaderLocation: `${DECODERS}LottieLoader.js`,
    };
    await import("@google/model-viewer");
  })().catch((e: unknown) => {
    loading = null; // a dropped connection or a release: the next try fetches it again
    throw e;
  });
  return loading;
}
