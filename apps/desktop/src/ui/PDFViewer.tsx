import { useEffect, useMemo, useRef, useState } from "react";
import type { SelectionContext } from "@readmind/shared";
import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import "pdfjs-dist/web/pdf_viewer.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.mjs",
  import.meta.url
).toString();

/**
 * PDF.js 渲染任务的最小契约。
 * pdfjs-dist 的公开类型在版本间有差异，这里只依赖稳定的 promise/cancel 能力。
 */
interface CancellablePdfTask {
  promise?: Promise<unknown>;
  cancel: () => void;
}

/**
 * PDF 选区动作回调。
 * PDFViewer 只负责把浏览器 selection 转换为业务 selection，具体 AI 行为交给上层组件。
 */
export type PDFSelectionAction = "explain" | "translate" | "summarize" | "note";

/**
 * PDFViewer 对外暴露的 props。
 * file 是用户选择的本地 PDF；scale 控制渲染缩放；onSelectionAction 接收选区快捷操作。
 */
export interface PDFViewerProps {
  file: File | null;
  scale: number;
  targetPage: number | null;
  onPageChange: (page: number, pageCount: number) => void;
  onSelectionAction: (action: PDFSelectionAction, selection: SelectionContext) => void;
}

/**
 * 真实 PDF 阅读器。
 * 使用 PDF.js 渲染 canvas 和文本层，依赖浏览器原生文本选择获取选区内容。
 */
export function PDFViewer({
  file,
  scale,
  targetPage,
  onPageChange,
  onSelectionAction
}: PDFViewerProps) {
  const [documentProxy, setDocumentProxy] = useState<PDFDocumentProxy | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [activePage, setActivePage] = useState(1);
  const [selection, setSelection] = useState<SelectionContext | null>(null);
  const [toolbarPosition, setToolbarPosition] = useState<{ x: number; y: number } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onPageChangeRef = useRef(onPageChange);

  /** 保存最新页码回调，避免文档加载 effect 依赖父组件回调身份。 */
  useEffect(() => {
    onPageChangeRef.current = onPageChange;
  }, [onPageChange]);

  /**
   * 当用户选择新的 PDF 文件时加载文档。
   * arrayBuffer 只保存在浏览器内存中，后端上传由 App 单独处理。
   */
  useEffect(() => {
    if (!file) {
      setDocumentProxy(null);
      setPageCount(0);
      setSelection(null);
      return;
    }

    let cancelled = false;

    void file.arrayBuffer().then(async (data) => {
      const task = pdfjsLib.getDocument({ data });
      const loaded = await task.promise;
      if (cancelled) return;
      setDocumentProxy(loaded);
      setPageCount(loaded.numPages);
      setActivePage(1);
      onPageChangeRef.current(1, loaded.numPages);
    });

    return () => {
      cancelled = true;
    };
  }, [file]);

  const pages = useMemo(
    () => Array.from({ length: pageCount }, (_, index) => index + 1),
    [pageCount]
  );

  /**
   * 外部点击 citation 时滚动到对应页。
   * targetPage 由右侧 AI 面板传入，PDFViewer 只负责定位页面，不理解 citation 业务结构。
   */
  useEffect(() => {
    if (!targetPage || !containerRef.current) return;

    const pageElement = containerRef.current.querySelector<HTMLElement>(
      `[data-page-number="${targetPage}"]`
    );
    pageElement?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [targetPage]);

  /**
   * 监听浏览器原生选区变化。
   * PDF.js 文本层由库直接操作 DOM，使用 document 级监听比只依赖 React onMouseUp 更稳定。
   */
  useEffect(() => {
    function updateSelectionFromDocument() {
      syncBrowserSelection(containerRef.current, activePage, setSelection, setToolbarPosition);
    }

    document.addEventListener("selectionchange", updateSelectionFromDocument);
    document.addEventListener("pointerup", updateSelectionFromDocument);

    return () => {
      document.removeEventListener("selectionchange", updateSelectionFromDocument);
      document.removeEventListener("pointerup", updateSelectionFromDocument);
    };
  }, [activePage]);

  /**
   * 从浏览器 selection 中提取选中文本和页码。
   * 页码通过最近的 data-page-number 容器获得，先满足选区解释的产品闭环。
   */
  function handleMouseUp() {
    syncBrowserSelection(containerRef.current, activePage, setSelection, setToolbarPosition);
  }

  /**
   * 点击选区工具条后把动作和选区交给上层。
   * 这里不直接调用 API，保证 PDF 渲染组件不依赖聊天或后端状态。
   */
  function runAction(action: PDFSelectionAction) {
    if (!selection) return;
    onSelectionAction(action, selection);
  }

  if (!file || !documentProxy) {
    return (
      <div className="flex h-full items-center justify-center bg-[#fbfbfd] px-8 text-center">
        <div className="max-w-sm">
          <div className="text-lg font-semibold">打开一篇 PDF 论文</div>
          <p className="mt-3 text-sm leading-6 text-muted">
            选择本地 PDF 后，这里会渲染真实页面、文本层和选区工具条。
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="relative h-full overflow-auto bg-[#fbfbfd] px-10 py-8"
      onMouseUp={handleMouseUp}
      onScroll={() => {
        const page = detectActivePage(containerRef.current);
        if (page && page !== activePage) {
          setActivePage(page);
          onPageChange(page, pageCount);
        }
      }}
    >
      <div className="mx-auto flex w-fit flex-col gap-6">
        {pages.map((pageNumber) => (
          <PDFPage
            key={`${file.name}-${pageNumber}-${scale}`}
            documentProxy={documentProxy}
            pageNumber={pageNumber}
            scale={scale}
          />
        ))}
      </div>

      {selection && toolbarPosition && (
        <div
          className="fixed z-50 flex -translate-x-1/2 items-center gap-1 rounded-md border border-line bg-white p-1 shadow-soft"
          style={{ left: toolbarPosition.x, top: toolbarPosition.y }}
        >
          <SelectionButton label="解释" onClick={() => runAction("explain")} />
          <SelectionButton label="翻译" onClick={() => runAction("translate")} />
          <SelectionButton label="总结" onClick={() => runAction("summarize")} />
          <SelectionButton label="笔记" onClick={() => runAction("note")} />
        </div>
      )}
    </div>
  );
}

/**
 * 单页 PDF 渲染组件。
 * 每页包含 canvas 层和 textLayer 层，保证视觉渲染和文本选择同时可用。
 */
function PDFPage({
  documentProxy,
  pageNumber,
  scale
}: {
  documentProxy: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const canvasRenderTaskRef = useRef<CancellablePdfTask | null>(null);
  const textLayerTaskRef = useRef<CancellablePdfTask | null>(null);
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number } | null>(null);

  /**
   * 渲染 PDF 页面的 canvas 和文本层。
   * PDF.js 的 renderTextLayer API 在 v6 中仍可用，能满足 MVP 的文本选择需求。
   */
  useEffect(() => {
    let cancelled = false;
    let pageRef: PDFPageProxy | null = null;

    cancelPdfTask(canvasRenderTaskRef.current);
    cancelPdfTask(textLayerTaskRef.current);
    canvasRenderTaskRef.current = null;
    textLayerTaskRef.current = null;

    async function renderPage() {
      const page = await documentProxy.getPage(pageNumber);
      pageRef = page;
      if (cancelled) return;

      const viewport = page.getViewport({ scale });
      setViewportSize({ width: viewport.width, height: viewport.height });

      const canvas = canvasRef.current;
      const textLayer = textLayerRef.current;
      if (!canvas || !textLayer) return;

      const context = canvas.getContext("2d");
      if (!context) return;

      const outputScale = window.devicePixelRatio || 1;
      canvas.width = Math.floor(viewport.width * outputScale);
      canvas.height = Math.floor(viewport.height * outputScale);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      context.setTransform(outputScale, 0, 0, outputScale, 0, 0);

      const canvasTask = page.render({ canvas, canvasContext: context, viewport });
      canvasRenderTaskRef.current = canvasTask;
      await ignorePdfCancel(canvasTask.promise);
      if (cancelled || canvasRenderTaskRef.current !== canvasTask) return;
      canvasRenderTaskRef.current = null;

      textLayer.innerHTML = "";
      const textContent = await page.getTextContent();
      if (cancelled) return;

      const textLayerTask = new pdfjsLib.TextLayer({
        textContentSource: textContent,
        container: textLayer,
        viewport
      });
      textLayerTaskRef.current = textLayerTask;
      await ignorePdfCancel(textLayerTask.render());
      if (textLayerTaskRef.current === textLayerTask) {
        textLayerTaskRef.current = null;
      }
    }

    void renderPage();

    return () => {
      cancelled = true;
      cancelPdfTask(canvasRenderTaskRef.current);
      cancelPdfTask(textLayerTaskRef.current);
      canvasRenderTaskRef.current = null;
      textLayerTaskRef.current = null;
      pageRef?.cleanup();
    };
  }, [documentProxy, pageNumber, scale]);

  return (
    <div
      className="relative bg-white shadow-[0_0_0_1px_rgba(18,25,38,0.08),0_18px_45px_rgba(18,25,38,0.08)]"
      data-page-number={pageNumber}
      style={{
        width: viewportSize?.width,
        height: viewportSize?.height
      }}
    >
      <canvas ref={canvasRef} className="absolute inset-0 z-0 select-none" />
      <div
        ref={textLayerRef}
        className="textLayer absolute inset-0 z-10"
        style={{
          width: viewportSize?.width,
          height: viewportSize?.height
        }}
      />
    </div>
  );
}

/**
 * 取消 PDF.js 异步渲染任务。
 * 缩放、切换文件和 React StrictMode 重挂载都会触发清理，必须先取消旧任务再复用 canvas。
 */
function cancelPdfTask(task: CancellablePdfTask | null) {
  try {
    task?.cancel();
  } catch {
    // PDF.js 任务可能已经完成或取消；这里吞掉异常，避免清理阶段打断 React 生命周期。
  }
}

/**
 * 忽略 PDF.js 取消渲染时抛出的异常。
 * 真正的渲染错误仍然抛出，便于开发时发现损坏 PDF 或 worker 问题。
 */
async function ignorePdfCancel(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (isPdfCancelError(error)) return;
    throw error;
  }
}

/**
 * 判断 PDF.js 取消任务异常。
 * 不同版本可能使用 RenderingCancelledException 或 AbortException，所以同时检查 name/message。
 */
function isPdfCancelError(error: unknown) {
  if (!(error instanceof Error)) return false;
  return (
    error.name === "RenderingCancelledException" ||
    error.name === "AbortException" ||
    error.message.toLowerCase().includes("cancel")
  );
}

/**
 * 选区工具条按钮。
 * 使用文字按钮是因为四个动作都需要用户明确理解，后续可替换为图标加 tooltip。
 */
function SelectionButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      className="rounded px-3 py-1.5 text-xs font-medium text-[#303747] hover:bg-[#ecebff] hover:text-brand"
      onClick={onClick}
    >
      {label}
    </button>
  );
}

/**
 * 从 selection 节点向上寻找 PDF 页容器。
 * 文本层里可能选中的是 span 或文本节点，所以不能直接假设 target 是页元素。
 */
function findPageElement(node: Node): HTMLElement | null {
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  return element?.closest("[data-page-number]") as HTMLElement | null;
}

/**
 * 从浏览器原生 selection 同步 ReadMind 选区状态。
 * 只接受发生在当前 PDF 容器内的选区，避免用户选中侧边栏或 AI 面板文字时误弹工具条。
 */
function syncBrowserSelection(
  container: HTMLDivElement | null,
  activePage: number,
  setSelection: (selection: SelectionContext | null) => void,
  setToolbarPosition: (position: { x: number; y: number } | null) => void
) {
  const browserSelection = window.getSelection();
  const text = browserSelection?.toString().trim();

  if (!container || !browserSelection || !text || browserSelection.rangeCount === 0) {
    setSelection(null);
    setToolbarPosition(null);
    return;
  }

  const range = browserSelection.getRangeAt(0);
  const pageElement = findPageElement(range.commonAncestorContainer);
  if (!pageElement || !container.contains(pageElement)) {
    setSelection(null);
    setToolbarPosition(null);
    return;
  }

  const rect = range.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    setSelection(null);
    setToolbarPosition(null);
    return;
  }

  const page = Number(pageElement.getAttribute("data-page-number") ?? activePage);
  setSelection({ page, text });
  setToolbarPosition({
    x: rect.left + rect.width / 2,
    y: Math.max(80, rect.top - 52)
  });
}

/**
 * 根据滚动容器顶部位置估算当前阅读页。
 * 这是轻量实现，后续可用 IntersectionObserver 提升稳定性。
 */
function detectActivePage(container: HTMLDivElement | null): number | null {
  if (!container) return null;

  const containerTop = container.getBoundingClientRect().top;
  const pages = Array.from(container.querySelectorAll<HTMLElement>("[data-page-number]"));
  let bestPage: number | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const page of pages) {
    const distance = Math.abs(page.getBoundingClientRect().top - containerTop - 24);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestPage = Number(page.dataset.pageNumber);
    }
  }

  return bestPage;
}
