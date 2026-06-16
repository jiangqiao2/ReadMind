import { useEffect, useRef, useState } from "react";
import type { SelectionContext } from "@readmind/shared";
import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
import "pdfjs-dist/web/pdf_viewer.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.mjs",
  import.meta.url
).toString();

type PdfViewerModule = typeof import("pdfjs-dist/web/pdf_viewer.mjs");
type OfficialPdfViewer = InstanceType<PdfViewerModule["PDFViewer"]>;
type OfficialPdfLinkService = InstanceType<PdfViewerModule["PDFLinkService"]>;
type NullableDocumentConsumer = { setDocument: (document: PDFDocumentProxy | null) => void };

declare global {
  var pdfjsLib: typeof import("pdfjs-dist") | undefined;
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
  onSelectionChange: (selection: SelectionContext) => void;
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
  onSelectionChange,
  onSelectionAction
}: PDFViewerProps) {
  const [documentProxy, setDocumentProxy] = useState<PDFDocumentProxy | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [activePage, setActivePage] = useState(1);
  const [selection, setSelection] = useState<SelectionContext | null>(null);
  const [toolbarPosition, setToolbarPosition] = useState<{ x: number; y: number } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<HTMLDivElement | null>(null);
  const pdfViewerRef = useRef<OfficialPdfViewer | null>(null);
  const linkServiceRef = useRef<OfficialPdfLinkService | null>(null);
  const onPageChangeRef = useRef(onPageChange);
  const onSelectionChangeRef = useRef(onSelectionChange);
  const lastNotifiedSelectionRef = useRef<string | null>(null);

  /** 保存最新页码回调，避免文档加载 effect 依赖父组件回调身份。 */
  useEffect(() => {
    onPageChangeRef.current = onPageChange;
  }, [onPageChange]);

  /** 保存最新选区回调，避免 document 级监听器因为父组件重渲染反复注册。 */
  useEffect(() => {
    onSelectionChangeRef.current = onSelectionChange;
  }, [onSelectionChange]);

  /**
   * 当用户选择新的 PDF 文件时，初始化官方 PDF.js viewer 并把文档交给它渲染。
   * 官方 viewer 负责页面、文本层、annotation layer 和 selection rendering。
   */
  useEffect(() => {
    if (!file) {
      setDocumentProxy(null);
      setPageCount(0);
      setSelection(null);
      lastNotifiedSelectionRef.current = null;
      (pdfViewerRef.current as NullableDocumentConsumer | null)?.setDocument(null);
      (linkServiceRef.current as NullableDocumentConsumer | null)?.setDocument(null);
      return;
    }

    let cancelled = false;
    let loadedDocument: PDFDocumentProxy | null = null;

    void file.arrayBuffer().then(async (data) => {
      const container = containerRef.current;
      const viewer = viewerRef.current;
      if (!container || !viewer) return;

      const task = pdfjsLib.getDocument({ data });
      const loaded = await task.promise;
      if (cancelled) return;
      loadedDocument = loaded;

      const { pdfViewer, linkService } = await ensureOfficialViewer(container, viewer);
      if (cancelled) return;

      linkService.setDocument(loaded);
      pdfViewer.setDocument(loaded);
      setDocumentProxy(loaded);
      setPageCount(loaded.numPages);
      setActivePage(1);
      onPageChangeRef.current(1, loaded.numPages);
    });

    return () => {
      cancelled = true;
      void loadedDocument?.cleanup();
    };
  }, [file]);

  async function ensureOfficialViewer(container: HTMLDivElement, viewer: HTMLDivElement) {
    if (pdfViewerRef.current && linkServiceRef.current) {
      return {
        pdfViewer: pdfViewerRef.current,
        linkService: linkServiceRef.current
      };
    }

    globalThis.pdfjsLib = pdfjsLib;
    const viewerModule = await import("pdfjs-dist/web/pdf_viewer.mjs");
    const eventBus = new viewerModule.EventBus();
    const linkService = new viewerModule.PDFLinkService({ eventBus });
    const pdfViewer = new viewerModule.PDFViewer({
      container,
      viewer,
      eventBus,
      linkService,
      textLayerMode: 1,
      enableSelectionRendering: true,
      removePageBorders: true
    });

    linkService.setViewer(pdfViewer);
    eventBus.on("pagesinit", () => {
      pdfViewer.currentScale = scale;
      const totalPages = pdfViewer.pagesCount || pageCount;
      setPageCount(totalPages);
      onPageChangeRef.current(pdfViewer.currentPageNumber || 1, totalPages);
    });
    eventBus.on("pagechanging", (event: { pageNumber: number }) => {
      const nextPage = event.pageNumber;
      setActivePage(nextPage);
      onPageChangeRef.current(nextPage, pdfViewer.pagesCount || pageCount);
    });

    pdfViewerRef.current = pdfViewer;
    linkServiceRef.current = linkService;

    return { pdfViewer, linkService };
  }

  /**
   * 外部点击 citation 时滚动到对应页。
   * targetPage 由右侧 AI 面板传入，PDFViewer 只负责定位页面，不理解 citation 业务结构。
   */
  useEffect(() => {
    if (!targetPage || !pdfViewerRef.current) return;

    pdfViewerRef.current.currentPageNumber = targetPage;
  }, [targetPage]);

  /** 外部缩放按钮更新时，把 scale 同步给官方 viewer。 */
  useEffect(() => {
    if (!pdfViewerRef.current) return;
    pdfViewerRef.current.currentScale = scale;
  }, [scale]);

  /**
   * 监听浏览器原生选区变化。
   * PDF.js 文本层由库直接操作 DOM，使用 document 级监听比只依赖 React onMouseUp 更稳定。
   */
  useEffect(() => {
    function updateSelectionFromDocument() {
      const nextSelection = syncBrowserSelection(
        containerRef.current,
        activePage,
        setSelection,
        setToolbarPosition
      );
      if (!nextSelection) {
        lastNotifiedSelectionRef.current = null;
      }
    }

    function notifySelectionFromDocument() {
      const nextSelection = syncBrowserSelection(
        containerRef.current,
        activePage,
        setSelection,
        setToolbarPosition
      );
      notifySelection(nextSelection);
    }

    document.addEventListener("selectionchange", updateSelectionFromDocument);
    document.addEventListener("pointerup", notifySelectionFromDocument);

    return () => {
      document.removeEventListener("selectionchange", updateSelectionFromDocument);
      document.removeEventListener("pointerup", notifySelectionFromDocument);
    };
  }, [activePage]);

  /**
   * 从浏览器 selection 中提取选中文本和页码。
   * 页码通过最近的 data-page-number 容器获得，先满足选区解释的产品闭环。
   */
  function handleMouseUp() {
    const nextSelection = syncBrowserSelection(
      containerRef.current,
      activePage,
      setSelection,
      setToolbarPosition
    );
    notifySelection(nextSelection);
  }

  /** 只在一次有效 PDF 选区完成后通知上层，避免拖拽过程持续覆盖输入框。 */
  function notifySelection(nextSelection: SelectionContext | null) {
    if (!nextSelection) {
      lastNotifiedSelectionRef.current = null;
      return;
    }
    const key = `${nextSelection.page}:${nextSelection.text}`;
    if (lastNotifiedSelectionRef.current === key) return;
    lastNotifiedSelectionRef.current = key;
    onSelectionChangeRef.current(nextSelection);
  }

  /**
   * 点击选区工具条后把动作和选区交给上层。
   * 这里不直接调用 API，保证 PDF 渲染组件不依赖聊天或后端状态。
   */
  function runAction(action: PDFSelectionAction) {
    if (!selection) return;
    onSelectionAction(action, selection);
  }

  if (!file) {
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
      className="absolute inset-0 overflow-auto bg-[#fbfbfd]"
      onMouseUp={handleMouseUp}
    >
      <div ref={viewerRef} className="pdfViewer" />

      {!documentProxy && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#fbfbfd] px-8 text-center">
          <div className="max-w-sm">
            <div className="text-lg font-semibold">正在渲染 PDF</div>
            <p className="mt-3 text-sm leading-6 text-muted">
              正在加载页面和可选中文本层。
            </p>
          </div>
        </div>
      )}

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
): SelectionContext | null {
  const browserSelection = window.getSelection();
  const text = browserSelection?.toString().trim();

  if (!container || !browserSelection || !text || browserSelection.rangeCount === 0) {
    setSelection(null);
    setToolbarPosition(null);
    return null;
  }

  const range = browserSelection.getRangeAt(0);
  const pageElement = findPageElement(range.commonAncestorContainer);
  if (!pageElement || !container.contains(pageElement)) {
    setSelection(null);
    setToolbarPosition(null);
    return null;
  }

  const rect = range.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    setSelection(null);
    setToolbarPosition(null);
    return null;
  }

  const page = Number(pageElement.getAttribute("data-page-number") ?? activePage);
  const nextSelection = { page, text };
  setSelection(nextSelection);
  setToolbarPosition({
    x: rect.left + rect.width / 2,
    y: Math.max(80, rect.top - 52)
  });
  return nextSelection;
}
