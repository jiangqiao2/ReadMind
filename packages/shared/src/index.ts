import { z } from "zod";

/**
 * 文档索引生命周期状态。
 * 前端用它展示上传、索引中、可问答和失败状态；后端用它控制是否允许进入 RAG/Agent 流程。
 */
export const DocumentStatusSchema = z.enum([
  "uploaded",
  "indexing",
  "ready",
  "failed"
]);

/**
 * AI 回答中的原文引用位置。
 * citation 是论文阅读助手可信度的核心，后续点击引用时会用 documentId/page/chunkId 回跳 PDF。
 */
export const CitationSchema = z.object({
  /** 引用所属文档，保证多文档场景下不会跳错论文。 */
  documentId: z.string(),
  /** 引用所在页码，使用从 1 开始的 PDF 页码。 */
  page: z.number().int().positive(),
  /** 引用命中的文本块，后续用于精确定位和高亮。 */
  chunkId: z.string().optional(),
  /** 引用所属章节标题，用于在 AI 面板里给用户快速判断上下文。 */
  sectionTitle: z.string().optional(),
  /** 用于展示的短原文片段，不承载完整上下文。 */
  quote: z.string().optional()
});

/**
 * 健康检查响应。
 * 桌面端启动时调用该接口，用于提示后端连接状态。
 */
export const HealthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.string(),
  timestamp: z.string()
});

/**
 * 申请云端 PDF 上传地址的请求。
 * 当前 scaffold 返回 mock 地址，后续会替换为 S3/R2/OSS 预签名上传 URL。
 */
export const UploadUrlRequestSchema = z.object({
  /** 用户选择的原始文件名，用于生成 storageKey 和 UI 展示。 */
  fileName: z.string().min(1),
  /** 上传文件 MIME 类型，MVP 默认只处理 PDF。 */
  contentType: z.string().default("application/pdf"),
  /** 文件大小，后续用于上传限制、计费和索引任务预估。 */
  sizeBytes: z.number().int().positive().optional()
});

/**
 * 云端上传地址响应。
 * 前端拿到 uploadUrl 后上传文件，再用 storageKey 创建文档记录。
 */
export const UploadUrlResponseSchema = z.object({
  uploadUrl: z.string().url(),
  storageKey: z.string(),
  expiresInSeconds: z.number().int().positive()
});

/**
 * 创建文档记录的请求。
 * 表示文件已经进入对象存储，后端可以开始创建索引任务。
 */
export const CreateDocumentRequestSchema = z.object({
  title: z.string().min(1),
  fileName: z.string().min(1),
  storageKey: z.string().min(1),
  sizeBytes: z.number().int().positive().optional()
});

/**
 * 文档摘要信息。
 * 桌面端文档列表、阅读区标题和索引状态轮询都使用这份结构。
 */
export const DocumentSchema = z.object({
  id: z.string(),
  title: z.string(),
  fileName: z.string(),
  status: DocumentStatusSchema,
  pageCount: z.number().int().nonnegative().optional(),
  indexingError: z.string().optional(),
  indexedAt: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string()
});

/** 文档列表响应，用于桌面端左侧历史文档库。 */
export const DocumentListResponseSchema = z.object({
  documents: z.array(DocumentSchema)
});

/**
 * 本地开发上传 PDF 的响应。
 * 这个接口由后端直接接收文件、保存本地并启动索引，后续可替换为对象存储上传。
 */
export const UploadDocumentResponseSchema = z.object({
  document: DocumentSchema
});

/**
 * 文档索引状态响应。
 * 前端轮询该结构，决定是否展示“全文问答已就绪”。
 */
export const DocumentStatusResponseSchema = z.object({
  id: z.string(),
  status: DocumentStatusSchema,
  pageCount: z.number().int().nonnegative().optional(),
  indexingError: z.string().optional(),
  indexedAt: z.string().optional(),
  updatedAt: z.string()
});

/**
 * PDF 单页文本响应。
 * AI 选区解释和当前页问答会用它补充页内上下文。
 */
export const DocumentPageTextSchema = z.object({
  documentId: z.string(),
  page: z.number().int().positive(),
  text: z.string()
});

/** 创建文档接口响应，保留包裹层便于后续同时返回索引任务信息。 */
export const CreateDocumentResponseSchema = z.object({
  document: DocumentSchema
});

/** 删除文档响应。 */
export const DeleteDocumentResponseSchema = z.object({
  id: z.string(),
  deleted: z.literal(true)
});

/**
 * 阅读对话会话。
 * 一个 session 绑定一个 document，承载用户在同一篇论文下的一组连续问答。
 */
export const ChatSessionSchema = z.object({
  id: z.string(),
  documentId: z.string(),
  title: z.string(),
  createdAt: z.string()
});

/**
 * 创建对话会话请求。
 * title 可选，后续可由 Agent 根据首个问题自动生成。
 */
export const CreateChatSessionRequestSchema = z.object({
  documentId: z.string(),
  title: z.string().optional()
});

/** 聊天消息角色，和主流 LLM 对话协议保持一致。 */
export const ChatMessageRoleSchema = z.enum(["user", "assistant", "system"]);

/**
 * 聊天消息。
 * assistant 消息可以带 citations，user/system 消息通常不带引用。
 */
export const ChatMessageSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  role: ChatMessageRoleSchema,
  content: z.string(),
  citations: z.array(CitationSchema).default([]),
  createdAt: z.string()
});

/** 文档最近阅读会话及消息，用于重新打开历史文档时恢复 AI 面板。 */
export const DocumentSessionResponseSchema = z.object({
  session: ChatSessionSchema.nullable(),
  messages: z.array(ChatMessageSchema)
});

/**
 * 用户在 PDF 中选中的文本上下文。
 * 用于“解释这段话”这类局部任务，避免全文检索带来不必要的噪声。
 */
export const SelectionContextSchema = z.object({
  page: z.number().int().positive(),
  text: z.string().min(1),
  boundingBox: z
    .object({
      x: z.number(),
      y: z.number(),
      width: z.number(),
      height: z.number()
    })
    .optional()
});

/**
 * 发送聊天消息请求。
 * documentId 明确问题作用域，selections 用于多段选区追问；selection 保留为旧客户端兼容入口。
 */
export const SendChatMessageRequestSchema = z.object({
  documentId: z.string(),
  message: z.string().min(1),
  mode: z.enum(["selection", "page", "document"]).default("document"),
  selections: z.array(SelectionContextSchema).optional(),
  selection: SelectionContextSchema.optional()
});

/**
 * 发送聊天消息响应。
 * 后端一次返回用户消息和助手消息，方便前端保持对话顺序一致。
 */
export const SendChatMessageResponseSchema = z.object({
  userMessage: ChatMessageSchema,
  assistantMessage: ChatMessageSchema
});

/**
 * 论文卡片的单个结构化章节。
 * 每个章节都允许附带 citation，保证总结结论可以追溯到论文原文。
 */
export const PaperCardSectionSchema = z.object({
  title: z.string(),
  content: z.string(),
  citations: z.array(CitationSchema).default([])
});

/**
 * 论文卡片。
 * 面向学生/研究生快速建立论文认知，覆盖研究问题、贡献、方法、实验和局限。
 */
export const PaperCardSchema = z.object({
  documentId: z.string(),
  title: z.string(),
  researchQuestion: PaperCardSectionSchema,
  contributions: PaperCardSectionSchema,
  method: PaperCardSectionSchema,
  experiments: PaperCardSectionSchema,
  limitations: PaperCardSectionSchema,
  recommendedSections: PaperCardSectionSchema,
  createdAt: z.string()
});

/**
 * 生成论文卡片请求。
 * documentId 是唯一输入，后端通过已索引 chunk 检索和生成结构化卡片。
 */
export const GeneratePaperCardRequestSchema = z.object({
  documentId: z.string()
});

/**
 * 生成论文卡片响应。
 * card 用于专门卡片视图，message 可同步追加到聊天记录。
 */
export const GeneratePaperCardResponseSchema = z.object({
  card: PaperCardSchema,
  message: ChatMessageSchema
});

/**
 * 创建批注请求。
 * 批注绑定文档和页码，后续可扩展到 PDF 坐标范围和高亮区域。
 */
export const CreateAnnotationRequestSchema = z.object({
  documentId: z.string(),
  page: z.number().int().positive(),
  text: z.string().min(1),
  note: z.string().optional(),
  color: z.string().default("#6d5dfc")
});

/**
 * 批注记录。
 * 当前保存文本、页码和颜色，后续接 PDF.js 文本层后再增加 bbox。
 */
export const AnnotationSchema = z.object({
  id: z.string(),
  documentId: z.string(),
  page: z.number().int().positive(),
  text: z.string(),
  note: z.string().optional(),
  color: z.string(),
  createdAt: z.string()
});

/**
 * 可选 AI 模型供应商。
 * preset 供应商用于降低学生配置成本，custom 用于接入学校、公司或私有部署的 OpenAI-compatible 服务。
 */
export const LlmProviderIdSchema = z.enum([
  "deepseek",
  "doubao",
  "qwen",
  "kimi",
  "zhipu",
  "minimax",
  "baidu",
  "hunyuan",
  "spark",
  "custom"
]);

/**
 * 模型供应商协议类型。
 * 第一阶段统一走 OpenAI-compatible chat completions，custom 为后续非兼容协议预留扩展点。
 */
export const LlmProviderProtocolSchema = z.enum(["openai-compatible", "custom"]);

/**
 * 模型 API 调用风格。
 * chat-completions 对应传统 OpenAI 兼容接口，responses 对应火山方舟豆包 Responses API。
 */
export const LlmApiStyleSchema = z.enum(["chat-completions", "responses"]);

/**
 * AI 模型供应商预设。
 * 前端用它渲染可选模型列表，后端用它补齐默认 Base URL、模型名和能力标签。
 */
export const LlmProviderPresetSchema = z.object({
  /** 供应商稳定 id，保存配置时只传 id，不依赖展示名。 */
  id: LlmProviderIdSchema,
  /** 面向用户展示的供应商名称，例如 DeepSeek、豆包、通义千问。 */
  name: z.string(),
  /** 供应商所属平台或云厂商，用于帮助用户识别 API Key 来源。 */
  vendor: z.string(),
  /** 当前接入协议，MVP 主要支持 OpenAI-compatible。 */
  protocol: LlmProviderProtocolSchema,
  /** 供应商实际调用接口风格，用于后端决定请求 /chat/completions 还是 /responses。 */
  apiStyle: LlmApiStyleSchema,
  /** 默认 API Base URL，用户可以在设置页覆盖。 */
  baseUrl: z.string().url(),
  /** 默认聊天模型，用于选区解释和普通问答。 */
  defaultChatModel: z.string(),
  /** 推荐推理模型，用于复杂论文方法分析；没有时为空字符串。 */
  defaultReasoningModel: z.string(),
  /** 推荐长上下文模型，用于全文总结和论文卡片；没有时为空字符串。 */
  defaultLongContextModel: z.string(),
  /** 该 provider 是否通常支持流式输出。 */
  supportsStreaming: z.boolean(),
  /** 该 provider 是否通常支持工具调用。 */
  supportsToolCalls: z.boolean(),
  /** 该 provider 是否通常支持视觉输入，后续用于图表理解。 */
  supportsVision: z.boolean(),
  /** 该 provider 是否提供 embedding 能力，后续用于 pgvector 检索。 */
  supportsEmbedding: z.boolean(),
  /** 给设置页展示的简短使用建议。 */
  note: z.string()
});

/**
 * 用户当前 AI 模型配置。
 * API Key 不通过读取接口明文返回，前端只根据 hasApiKey 判断是否已配置。
 */
export const LlmSettingsSchema = z.object({
  /** 当前选中的模型供应商。 */
  providerId: LlmProviderIdSchema,
  /** 当前接入协议，默认 OpenAI-compatible。 */
  protocol: LlmProviderProtocolSchema.default("openai-compatible"),
  /** 当前模型调用接口风格，影响后端请求路径和响应解析方式。 */
  apiStyle: LlmApiStyleSchema.default("chat-completions"),
  /** 模型 API Base URL。 */
  baseUrl: z.string().url(),
  /** 普通问答和选区解释使用的模型名。 */
  chatModel: z.string().min(1),
  /** 复杂推理使用的模型名，可为空表示复用 chatModel。 */
  reasoningModel: z.string().optional(),
  /** 长上下文任务使用的模型名，可为空表示复用 chatModel。 */
  longContextModel: z.string().optional(),
  /** 后续 RAG 向量化使用的 embedding 模型名。 */
  embeddingModel: z.string().optional(),
  /** 后续检索重排使用的 rerank 模型名。 */
  rerankModel: z.string().optional(),
  /** 是否已有 API Key；读取配置时只返回布尔值，避免泄露密钥。 */
  hasApiKey: z.boolean(),
  /** 配置更新时间，便于前端提示用户当前配置来源。 */
  updatedAt: z.string()
});

/**
 * 保存 AI 模型配置请求。
 * apiKey 为空时表示保留已保存密钥；显式 clearApiKey 用于删除密钥。
 */
export const SaveLlmSettingsRequestSchema = z.object({
  providerId: LlmProviderIdSchema,
  protocol: LlmProviderProtocolSchema.default("openai-compatible"),
  apiStyle: LlmApiStyleSchema.default("chat-completions"),
  baseUrl: z.string().url(),
  chatModel: z.string().min(1),
  reasoningModel: z.string().optional(),
  longContextModel: z.string().optional(),
  embeddingModel: z.string().optional(),
  rerankModel: z.string().optional(),
  apiKey: z.string().optional(),
  clearApiKey: z.boolean().optional()
});

/**
 * 保存 AI 模型配置响应。
 * 返回脱敏后的 settings，前端据此刷新配置页和模型状态。
 */
export const SaveLlmSettingsResponseSchema = z.object({
  settings: LlmSettingsSchema
});

/**
 * AI 模型连接测试请求。
 * 允许测试尚未保存的配置；apiKey 为空时会使用已保存密钥或环境变量密钥。
 */
export const TestLlmSettingsRequestSchema = SaveLlmSettingsRequestSchema.partial()
  .extend({
    providerId: LlmProviderIdSchema.optional(),
    baseUrl: z.string().url().optional(),
    chatModel: z.string().min(1).optional(),
    apiKey: z.string().optional()
  })
  .optional();

/**
 * AI 模型连接测试响应。
 * ok 表示请求到供应商接口并解析到有效回答，message 用于展示失败原因或当前 fallback 状态。
 */
export const TestLlmSettingsResponseSchema = z.object({
  ok: z.boolean(),
  providerId: LlmProviderIdSchema,
  model: z.string(),
  message: z.string(),
  latencyMs: z.number().int().nonnegative().optional()
});

/** 文档索引生命周期类型，由 DocumentStatusSchema 推导，避免前后端状态字符串漂移。 */
export type DocumentStatus = z.infer<typeof DocumentStatusSchema>;
/** AI 回答引用类型，由 CitationSchema 推导，保证引用结构和运行时校验一致。 */
export type Citation = z.infer<typeof CitationSchema>;
/** 健康检查响应类型。 */
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
/** 上传地址申请请求类型。 */
export type UploadUrlRequest = z.infer<typeof UploadUrlRequestSchema>;
/** 上传地址申请响应类型。 */
export type UploadUrlResponse = z.infer<typeof UploadUrlResponseSchema>;
/** 创建文档请求类型。 */
export type CreateDocumentRequest = z.infer<typeof CreateDocumentRequestSchema>;
/** 本地开发上传 PDF 响应类型。 */
export type UploadDocumentResponse = z.infer<typeof UploadDocumentResponseSchema>;
/** 文档摘要类型。 */
export type Document = z.infer<typeof DocumentSchema>;
/** 文档列表响应类型。 */
export type DocumentListResponse = z.infer<typeof DocumentListResponseSchema>;
/** 文档索引状态响应类型。 */
export type DocumentStatusResponse = z.infer<typeof DocumentStatusResponseSchema>;
/** PDF 单页文本响应类型。 */
export type DocumentPageText = z.infer<typeof DocumentPageTextSchema>;
/** 创建文档响应类型。 */
export type CreateDocumentResponse = z.infer<typeof CreateDocumentResponseSchema>;
/** 删除文档响应类型。 */
export type DeleteDocumentResponse = z.infer<typeof DeleteDocumentResponseSchema>;
/** 阅读对话会话类型。 */
export type ChatSession = z.infer<typeof ChatSessionSchema>;
/** 创建阅读对话会话请求类型。 */
export type CreateChatSessionRequest = z.infer<typeof CreateChatSessionRequestSchema>;
/** 聊天消息类型。 */
export type ChatMessage = z.infer<typeof ChatMessageSchema>;
/** 文档最近会话响应类型。 */
export type DocumentSessionResponse = z.infer<typeof DocumentSessionResponseSchema>;
/** PDF 选区上下文类型。 */
export type SelectionContext = z.infer<typeof SelectionContextSchema>;
/** 发送聊天消息请求类型。 */
export type SendChatMessageRequest = z.infer<typeof SendChatMessageRequestSchema>;
/** 发送聊天消息响应类型。 */
export type SendChatMessageResponse = z.infer<typeof SendChatMessageResponseSchema>;
/** 论文卡片章节类型。 */
export type PaperCardSection = z.infer<typeof PaperCardSectionSchema>;
/** 论文卡片类型。 */
export type PaperCard = z.infer<typeof PaperCardSchema>;
/** 生成论文卡片请求类型。 */
export type GeneratePaperCardRequest = z.infer<typeof GeneratePaperCardRequestSchema>;
/** 生成论文卡片响应类型。 */
export type GeneratePaperCardResponse = z.infer<typeof GeneratePaperCardResponseSchema>;
/** 创建批注请求类型。 */
export type CreateAnnotationRequest = z.infer<typeof CreateAnnotationRequestSchema>;
/** 批注记录类型。 */
export type Annotation = z.infer<typeof AnnotationSchema>;
/** AI 模型供应商 id 类型。 */
export type LlmProviderId = z.infer<typeof LlmProviderIdSchema>;
/** AI 模型供应商协议类型。 */
export type LlmProviderProtocol = z.infer<typeof LlmProviderProtocolSchema>;
/** AI 模型 API 调用风格类型。 */
export type LlmApiStyle = z.infer<typeof LlmApiStyleSchema>;
/** AI 模型供应商预设类型。 */
export type LlmProviderPreset = z.infer<typeof LlmProviderPresetSchema>;
/** 用户当前 AI 模型配置类型，读取时不包含 API Key 明文。 */
export type LlmSettings = z.infer<typeof LlmSettingsSchema>;
/** 保存 AI 模型配置请求类型。 */
export type SaveLlmSettingsRequest = z.infer<typeof SaveLlmSettingsRequestSchema>;
/** 保存 AI 模型配置响应类型。 */
export type SaveLlmSettingsResponse = z.infer<typeof SaveLlmSettingsResponseSchema>;
/** 测试 AI 模型配置请求类型。 */
export type TestLlmSettingsRequest = z.infer<typeof TestLlmSettingsRequestSchema>;
/** 测试 AI 模型配置响应类型。 */
export type TestLlmSettingsResponse = z.infer<typeof TestLlmSettingsResponseSchema>;
