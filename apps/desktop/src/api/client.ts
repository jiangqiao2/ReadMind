import type {
  ChatMessage,
  ChatSession,
  CreateChatSessionRequest,
  CreateDocumentRequest,
  CreateDocumentResponse,
  Document,
  DocumentPageText,
  DocumentStatusResponse,
  GeneratePaperCardResponse,
  HealthResponse,
  LlmProviderPreset,
  LlmSettings,
  SelectionActionRequest,
  SelectionActionResponse,
  SendChatMessageRequest,
  SendChatMessageResponse,
  SaveLlmSettingsRequest,
  SaveLlmSettingsResponse,
  TestLlmSettingsRequest,
  TestLlmSettingsResponse,
  UploadUrlRequest,
  UploadDocumentResponse,
  UploadUrlResponse
} from "@readmind/shared";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:4000";

/**
 * 统一的后端请求入口。
 * 桌面端所有 API 调用都经过这里，保证 JSON header、错误处理和返回类型约束保持一致。
 */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init?.headers
    }
  });

  if (!response.ok) {
    throw new Error(`API request failed: ${response.status} ${response.statusText}`);
  }

  return response.json() as Promise<T>;
}

/**
 * ReadMind 桌面端 API client。
 * 方法返回 shared 包中的 DTO 类型，避免前端和 NestJS 后端接口结构漂移。
 */
export const apiClient = {
  /** 检查后端连通性，用于左侧栏展示 API 在线状态。 */
  health: () => request<HealthResponse>("/health"),
  /** 申请 PDF 上传地址，当前后端返回 mock 对象存储 URL。 */
  createUploadUrl: (body: UploadUrlRequest) =>
    request<UploadUrlResponse>("/documents/upload-url", {
      method: "POST",
      body: JSON.stringify(body)
    }),
  /** 创建云端文档记录，后续会触发真实索引任务。 */
  createDocument: (body: CreateDocumentRequest) =>
    request<CreateDocumentResponse>("/documents", {
      method: "POST",
      body: JSON.stringify(body)
    }),
  /** 直接上传 PDF 文件到本地开发后端，并触发索引流程。 */
  uploadDocument: async (file: File) => {
    const formData = new FormData();
    formData.append("file", file);

    const response = await fetch(`${API_BASE_URL}/documents/upload`, {
      method: "POST",
      body: formData
    });

    if (!response.ok) {
      throw new Error(`PDF upload failed: ${response.status} ${response.statusText}`);
    }

    return response.json() as Promise<UploadDocumentResponse>;
  },
  /** 读取文档摘要，用于恢复阅读页标题和索引状态。 */
  getDocument: (id: string) => request<Document>(`/documents/${id}`),
  /** 查询文档索引状态，用于打开论文后的后台就绪提示。 */
  getDocumentStatus: (id: string) =>
    request<DocumentStatusResponse>(`/documents/${id}/status`),
  /** 读取指定页文本，后续当前页问答会用它构造上下文。 */
  getPageText: (documentId: string, page: number) =>
    request<DocumentPageText>(`/documents/${documentId}/pages/${page}/text`),
  /** 创建绑定单篇论文的阅读会话。 */
  createChatSession: (body: CreateChatSessionRequest) =>
    request<ChatSession>("/chat/sessions", {
      method: "POST",
      body: JSON.stringify(body)
    }),
  /** 发送用户问题并接收 Agent 生成的助手消息。 */
  sendChatMessage: (sessionId: string, body: SendChatMessageRequest) =>
    request<SendChatMessageResponse>(`/chat/sessions/${sessionId}/messages`, {
      method: "POST",
      body: JSON.stringify(body)
    }),
  /** 对 PDF 选区执行解释、翻译、总结或做笔记动作。 */
  runSelectionAction: (body: SelectionActionRequest) =>
    request<SelectionActionResponse>("/chat/selection-action", {
      method: "POST",
      body: JSON.stringify(body)
    }),
  /** 生成结构化论文卡片，用于快速理解研究问题、贡献、方法和局限。 */
  generatePaperCard: (documentId: string) =>
    request<GeneratePaperCardResponse>("/chat/paper-card", {
      method: "POST",
      body: JSON.stringify({ documentId })
    }),
  /** 拉取会话历史消息，后续可用于重新打开文档时恢复右侧 AI 面板。 */
  getChatMessages: (sessionId: string) =>
    request<ChatMessage[]>(`/chat/sessions/${sessionId}/messages`),
  /** 获取内置国产模型供应商预设，用于设置页渲染可选模型。 */
  getLlmProviderPresets: () =>
    request<LlmProviderPreset[]>("/settings/llm/providers"),
  /** 获取当前 AI 模型配置；API Key 只返回 hasApiKey，不返回明文。 */
  getLlmSettings: () => request<LlmSettings>("/settings/llm"),
  /** 保存当前 AI 模型配置，保存后后端模型调用会立即使用新配置。 */
  saveLlmSettings: (body: SaveLlmSettingsRequest) =>
    request<SaveLlmSettingsResponse>("/settings/llm", {
      method: "POST",
      body: JSON.stringify(body)
    }),
  /** 测试 AI 模型连接，可用于测试尚未保存的临时表单值。 */
  testLlmSettings: (body?: TestLlmSettingsRequest) =>
    request<TestLlmSettingsResponse>("/settings/llm/test", {
      method: "POST",
      body: JSON.stringify(body ?? {})
    })
};
