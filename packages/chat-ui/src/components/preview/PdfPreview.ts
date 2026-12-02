import type { Translate } from "../../i18n";
import { element, button } from "../dom";
import { errorText } from "../../core/EventEmitter";
/** Canvas renderer works in browsers without a native PDF plugin, including mobile. */
export async function renderPdf(
  blob: Blob,
  container: HTMLElement,
  signal: AbortSignal,
  t: Translate,
): Promise<void> {
  const pdfjs = await import("pdfjs-dist");
  const { default: workerUrl } = await import(
    "pdfjs-dist/build/pdf.worker.min.mjs?url"
  );
  if (signal.aborted) return;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdfjs.getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    isEvalSupported: false,
    useSystemFonts: true,
  });
  const abort = () => {
    void task.destroy();
  };
  signal.addEventListener("abort", abort, { once: true });
  try {
    const pdf = await task.promise;
    if (signal.aborted) {
      await pdf.destroy();
      return;
    }
    const toolbar = element("div", "chat-pdf-toolbar"),
      label = element("span"),
      canvas = element("canvas", "chat-pdf-canvas"),
      viewport = element("div", "chat-pdf-viewport"),
      error = element("p", "chat-error");
    let pageNumber = 1,
      zoom = 1,
      version = 0;
    let rendering:
      | ReturnType<Awaited<ReturnType<typeof pdf.getPage>>["render"]>
      | undefined;
    const render = async () => {
      const current = ++version;
      rendering?.cancel();
      try {
        const page = await pdf.getPage(pageNumber);
        if (signal.aborted || current !== version) return;
        const natural = page.getViewport({ scale: 1 });
        const width = Math.max(200, container.clientWidth - 50);
        const scale = Math.min(width / natural.width, 2) * zoom;
        const view = page.getViewport({ scale });
        const ratio = Math.min(
          window.devicePixelRatio || 1,
          2,
          Math.sqrt(16000000 / (view.width * view.height)),
        );
        canvas.width = Math.floor(view.width * ratio);
        canvas.height = Math.floor(view.height * ratio);
        canvas.style.width = `${view.width}px`;
        canvas.style.height = `${view.height}px`;
        const context = canvas.getContext("2d");
        if (!context) throw new Error(t("canvasError"));
        label.textContent = t("pdfPage", {
          page: pageNumber,
          total: pdf.numPages,
        });
        previous.disabled = pageNumber <= 1;
        next.disabled = pageNumber >= pdf.numPages;
        rendering = page.render({
          canvasContext: context,
          viewport: view,
          transform: [ratio, 0, 0, ratio, 0, 0],
        });
        await rendering.promise;
        if (signal.aborted || current !== version) return;
        const text = await page.getTextContent();
        canvas.setAttribute("role", "img");
        canvas.setAttribute(
          "aria-label",
          t("pdfAccessible", {
            page: pageNumber,
            text: text.items
              .map((item) => ("str" in item ? item.str : ""))
              .join(" "),
          }),
        );
        error.textContent = "";
      } catch (e) {
        if (
          !signal.aborted &&
          current === version &&
          !(e instanceof Error && e.name === "RenderingCancelledException")
        )
          error.textContent = errorText(e);
      }
    };
    const previous = button(
        t("previousPage"),
        () => {
          pageNumber--;
          void render();
        },
        "←",
      ),
      next = button(
        t("nextPage"),
        () => {
          pageNumber++;
          void render();
        },
        "→",
      );
    toolbar.append(
      previous,
      label,
      next,
      button(
        t("zoomOut"),
        () => {
          zoom = Math.max(0.5, zoom - 0.25);
          void render();
        },
        "−",
      ),
      button(
        t("zoomIn"),
        () => {
          zoom = Math.min(3, zoom + 0.25);
          void render();
        },
        "＋",
      ),
    );
    viewport.append(canvas);
    container.replaceChildren(toolbar, error, viewport);
    await render();
    signal.addEventListener(
      "abort",
      () => {
        version++;
        rendering?.cancel();
        void pdf.destroy();
      },
      { once: true },
    );
  } catch (error) {
    signal.removeEventListener("abort", abort);
    await task.destroy();
    throw error;
  }
}
