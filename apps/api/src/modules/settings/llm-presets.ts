import type { LlmProviderPreset } from "@readmind/shared";

/**
 * ReadMind 内置国产模型供应商预设。
 * 这些预设只承担默认配置和能力提示，不代表强绑定；用户仍可覆盖 Base URL 和模型名。
 */
export const llmProviderPresets: LlmProviderPreset[] = [
  {
    id: "deepseek",
    name: "DeepSeek",
    vendor: "DeepSeek",
    protocol: "openai-compatible",
    apiStyle: "chat-completions",
    baseUrl: "https://api.deepseek.com",
    defaultChatModel: "deepseek-chat",
    defaultReasoningModel: "deepseek-reasoner",
    defaultLongContextModel: "deepseek-chat",
    supportsStreaming: true,
    supportsToolCalls: true,
    supportsVision: false,
    supportsEmbedding: false,
    note: "适合低成本选区解释、全文问答和推理任务，是当前默认推荐。"
  },
  {
    id: "doubao",
    name: "豆包",
    vendor: "火山方舟",
    protocol: "openai-compatible",
    apiStyle: "responses",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    defaultChatModel: "doubao-seed-2-0-pro-260215",
    defaultReasoningModel: "doubao-seed-2-0-pro-260215",
    defaultLongContextModel: "doubao-seed-2-0-pro-260215",
    supportsStreaming: true,
    supportsToolCalls: true,
    supportsVision: true,
    supportsEmbedding: true,
    note: "适合国内 C 端高频问答，后续图表理解和多模态能力也可以优先预留。"
  },
  {
    id: "qwen",
    name: "通义千问",
    vendor: "阿里云百炼",
    protocol: "openai-compatible",
    apiStyle: "chat-completions",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    defaultChatModel: "qwen-plus",
    defaultReasoningModel: "qwen-plus",
    defaultLongContextModel: "qwen-long",
    supportsStreaming: true,
    supportsToolCalls: true,
    supportsVision: true,
    supportsEmbedding: true,
    note: "适合长文档、企业稳定性和阿里云生态用户，论文全文总结可优先试 qwen-long。"
  },
  {
    id: "kimi",
    name: "Kimi",
    vendor: "Moonshot AI",
    protocol: "openai-compatible",
    apiStyle: "chat-completions",
    baseUrl: "https://api.moonshot.cn/v1",
    defaultChatModel: "kimi-k2-0711-preview",
    defaultReasoningModel: "kimi-k2-0711-preview",
    defaultLongContextModel: "kimi-k2.6",
    supportsStreaming: true,
    supportsToolCalls: true,
    supportsVision: true,
    supportsEmbedding: false,
    note: "适合长上下文论文总结、论文卡片和复杂中文解释。"
  },
  {
    id: "zhipu",
    name: "智谱 GLM",
    vendor: "智谱 AI",
    protocol: "openai-compatible",
    apiStyle: "chat-completions",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    defaultChatModel: "glm-4.5",
    defaultReasoningModel: "glm-4.5",
    defaultLongContextModel: "glm-4.5",
    supportsStreaming: true,
    supportsToolCalls: true,
    supportsVision: true,
    supportsEmbedding: true,
    note: "适合后续 Agent、工具调用和复杂推理任务，第一版可作为高级选项。"
  },
  {
    id: "minimax",
    name: "MiniMax",
    vendor: "MiniMax",
    protocol: "openai-compatible",
    apiStyle: "chat-completions",
    baseUrl: "https://api.minimax.chat/v1",
    defaultChatModel: "MiniMax-M1",
    defaultReasoningModel: "MiniMax-M1",
    defaultLongContextModel: "MiniMax-Text-01",
    supportsStreaming: true,
    supportsToolCalls: true,
    supportsVision: true,
    supportsEmbedding: false,
    note: "适合对话和长文本能力扩展，建议放在第二批验证。"
  },
  {
    id: "baidu",
    name: "文心千帆",
    vendor: "百度智能云",
    protocol: "openai-compatible",
    apiStyle: "chat-completions",
    baseUrl: "https://qianfan.baidubce.com/v2",
    defaultChatModel: "ernie-4.5-turbo-128k",
    defaultReasoningModel: "ernie-x1-turbo-32k",
    defaultLongContextModel: "ernie-4.5-turbo-128k",
    supportsStreaming: true,
    supportsToolCalls: true,
    supportsVision: true,
    supportsEmbedding: true,
    note: "适合百度云生态和企业合规场景，个人用户可后置配置。"
  },
  {
    id: "hunyuan",
    name: "腾讯混元",
    vendor: "腾讯云",
    protocol: "openai-compatible",
    apiStyle: "chat-completions",
    baseUrl: "https://api.hunyuan.cloud.tencent.com/v1",
    defaultChatModel: "hunyuan-turbos-latest",
    defaultReasoningModel: "hunyuan-t1-latest",
    defaultLongContextModel: "hunyuan-turbos-latest",
    supportsStreaming: true,
    supportsToolCalls: true,
    supportsVision: true,
    supportsEmbedding: true,
    note: "适合腾讯云生态用户和企业部署，MVP 中作为可选供应商。"
  },
  {
    id: "spark",
    name: "讯飞星火",
    vendor: "科大讯飞",
    protocol: "openai-compatible",
    apiStyle: "chat-completions",
    baseUrl: "https://spark-api-open.xf-yun.com/v1",
    defaultChatModel: "generalv4.5",
    defaultReasoningModel: "generalv4.5",
    defaultLongContextModel: "generalv4.5",
    supportsStreaming: true,
    supportsToolCalls: false,
    supportsVision: false,
    supportsEmbedding: false,
    note: "教育场景品牌认知较强，可作为后续中文学习解释方向的补充。"
  },
  {
    id: "custom",
    name: "自定义兼容接口",
    vendor: "自定义",
    protocol: "openai-compatible",
    apiStyle: "chat-completions",
    baseUrl: "http://localhost:8000/v1",
    defaultChatModel: "custom-chat-model",
    defaultReasoningModel: "",
    defaultLongContextModel: "",
    supportsStreaming: true,
    supportsToolCalls: false,
    supportsVision: false,
    supportsEmbedding: false,
    note: "用于学校、公司或本地部署的 OpenAI-compatible 服务。"
  }
];

/**
 * 按供应商 id 查找预设。
 * 找不到时回退 DeepSeek，避免配置损坏导致整个模型层不可用。
 */
export function getLlmProviderPreset(id: string | undefined): LlmProviderPreset {
  return (
    llmProviderPresets.find((preset) => preset.id === id) ??
    llmProviderPresets[0]
  );
}
