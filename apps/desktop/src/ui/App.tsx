import {
  Bot,
  Clock3,
  FilePlus2,
  Highlighter,
  MessageSquare,
  Minus,
  Plus,
  Search,
  Send,
  Settings,
  Star,
  Trash2,
  X
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  ChatMessage,
  ChatSession,
  Document,
  PaperCard,
  HealthResponse,
  LlmProviderId,
  LlmProviderPreset,
  LlmSettings,
  SelectionContext
} from "@readmind/shared";
import { apiClient } from "../api/client";
import { PDFViewer } from "./PDFViewer";

/**
 * 静态文档大纲示例。
 * PDF outline 识别还未接入时，先保留大纲区域的阅读器形态。
 */
const sampleOutline = [
  { level: 1, label: "1 Introduction" },
  { level: 1, label: "2 Related Work" },
  { level: 1, label: "3 Methodology", active: true },
  { level: 2, label: "3.1 Overview", active: true },
  { level: 2, label: "3.2 Model Architecture" },
  { level: 2, label: "3.3 Training Objective" },
  { level: 1, label: "4 Experiments" },
  { level: 1, label: "5 Conclusion" }
];

function createLocalDocument(file: File): Document {
  const now = new Date().toISOString();
  return {
    id: `local-${crypto.randomUUID()}`,
    title: file.name.replace(/\.pdf$/i, ""),
    fileName: file.name,
    status: "uploaded",
    indexingError: "后端或对象存储不可用，仅支持本地 PDF 阅读。",
    createdAt: now,
    updatedAt: now
  };
}

function getAssistantStatusMessage(document: Document | null): string {
  if (!document) {
    return "打开 PDF 后，我会在索引完成后帮你回答论文问题。";
  }

  if (document.status === "ready") {
    return "选中 PDF 文本后可以带着引用提问，也可以直接问整篇论文。";
  }

  if (document.status === "failed") {
    return document.indexingError ?? "PDF 索引失败，请重新上传后再试。";
  }

  if (document.status === "indexing") {
    return "论文正在索引中，完成后会自动启用问答和论文卡片。";
  }

  return "论文已上传，等待索引任务开始。";
}

function upsertDocument(documents: Document[], nextDocument: Document): Document[] {
  return [
    nextDocument,
    ...documents.filter((document) => document.id !== nextDocument.id)
  ].sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
}

/**
 * 桌面端主界面。
 * 负责组织 PDF 文件打开、上传索引、选区上下文和右侧聊天面板状态。
 */
export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [document, setDocument] = useState<Document | null>(null);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [documentLibraryError, setDocumentLibraryError] = useState<string | null>(null);
  const [session, setSession] = useState<ChatSession | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [paperCard, setPaperCard] = useState<PaperCard | null>(null);
  const [draft, setDraft] = useState("这篇论文的核心贡献是什么？");
  const [activeSelections, setActiveSelections] = useState<SelectionContext[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [openingDocumentId, setOpeningDocumentId] = useState<string | null>(null);
  const [deletingDocumentId, setDeletingDocumentId] = useState<string | null>(null);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [scale, setScale] = useState(1.15);
  const [pageState, setPageState] = useState({ page: 0, pageCount: 0 });
  const [targetPage, setTargetPage] = useState<number | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [providerPresets, setProviderPresets] = useState<LlmProviderPreset[]>([]);
  const [llmSettings, setLlmSettings] = useState<LlmSettings | null>(null);
  const [llmForm, setLlmForm] = useState<LlmSettingsForm>(createEmptyLlmForm());
  const [settingsStatus, setSettingsStatus] = useState<string | null>(null);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [isTestingSettings, setIsTestingSettings] = useState(false);

  /** 启动后探测 API 健康状态，让用户知道桌面端是否连上后端。 */
  useEffect(() => {
    void apiClient
      .health()
      .then((response) => {
        setHealth(response);
        setHealthError(null);
      })
      .catch((error: unknown) => {
        setHealth(null);
        setHealthError(error instanceof Error ? error.message : "API unavailable");
      });
  }, []);

  /** 启动后加载历史文档列表，恢复左侧栏文档库。 */
  useEffect(() => {
    void apiClient
      .listDocuments()
      .then((response) => {
        setDocuments(response.documents);
        setDocumentLibraryError(null);
      })
      .catch((error: unknown) => {
        setDocumentLibraryError(error instanceof Error ? error.message : "文档列表加载失败");
      });
  }, []);

  /** 启动后加载模型供应商预设和当前配置，用于设置页初始化。 */
  useEffect(() => {
    void Promise.all([
      apiClient.getLlmProviderPresets(),
      apiClient.getLlmSettings()
    ])
      .then(([presets, settings]) => {
        setProviderPresets(presets);
        setLlmSettings(settings);
        setLlmForm(toLlmSettingsForm(settings));
      })
      .catch((error: unknown) => {
        setSettingsStatus(
          error instanceof Error ? error.message : "模型配置加载失败"
        );
      });
  }, []);

  /**
   * 计算左侧栏连接状态文案。
   * 这里把 health/healthError 压缩成 UI 字符串，避免子组件理解 API 细节。
   */
  const connectionLabel = useMemo(() => {
    if (health) return `API connected · ${health.service}`;
    if (healthError) return "API offline";
    return "Checking API";
  }, [health, healthError]);

  const isDocumentReady = document?.status === "ready";

  useEffect(() => {
    if (!document || document.id.startsWith("local-") || document.status !== "indexing") {
      return;
    }

    const interval = window.setInterval(() => {
      void apiClient
        .getDocumentStatus(document.id)
        .then((status) => {
          setDocument((current) =>
            current?.id === status.id
              ? {
                  ...current,
                  status: status.status,
                  pageCount: status.pageCount,
                  indexingError: status.indexingError,
                  indexedAt: status.indexedAt,
                  updatedAt: status.updatedAt
                }
              : current
          );
          setDocuments((current) =>
            current.map((item) =>
              item.id === status.id
                ? {
                    ...item,
                    status: status.status,
                    pageCount: status.pageCount,
                    indexingError: status.indexingError,
                    indexedAt: status.indexedAt,
                    updatedAt: status.updatedAt
                  }
                : item
            )
          );
        })
        .catch((error: unknown) => {
          console.warn(
            error instanceof Error ? `Document status polling failed: ${error.message}` : error
          );
        });
    }, 1500);

    return () => window.clearInterval(interval);
  }, [document?.id, document?.status]);

  /**
   * 接收 PDFViewer 识别到的当前页。
   * 使用稳定回调，避免传入 PDFViewer 后触发文档加载 effect 反复执行。
   */
  const handlePdfPageChange = useCallback((page: number, pageCount: number) => {
    setPageState({ page, pageCount });
  }, []);

  /** 用户在 PDF 中完成选区后，把选区作为右侧聊天的上下文引用。 */
  const handlePdfSelectionChange = useCallback((selection: SelectionContext) => {
    setActiveSelections((current) => {
      const isDuplicate = current.some(
        (item) => item.page === selection.page && item.text === selection.text
      );
      return isDuplicate ? current : [...current, selection];
    });
  }, []);

  /**
   * 打开 AI 模型设置面板。
   * 设置页优先展示当前后端配置，便于用户切换 DeepSeek、豆包、通义、Kimi 等 provider。
   */
  function openSettingsPanel() {
    if (llmSettings) {
      setLlmForm(toLlmSettingsForm(llmSettings));
    }
    setSettingsStatus(null);
    setIsSettingsOpen(true);
  }

  /**
   * 根据 provider 预设更新表单默认值。
   * 用户切换供应商时自动填充 Base URL 和推荐模型，减少手动查文档成本。
   */
  function handleProviderChange(providerId: LlmProviderId) {
    const preset = providerPresets.find((item) => item.id === providerId);
    if (!preset) return;

    setLlmForm((current) => ({
      ...current,
      providerId: preset.id,
      protocol: preset.protocol,
      apiStyle: preset.apiStyle,
      baseUrl: preset.baseUrl,
      chatModel: preset.defaultChatModel,
      reasoningModel: preset.defaultReasoningModel,
      longContextModel: preset.defaultLongContextModel
    }));
  }

  /**
   * 保存 AI 模型配置。
   * API Key 只提交给后端保存；读取配置时后端只返回 hasApiKey，避免 UI 长期持有密钥明文。
   */
  async function handleSaveSettings() {
    setIsSavingSettings(true);
    setSettingsStatus(null);
    try {
      const response = await apiClient.saveLlmSettings(toSaveLlmSettingsRequest(llmForm));
      setLlmSettings(response.settings);
      setLlmForm(toLlmSettingsForm(response.settings));
      setSettingsStatus("模型配置已保存，后续 AI 问答会使用新配置。");
    } catch (error: unknown) {
      setSettingsStatus(error instanceof Error ? error.message : "保存模型配置失败");
    } finally {
      setIsSavingSettings(false);
    }
  }

  /**
   * 测试 AI 模型连接。
   * 该动作允许用户在保存前验证 Base URL、模型名和 API Key 是否可用。
   */
  async function handleTestSettings() {
    setIsTestingSettings(true);
    setSettingsStatus(null);
    try {
      const response = await apiClient.testLlmSettings(toSaveLlmSettingsRequest(llmForm));
      setSettingsStatus(
        response.ok
          ? `连接成功：${response.model} · ${response.latencyMs ?? 0}ms`
          : response.message
      );
    } catch (error: unknown) {
      setSettingsStatus(error instanceof Error ? error.message : "测试模型连接失败");
    } finally {
      setIsTestingSettings(false);
    }
  }

  /**
   * 处理用户选择的 PDF 文件。
   * 前端立即渲染本地文件，同时上传到后端创建文档和阅读会话。
   */
  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    setPdfFile(file);
    setMessages([]);
    setPaperCard(null);
    setSession(null);
    setDocument(null);
    setActiveSelections([]);
    setIsUploading(true);

    try {
      const uploadTarget = await apiClient.createUploadUrl({
        fileName: file.name,
        contentType: file.type || "application/pdf",
        sizeBytes: file.size
      });
      const uploadResponse = await fetch(uploadTarget.uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Type": file.type || "application/pdf"
        },
        body: file
      });

      if (!uploadResponse.ok) {
        throw new Error(
          `Object storage upload failed: ${uploadResponse.status} ${uploadResponse.statusText}`
        );
      }

      const uploaded = await apiClient.createDocument({
        title: file.name.replace(/\.pdf$/i, ""),
        fileName: file.name,
        storageKey: uploadTarget.storageKey,
        sizeBytes: file.size
      });
      setDocument(uploaded.document);
      setDocuments((current) => upsertDocument(current, uploaded.document));
      const createdSession = await apiClient.createChatSession({
        documentId: uploaded.document.id,
        title: file.name
      });

      setSession(createdSession);
    } catch (error: unknown) {
      console.warn(
        error instanceof Error
          ? `PDF upload failed, falling back to local-only reading: ${error.message}`
          : "PDF upload failed, falling back to local-only reading"
      );
      setDocument(createLocalDocument(file));
      setSession(null);
    } finally {
      setIsUploading(false);
      event.target.value = "";
    }
  }

  /**
   * 从历史文档库重新打开 PDF。
   * API 代理返回 blob，前端临时构造成 File 复用 PDFViewer。
   */
  async function handleOpenDocument(documentId: string) {
    setOpeningDocumentId(documentId);
    setDocumentLibraryError(null);
    try {
      const [nextDocument, fileBlob, sessionResponse] = await Promise.all([
        apiClient.getDocument(documentId),
        apiClient.getDocumentFile(documentId),
        apiClient.getDocumentSession(documentId)
      ]);
      const nextFile = new File([fileBlob], nextDocument.fileName, {
        type: fileBlob.type || "application/pdf"
      });

      setDocument(nextDocument);
      setDocuments((current) => upsertDocument(current, nextDocument));
      setPdfFile(nextFile);
      setSession(sessionResponse.session);
      setMessages(sessionResponse.messages);
      setPaperCard(null);
      setActiveSelections([]);
      setTargetPage(null);
      setPageState({ page: 0, pageCount: nextDocument.pageCount ?? 0 });
    } catch (error: unknown) {
      setDocumentLibraryError(error instanceof Error ? error.message : "打开历史文档失败");
    } finally {
      setOpeningDocumentId(null);
    }
  }

  async function handleDeleteDocument(documentId: string) {
    const target = documents.find((item) => item.id === documentId);
    if (!window.confirm(`删除「${target?.title ?? "这篇文档"}」？此操作不可恢复。`)) {
      return;
    }

    setDeletingDocumentId(documentId);
    setDocumentLibraryError(null);
    try {
      await apiClient.deleteDocument(documentId);
      setDocuments((current) => current.filter((item) => item.id !== documentId));
      if (document?.id === documentId) {
        setDocument(null);
        setPdfFile(null);
        setSession(null);
        setMessages([]);
        setPaperCard(null);
        setActiveSelections([]);
        setTargetPage(null);
        setPageState({ page: 0, pageCount: 0 });
      }
    } catch (error: unknown) {
      setDocumentLibraryError(error instanceof Error ? error.message : "删除文档失败");
    } finally {
      setDeletingDocumentId(null);
    }
  }

  /**
   * 发送右侧 AI 面板中的普通问题。
   * 若用户未选区，则走文档级问答；后端会通过 RAG 检索当前文档 chunk。
   */
  async function handleSend() {
    if (!document || !isDocumentReady || !draft.trim()) return;

    const activeSession =
      session ??
      (await apiClient.createChatSession({
        documentId: document.id,
        title: document.title
      }));

    setSession(activeSession);
    setIsSending(true);
    try {
      const response = await apiClient.sendChatMessage(activeSession.id, {
        documentId: document.id,
        message: draft.trim(),
        mode: activeSelections.length > 0 ? "selection" : "document",
        ...(activeSelections.length > 0 ? { selections: activeSelections } : {})
      });
      setMessages((current) => [
        ...current,
        response.userMessage,
        response.assistantMessage
      ]);
      setDraft("");
      setActiveSelections([]);
    } finally {
      setIsSending(false);
    }
  }

  /**
   * 生成结构化论文卡片。
   * 这是 M4 的产品入口，用于让学生快速看到研究问题、贡献、方法和局限。
   */
  async function handleGeneratePaperCard() {
    if (!document || !isDocumentReady) return;

    setIsSending(true);
    try {
      const response = await apiClient.generatePaperCard(document.id);
      setPaperCard(response.card);
      setMessages((current) => [...current, response.message]);
    } finally {
      setIsSending(false);
    }
  }

  return (
    <main className="h-screen bg-[#eef1f7] p-6 text-ink">
      <input
        id="readmind-pdf-file-input"
        className="hidden"
        type="file"
        accept="application/pdf,.pdf"
        onChange={(event) => void handleFileChange(event)}
      />
      <div className="mx-auto grid h-full max-w-[1680px] grid-cols-[280px_minmax(520px,1fr)_430px] overflow-hidden rounded-lg border border-line bg-white shadow-soft">
        <LeftSidebar
          connectionLabel={connectionLabel}
          documents={documents}
          activeDocumentId={document?.id ?? null}
          documentLibraryError={documentLibraryError}
          isUploading={isUploading}
          openingDocumentId={openingDocumentId}
          deletingDocumentId={deletingDocumentId}
          onOpenSettings={openSettingsPanel}
          onOpenDocument={(documentId) => void handleOpenDocument(documentId)}
          onDeleteDocument={(documentId) => void handleDeleteDocument(documentId)}
        />
        <PDFWorkspace
          document={document}
          file={pdfFile}
          scale={scale}
          targetPage={targetPage}
          pageState={pageState}
          onScaleChange={setScale}
          onPageChange={handlePdfPageChange}
          onSelectionChange={handlePdfSelectionChange}
        />
        <AIAssistantPanel
          document={document}
          messages={messages}
          paperCard={paperCard}
          draft={draft}
          activeSelections={activeSelections}
          isSending={isSending}
          isDocumentReady={isDocumentReady}
          onDraftChange={setDraft}
          onRemoveSelection={(index) =>
            setActiveSelections((current) => current.filter((_, itemIndex) => itemIndex !== index))
          }
          onSend={handleSend}
          onGeneratePaperCard={handleGeneratePaperCard}
          onCitationClick={setTargetPage}
        />
      </div>
      {isSettingsOpen && (
        <SettingsDialog
          presets={providerPresets}
          form={llmForm}
          status={settingsStatus}
          isSaving={isSavingSettings}
          isTesting={isTestingSettings}
          onClose={() => setIsSettingsOpen(false)}
          onProviderChange={handleProviderChange}
          onFormChange={setLlmForm}
          onSave={() => void handleSaveSettings()}
          onTest={() => void handleTestSettings()}
        />
      )}
    </main>
  );
}

/**
 * 左侧栏 props。
 * connectionLabel 由主组件计算，设置入口用于打开模型配置面板。
 */
interface SidebarProps {
  connectionLabel: string;
  documents: Document[];
  activeDocumentId: string | null;
  documentLibraryError: string | null;
  isUploading: boolean;
  openingDocumentId: string | null;
  deletingDocumentId: string | null;
  onOpenSettings: () => void;
  onOpenDocument: (documentId: string) => void;
  onDeleteDocument: (documentId: string) => void;
}

/**
 * 左侧导航栏。
 * 展示应用身份、API 连接状态、打开 PDF 入口和文档大纲，后续会接真实最近文件和 outline。
 */
function LeftSidebar({
  connectionLabel,
  documents,
  activeDocumentId,
  documentLibraryError,
  isUploading,
  openingDocumentId,
  deletingDocumentId,
  onOpenSettings,
  onOpenDocument,
  onDeleteDocument
}: SidebarProps) {
  return (
    <aside className="flex min-w-0 flex-col border-r border-line bg-panel">
      <div className="flex h-16 items-center gap-3 border-b border-line px-6">
        <div className="flex size-8 items-center justify-center rounded-md bg-brand text-white">
          <Bot size={18} />
        </div>
        <div>
          <div className="text-sm font-semibold">AI 阅读助手</div>
          <div className="truncate text-xs text-muted">{connectionLabel}</div>
        </div>
      </div>

      <div className="space-y-6 px-5 py-6">
        <label
          className={`flex h-12 w-full items-center justify-center gap-2 rounded-md bg-[#202232] text-sm font-semibold text-white transition hover:bg-[#2b2e42] ${
            isUploading ? "cursor-not-allowed opacity-70" : "cursor-pointer"
          }`}
          htmlFor={isUploading ? undefined : "readmind-pdf-file-input"}
        >
          <FilePlus2 size={18} />
          {isUploading ? "上传索引中..." : "打开 PDF"}
        </label>

        <nav className="space-y-1 text-sm">
          <SidebarItem icon={<Star size={18} />} label="我的收藏" />
          <SidebarItem icon={<Settings size={18} />} label="设置" onClick={onOpenSettings} />
        </nav>

        <div className="h-px bg-line" />

        <section>
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <Clock3 size={16} />
            <span>最近文件</span>
          </div>
          {documentLibraryError && (
            <div className="mb-3 rounded-md border border-[#f0c6c6] bg-[#fff5f5] px-3 py-2 text-xs leading-5 text-[#9f3434]">
              {documentLibraryError}
            </div>
          )}
          <div className="max-h-[260px] space-y-2 overflow-auto pr-1">
            {documents.length === 0 ? (
              <div className="rounded-md border border-dashed border-line px-3 py-4 text-xs leading-5 text-muted">
                还没有历史文档。上传 PDF 后会出现在这里。
              </div>
            ) : (
              documents.map((item) => (
                <DocumentLibraryItem
                  key={item.id}
                  document={item}
                  isActive={item.id === activeDocumentId}
                  isOpening={item.id === openingDocumentId}
                  isDeleting={item.id === deletingDocumentId}
                  onOpen={onOpenDocument}
                  onDelete={onDeleteDocument}
                />
              ))
            )}
          </div>
        </section>

        <div className="h-px bg-line" />

        <section>
          <h2 className="mb-4 text-sm font-semibold">文档大纲</h2>
          <div className="space-y-2 text-sm">
            {sampleOutline.map((item) => (
              <button
                key={item.label}
                className={`flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left ${
                  item.active ? "text-brand" : "text-[#303747]"
                }`}
                style={{ paddingLeft: item.level === 2 ? 28 : 8 }}
              >
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </aside>
  );
}

/**
 * 左侧导航项。
 * 统一图标和文字布局，避免每个导航入口重复 Tailwind 结构。
 */
function SidebarItem({
  icon,
  label,
  onClick
}: {
  icon: React.ReactNode;
  label: string;
  onClick?: () => void;
}) {
  return (
    <button
      className="flex h-10 w-full items-center gap-3 rounded-md px-2 text-[#303747] transition hover:bg-white"
      onClick={onClick}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function DocumentLibraryItem({
  document,
  isActive,
  isOpening,
  isDeleting,
  onOpen,
  onDelete
}: {
  document: Document;
  isActive: boolean;
  isOpening: boolean;
  isDeleting: boolean;
  onOpen: (documentId: string) => void;
  onDelete: (documentId: string) => void;
}) {
  const statusLabel = getDocumentLibraryStatus(document);

  return (
    <div
      className={`group rounded-md border px-2.5 py-2 transition ${
        isActive ? "border-brand bg-white" : "border-line bg-transparent hover:bg-white"
      }`}
    >
      <div className="flex min-w-0 items-start gap-2">
        <button
          className="min-w-0 flex-1 text-left"
          disabled={isOpening || isDeleting}
          onClick={() => onOpen(document.id)}
        >
          <div className="truncate text-sm font-medium text-[#202232]">
            {document.title}
          </div>
          <div className="mt-1 flex min-w-0 items-center gap-2 text-xs text-muted">
            <span className="shrink-0">{statusLabel}</span>
            <span className="min-w-0 truncate">{formatDocumentDate(document.createdAt)}</span>
          </div>
        </button>
        <button
          className="flex size-7 shrink-0 items-center justify-center rounded text-muted opacity-70 hover:bg-panel hover:text-[#9f3434] group-hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-30"
          disabled={isOpening || isDeleting}
          onClick={() => onDelete(document.id)}
          aria-label={`删除 ${document.title}`}
          title="删除"
        >
          <Trash2 size={14} />
        </button>
      </div>
      {(isOpening || isDeleting) && (
        <div className="mt-1 text-xs text-muted">
          {isDeleting ? "删除中..." : "打开中..."}
        </div>
      )}
    </div>
  );
}

function getDocumentLibraryStatus(document: Document): string {
  if (document.status === "ready") {
    return document.pageCount ? `${document.pageCount} 页` : "已就绪";
  }
  if (document.status === "failed") {
    return "索引失败";
  }
  if (document.status === "indexing") {
    return "索引中";
  }
  return "已上传";
}

function formatDocumentDate(value: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

/**
 * PDF 阅读工作区。
 * 承载真实 PDF.js 阅读器、缩放控制和当前页状态显示。
 */
function PDFWorkspace({
  document,
  file,
  scale,
  targetPage,
  pageState,
  onScaleChange,
  onPageChange,
  onSelectionChange
}: {
  document: Document | null;
  file: File | null;
  scale: number;
  targetPage: number | null;
  pageState: { page: number; pageCount: number };
  onScaleChange: (scale: number) => void;
  onPageChange: (page: number, pageCount: number) => void;
  onSelectionChange: (selection: SelectionContext) => void;
}) {
  return (
    <section className="flex min-h-0 min-w-0 flex-col bg-white">
      <header className="flex h-16 items-center justify-between border-b border-line px-8">
        <div className="flex min-w-0 items-center gap-3">
          <span className="truncate text-sm font-medium">
            {document?.fileName ?? file?.name ?? "未打开 PDF"}
          </span>
          {document && (
            <span className="rounded border border-line px-2 py-1 text-xs text-muted">
              {document.status}
            </span>
          )}
        </div>
        <div className="flex items-center gap-5 text-sm text-[#202232]">
          <span>
            {pageState.page || 0} / {pageState.pageCount || 0}
          </span>
          <button
            className="rounded p-1 hover:bg-panel"
            aria-label="Zoom out"
            onClick={() => onScaleChange(Math.max(0.65, Number((scale - 0.1).toFixed(2))))}
          >
            <Minus size={16} />
          </button>
          <button
            className="rounded p-1 hover:bg-panel"
            aria-label="Zoom in"
            onClick={() => onScaleChange(Math.min(2.2, Number((scale + 0.1).toFixed(2))))}
          >
            <Plus size={16} />
          </button>
          <span className="rounded-md border border-line px-3 py-1.5">
            {Math.round(scale * 100)}%
          </span>
          <button className="rounded p-1 hover:bg-panel" aria-label="Search">
            <Search size={17} />
          </button>
        </div>
      </header>

      <div className="relative min-h-0 flex-1">
        <PDFViewer
          file={file}
          scale={scale}
          targetPage={targetPage}
          onPageChange={onPageChange}
          onSelectionChange={onSelectionChange}
        />
      </div>
    </section>
  );
}

/**
 * AI 助手面板 props。
 * 由主组件提供当前文档、消息列表、输入框状态和发送回调。
 */
interface AssistantProps {
  document: Document | null;
  messages: ChatMessage[];
  paperCard: PaperCard | null;
  draft: string;
  activeSelections: SelectionContext[];
  isSending: boolean;
  isDocumentReady: boolean;
  onDraftChange: (value: string) => void;
  onRemoveSelection: (index: number) => void;
  onSend: () => void;
  onGeneratePaperCard: () => void;
  onCitationClick: (page: number) => void;
}

/**
 * 右侧 AI 助手面板。
 * 展示推荐问题、用户/助手消息和 citation 标签，并把输入提交交给 App 统一处理。
 */
function AIAssistantPanel({
  document,
  messages,
  paperCard,
  draft,
  activeSelections,
  isSending,
  isDocumentReady,
  onDraftChange,
  onRemoveSelection,
  onSend,
  onGeneratePaperCard,
  onCitationClick
}: AssistantProps) {
  const statusMessage = getAssistantStatusMessage(document);

  return (
    <aside className="flex min-h-0 min-w-0 flex-col border-l border-line bg-white">
      <header className="flex h-16 items-center justify-between border-b border-line px-6">
        <div className="text-sm font-semibold">AI 助手</div>
        <div className="text-xs text-muted">{document?.status ?? "no document"}</div>
      </header>

      <div className="flex-1 space-y-5 overflow-auto px-5 py-6">
        <div className="rounded-lg border border-line bg-white p-4">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-full bg-[#ecebff] text-brand">
              <Bot size={20} />
            </div>
            <div>
              <div className="text-sm font-semibold">你好，我是你的 AI 阅读助手</div>
              <div className="mt-1 text-sm text-muted">
                {statusMessage}
              </div>
            </div>
          </div>
          <div className="grid gap-2">
            {["这篇论文的主要创新点是什么？", "解释 Transformer 架构", "总结当前论文的方法部分", "这篇文章有什么局限？"].map(
              (prompt) => (
                <button
                  key={prompt}
                  className="rounded-md border border-line px-3 py-2 text-left text-sm hover:border-brand"
                  onClick={() => onDraftChange(prompt)}
                >
                  {prompt}
                </button>
              )
            )}
          </div>
          <button
            className="mt-3 flex h-10 w-full items-center justify-center rounded-md bg-[#202232] text-sm font-semibold text-white transition hover:bg-[#2b2e42] disabled:cursor-not-allowed disabled:opacity-60"
            disabled={!isDocumentReady || isSending}
            onClick={() => void onGeneratePaperCard()}
          >
            生成论文卡片
          </button>
        </div>

        {paperCard && (
          <PaperCardPanel card={paperCard} onCitationClick={onCitationClick} />
        )}

        {messages.map((message) => (
          <div
            key={message.id}
            className={`rounded-lg border p-4 text-sm leading-6 ${
              message.role === "user"
                ? "ml-10 border-brand bg-brand text-white"
                : "mr-7 border-line bg-white"
            }`}
          >
            <p>{message.content}</p>
            {message.citations.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {message.citations.map((citation, index) => (
                  <button
                    key={`${message.id}-${index}-${citation.page}-${citation.chunkId ?? citation.quote ?? "citation"}`}
                    className="rounded border border-line bg-panel px-2 py-1 text-xs text-[#303747] hover:border-brand hover:text-brand"
                    onClick={() => onCitationClick(citation.page)}
                  >
                    p.{citation.page} {citation.sectionTitle}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="border-t border-line p-5">
        <div className="rounded-lg border border-line bg-white p-2">
          {activeSelections.length > 0 && (
            <SelectionReferenceChips
              selections={activeSelections}
              onRemove={onRemoveSelection}
            />
          )}
          <div className="flex items-end gap-3">
            <textarea
              className="max-h-40 min-h-[96px] min-w-0 flex-1 resize-none px-2 py-2 text-sm leading-6 outline-none"
              value={draft}
              placeholder="有什么问题尽管问我..."
              onChange={(event) => onDraftChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && isDocumentReady) {
                  event.preventDefault();
                  void onSend();
                }
              }}
            />
            <button
              className="flex size-10 items-center justify-center rounded-md bg-brand text-white disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!isDocumentReady || !draft.trim() || isSending}
              onClick={() => void onSend()}
              aria-label="Send"
            >
              <Send size={18} />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}

function SelectionReferenceChips({
  selections,
  onRemove
}: {
  selections: SelectionContext[];
  onRemove: (index: number) => void;
}) {
  return (
    <div className="mb-2 flex flex-wrap gap-2 px-1 pt-1">
      {selections.map((selection, index) => (
        <div
          key={`${selection.page}-${selection.text}`}
          className="flex h-7 items-center gap-1.5 rounded-full border border-line bg-panel pl-2.5 pr-1 text-xs font-medium text-[#303747]"
        >
          <span>
            引用 {index + 1} · p.{selection.page}
          </span>
          <button
            className="flex size-5 shrink-0 items-center justify-center rounded-full text-muted hover:bg-white hover:text-[#202232]"
            onClick={() => onRemove(index)}
            aria-label={`删除引用 ${index + 1}`}
          >
            <X size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}

/**
 * 论文卡片面板。
 * 展示结构化摘要，并保留每个章节的引用跳转入口。
 */
function PaperCardPanel({
  card,
  onCitationClick
}: {
  card: PaperCard;
  onCitationClick: (page: number) => void;
}) {
  const sections = [
    card.researchQuestion,
    card.contributions,
    card.method,
    card.experiments,
    card.limitations,
    card.recommendedSections
  ];

  return (
    <section className="rounded-lg border border-line bg-[#fbfbfd] p-4">
      <div className="mb-3 text-sm font-semibold">论文卡片 · {card.title}</div>
      <div className="space-y-3">
        {sections.map((section) => (
          <div key={section.title} className="rounded-md border border-line bg-white p-3">
            <div className="text-xs font-semibold text-brand">{section.title}</div>
            <p className="mt-2 text-sm leading-6 text-[#303747]">{section.content}</p>
            {section.citations.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {section.citations.map((citation, index) => (
                  <button
                    key={`${section.title}-${index}-${citation.page}-${citation.chunkId ?? citation.quote ?? "citation"}`}
                    className="rounded border border-line bg-panel px-2 py-1 text-xs text-[#303747] hover:border-brand hover:text-brand"
                    onClick={() => onCitationClick(citation.page)}
                  >
                    p.{citation.page}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * AI 模型设置表单状态。
 * apiKey 是用户当前输入的临时值，已保存密钥只通过 hasApiKey 提示，不回填明文。
 */
interface LlmSettingsForm {
  providerId: LlmProviderId;
  protocol: "openai-compatible" | "custom";
  apiStyle: "chat-completions" | "responses";
  baseUrl: string;
  chatModel: string;
  reasoningModel: string;
  longContextModel: string;
  embeddingModel: string;
  rerankModel: string;
  apiKey: string;
  clearApiKey: boolean;
  hasApiKey: boolean;
}

/**
 * 模型设置弹窗 props。
 * 上层负责 API 调用和状态持久化，弹窗只处理表单输入和用户动作。
 */
interface SettingsDialogProps {
  presets: LlmProviderPreset[];
  form: LlmSettingsForm;
  status: string | null;
  isSaving: boolean;
  isTesting: boolean;
  onClose: () => void;
  onProviderChange: (providerId: LlmProviderId) => void;
  onFormChange: React.Dispatch<React.SetStateAction<LlmSettingsForm>>;
  onSave: () => void;
  onTest: () => void;
}

/**
 * AI 模型设置弹窗。
 * 允许用户选择国产模型预设，也允许覆盖 Base URL、模型名和 API Key。
 */
function SettingsDialog({
  presets,
  form,
  status,
  isSaving,
  isTesting,
  onClose,
  onProviderChange,
  onFormChange,
  onSave,
  onTest
}: SettingsDialogProps) {
  const activePreset = presets.find((preset) => preset.id === form.providerId);

  /** 更新单个表单字段，避免每个 input 重复展开状态对象。 */
  function updateField<K extends keyof LlmSettingsForm>(key: K, value: LlmSettingsForm[K]) {
    onFormChange((current) => ({ ...current, [key]: value }));
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/35 px-6">
      <section className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg bg-white shadow-[0_24px_80px_rgba(15,23,42,0.22)]">
        <header className="flex h-16 items-center justify-between border-b border-line px-6">
          <div>
            <div className="text-sm font-semibold">AI 模型设置</div>
            <div className="mt-1 text-xs text-muted">
              选择国产模型或自定义 OpenAI-compatible 接口
            </div>
          </div>
          <button
            className="rounded-md border border-line px-3 py-1.5 text-sm hover:border-brand"
            onClick={onClose}
          >
            关闭
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-auto px-6 py-5">
          <div className="grid gap-4 md:grid-cols-[220px_1fr]">
            <aside className="space-y-2">
              {presets.map((preset) => (
                <button
                  key={preset.id}
                  className={`w-full rounded-md border px-3 py-2 text-left text-sm transition ${
                    form.providerId === preset.id
                      ? "border-brand bg-[#f1efff] text-brand"
                      : "border-line hover:border-brand"
                  }`}
                  onClick={() => onProviderChange(preset.id)}
                >
                  <div className="font-semibold">{preset.name}</div>
                  <div className="mt-0.5 text-xs text-muted">{preset.vendor}</div>
                </button>
              ))}
            </aside>

            <div className="space-y-4">
              {activePreset && (
                <div className="rounded-md border border-line bg-[#fbfbfd] p-3 text-sm leading-6 text-[#303747]">
                  {activePreset.note}
                  <div className="mt-2 flex flex-wrap gap-2 text-xs">
                    {activePreset.supportsStreaming && <CapabilityTag label="流式" />}
                    {activePreset.supportsToolCalls && <CapabilityTag label="工具调用" />}
                    {activePreset.supportsVision && <CapabilityTag label="视觉" />}
                    {activePreset.supportsEmbedding && <CapabilityTag label="Embedding" />}
                  </div>
                </div>
              )}

                <FieldLabel label="Base URL">
                <input
                  className="h-10 w-full rounded-md border border-line px-3 text-sm outline-none focus:border-brand"
                  value={form.baseUrl}
                  onChange={(event) => updateField("baseUrl", event.target.value)}
                />
              </FieldLabel>

              <FieldLabel label="API 类型">
                <input
                  className="h-10 w-full rounded-md border border-line bg-[#fbfbfd] px-3 text-sm text-muted outline-none"
                  value={form.apiStyle === "responses" ? "Responses API" : "Chat Completions"}
                  readOnly
                />
              </FieldLabel>

              <div className="grid gap-4 md:grid-cols-2">
                <FieldLabel label="聊天模型">
                  <input
                    className="h-10 w-full rounded-md border border-line px-3 text-sm outline-none focus:border-brand"
                    value={form.chatModel}
                    onChange={(event) => updateField("chatModel", event.target.value)}
                  />
                </FieldLabel>
                <FieldLabel label="推理模型">
                  <input
                    className="h-10 w-full rounded-md border border-line px-3 text-sm outline-none focus:border-brand"
                    value={form.reasoningModel}
                    placeholder="为空则复用聊天模型"
                    onChange={(event) => updateField("reasoningModel", event.target.value)}
                  />
                </FieldLabel>
                <FieldLabel label="长上下文模型">
                  <input
                    className="h-10 w-full rounded-md border border-line px-3 text-sm outline-none focus:border-brand"
                    value={form.longContextModel}
                    placeholder="用于论文卡片和全文总结"
                    onChange={(event) => updateField("longContextModel", event.target.value)}
                  />
                </FieldLabel>
                <FieldLabel label="Embedding 模型">
                  <input
                    className="h-10 w-full rounded-md border border-line px-3 text-sm outline-none focus:border-brand"
                    value={form.embeddingModel}
                    placeholder="后续 RAG 向量检索使用"
                    onChange={(event) => updateField("embeddingModel", event.target.value)}
                  />
                </FieldLabel>
              </div>

              <FieldLabel label="API Key">
                <input
                  className="h-10 w-full rounded-md border border-line px-3 text-sm outline-none focus:border-brand"
                  type="password"
                  value={form.apiKey}
                  placeholder={form.hasApiKey ? "已保存密钥；留空表示继续使用" : "请输入供应商 API Key"}
                  onChange={(event) => updateField("apiKey", event.target.value)}
                />
              </FieldLabel>

              <label className="flex items-center gap-2 text-sm text-[#303747]">
                <input
                  type="checkbox"
                  checked={form.clearApiKey}
                  onChange={(event) => updateField("clearApiKey", event.target.checked)}
                />
                删除已保存 API Key
              </label>

              {status && (
                <div className="rounded-md border border-line bg-[#fbfbfd] px-3 py-2 text-sm leading-6 text-[#303747]">
                  {status}
                </div>
              )}
            </div>
          </div>
        </div>

        <footer className="flex h-16 items-center justify-end gap-3 border-t border-line px-6">
          <button
            className="rounded-md border border-line px-4 py-2 text-sm hover:border-brand disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isTesting}
            onClick={onTest}
          >
            {isTesting ? "测试中..." : "测试连接"}
          </button>
          <button
            className="rounded-md bg-[#202232] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2b2e42] disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isSaving}
            onClick={onSave}
          >
            {isSaving ? "保存中..." : "保存配置"}
          </button>
        </footer>
      </section>
    </div>
  );
}

/**
 * 模型能力标签。
 * 用简短标签提示供应商是否适合流式、工具调用、视觉或 embedding 场景。
 */
function CapabilityTag({ label }: { label: string }) {
  return (
    <span className="rounded border border-line bg-white px-2 py-0.5 text-[#303747]">
      {label}
    </span>
  );
}

/**
 * 表单字段标签容器。
 * 统一设置页字段间距和标签样式，避免每个字段重复布局代码。
 */
function FieldLabel({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold text-[#303747]">{label}</span>
      {children}
    </label>
  );
}

/**
 * 创建空模型设置表单。
 * 在后端配置尚未加载时提供稳定默认值，防止设置弹窗渲染时出现空引用。
 */
function createEmptyLlmForm(): LlmSettingsForm {
  return {
    providerId: "deepseek",
    protocol: "openai-compatible",
    apiStyle: "chat-completions",
    baseUrl: "https://api.deepseek.com",
    chatModel: "deepseek-chat",
    reasoningModel: "deepseek-reasoner",
    longContextModel: "deepseek-chat",
    embeddingModel: "",
    rerankModel: "",
    apiKey: "",
    clearApiKey: false,
    hasApiKey: false
  };
}

/**
 * 把后端脱敏配置转换为前端表单状态。
 * API Key 不回填，避免用户打开设置页时暴露本地已保存密钥。
 */
function toLlmSettingsForm(settings: LlmSettings): LlmSettingsForm {
  return {
    providerId: settings.providerId,
    protocol: settings.protocol,
    apiStyle: settings.apiStyle,
    baseUrl: settings.baseUrl,
    chatModel: settings.chatModel,
    reasoningModel: settings.reasoningModel ?? "",
    longContextModel: settings.longContextModel ?? "",
    embeddingModel: settings.embeddingModel ?? "",
    rerankModel: settings.rerankModel ?? "",
    apiKey: "",
    clearApiKey: false,
    hasApiKey: settings.hasApiKey
  };
}

/**
 * 把前端表单转换为保存请求。
 * 空字符串会在后端归一化为未配置，apiKey 为空时后端保留已有密钥。
 */
function toSaveLlmSettingsRequest(form: LlmSettingsForm) {
  return {
    providerId: form.providerId,
    protocol: form.protocol,
    apiStyle: form.apiStyle,
    baseUrl: form.baseUrl,
    chatModel: form.chatModel,
    reasoningModel: form.reasoningModel,
    longContextModel: form.longContextModel,
    embeddingModel: form.embeddingModel,
    rerankModel: form.rerankModel,
    apiKey: form.apiKey || undefined,
    clearApiKey: form.clearApiKey
  };
}
