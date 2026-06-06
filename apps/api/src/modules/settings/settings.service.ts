import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Injectable } from "@nestjs/common";
import type {
  LlmProviderPreset,
  LlmSettings,
  SaveLlmSettingsRequest,
  TestLlmSettingsRequest,
  TestLlmSettingsResponse
} from "@readmind/shared";
import { llmProviderPresets, getLlmProviderPreset } from "./llm-presets.js";

const settingsPath = join(process.cwd(), "storage", "settings", "llm-settings.json");

/**
 * 保存到本地开发环境的模型配置结构。
 * apiKey 只保存在后端本地文件，不会通过读取接口明文返回给前端。
 */
interface StoredLlmSettings {
  providerId: LlmSettings["providerId"];
  protocol: LlmSettings["protocol"];
  apiStyle: LlmSettings["apiStyle"];
  baseUrl: string;
  chatModel: string;
  reasoningModel?: string;
  longContextModel?: string;
  embeddingModel?: string;
  rerankModel?: string;
  apiKey?: string;
  updatedAt: string;
}

/**
 * 实际调用模型时使用的完整配置。
 * 这里包含 apiKey，只在后端 provider 内部流转，避免泄露给桌面端 UI。
 */
export interface ResolvedLlmSettings extends Omit<LlmSettings, "hasApiKey"> {
  apiKey?: string;
}

/**
 * AI 设置服务。
 * 负责提供国产模型预设、保存用户模型配置、读取运行期配置和执行连接测试。
 */
@Injectable()
export class SettingsService {
  /** 返回内置模型供应商预设，供前端设置页渲染下拉选择。 */
  getProviderPresets(): LlmProviderPreset[] {
    return llmProviderPresets;
  }

  /**
   * 读取脱敏后的当前模型配置。
   * 优先使用本地保存配置，没有保存时回退到 .env 或 DeepSeek 默认值。
   */
  async getLlmSettings(): Promise<LlmSettings> {
    const resolved = await this.resolveLlmSettings();

    return {
      providerId: resolved.providerId,
      protocol: resolved.protocol,
      apiStyle: resolved.apiStyle,
      baseUrl: resolved.baseUrl,
      chatModel: resolved.chatModel,
      reasoningModel: resolved.reasoningModel,
      longContextModel: resolved.longContextModel,
      embeddingModel: resolved.embeddingModel,
      rerankModel: resolved.rerankModel,
      hasApiKey: Boolean(resolved.apiKey),
      updatedAt: resolved.updatedAt
    };
  }

  /**
   * 保存用户模型配置。
   * apiKey 为空时保留已有密钥，clearApiKey 为 true 时删除已保存密钥。
   */
  async saveLlmSettings(input: SaveLlmSettingsRequest): Promise<LlmSettings> {
    const current = await this.readStoredSettings();
    const preset = getLlmProviderPreset(input.providerId);
    const stored: StoredLlmSettings = {
      providerId: input.providerId,
      protocol: input.protocol ?? preset.protocol,
      apiStyle: input.apiStyle ?? preset.apiStyle,
      baseUrl: input.baseUrl,
      chatModel: input.chatModel,
      reasoningModel: normalizeOptionalModel(input.reasoningModel),
      longContextModel: normalizeOptionalModel(input.longContextModel),
      embeddingModel: normalizeOptionalModel(input.embeddingModel),
      rerankModel: normalizeOptionalModel(input.rerankModel),
      apiKey: input.clearApiKey ? undefined : input.apiKey || current?.apiKey,
      updatedAt: new Date().toISOString()
    };

    await mkdir(join(process.cwd(), "storage", "settings"), { recursive: true });
    await writeFile(settingsPath, JSON.stringify(stored, null, 2), "utf8");

    return this.toPublicSettings(stored);
  }

  /**
   * 解析运行期模型配置。
   * LlmProviderService 调用这个方法获取最新设置，因此保存后无需重启后端即可生效。
   */
  async resolveLlmSettings(overrides?: TestLlmSettingsRequest): Promise<ResolvedLlmSettings> {
    const stored = await this.readStoredSettings();
    const providerId = overrides?.providerId ?? stored?.providerId ?? envProviderId();
    const preset = getLlmProviderPreset(providerId);
    const baseUrl = overrides?.baseUrl ?? stored?.baseUrl ?? process.env.LLM_BASE_URL ?? preset.baseUrl;
    const chatModel =
      overrides?.chatModel ?? stored?.chatModel ?? process.env.LLM_MODEL ?? preset.defaultChatModel;
    const apiKey = overrides?.apiKey || stored?.apiKey || process.env.LLM_API_KEY || undefined;

    const reasoningModel =
      normalizeOptionalModel(overrides?.reasoningModel) ??
      stored?.reasoningModel ??
      normalizeOptionalModel(preset.defaultReasoningModel);
    const longContextModel =
      normalizeOptionalModel(overrides?.longContextModel) ??
      stored?.longContextModel ??
      normalizeOptionalModel(preset.defaultLongContextModel);

    return {
      providerId: preset.id,
      protocol: overrides?.protocol ?? stored?.protocol ?? preset.protocol,
      apiStyle: overrides?.apiStyle ?? stored?.apiStyle ?? preset.apiStyle,
      baseUrl,
      chatModel,
      reasoningModel,
      longContextModel,
      embeddingModel:
        normalizeOptionalModel(overrides?.embeddingModel) ?? stored?.embeddingModel,
      rerankModel: normalizeOptionalModel(overrides?.rerankModel) ?? stored?.rerankModel,
      apiKey,
      updatedAt: stored?.updatedAt ?? "env"
    };
  }

  /**
   * 测试当前或临时模型配置。
   * 没有 API Key 时不请求外部服务，直接返回可理解的配置缺失原因。
   */
  async testLlmSettings(input?: TestLlmSettingsRequest): Promise<TestLlmSettingsResponse> {
    const settings = await this.resolveLlmSettings(input);
    if (!settings.apiKey) {
      return {
        ok: false,
        providerId: settings.providerId,
        model: settings.chatModel,
        message: "尚未配置 API Key，当前会使用本地 fallback，无法调用真实模型。"
      };
    }

    const startedAt = Date.now();
    const result = await requestLlmText({
      baseUrl: settings.baseUrl,
      apiKey: settings.apiKey,
      model: settings.chatModel,
      apiStyle: settings.apiStyle,
      instruction: "你是 ReadMind 的模型连接测试助手。",
      userMessage: "请回复：ReadMind 模型连接正常"
    });

    if (!result.ok) {
      return {
        ok: false,
        providerId: settings.providerId,
        model: settings.chatModel,
        message: result.message,
        latencyMs: Date.now() - startedAt
      };
    }

    return {
      ok: Boolean(result.text),
      providerId: settings.providerId,
      model: settings.chatModel,
      message: result.text || "模型接口返回成功，但没有解析到文本内容。",
      latencyMs: Date.now() - startedAt
    };
  }

  /**
   * 从本地文件读取保存配置。
   * 文件不存在时返回 null，让调用方自然回退到环境变量或预设。
   */
  private async readStoredSettings(): Promise<StoredLlmSettings | null> {
    try {
      const raw = await readFile(settingsPath, "utf8");
      return JSON.parse(raw) as StoredLlmSettings;
    } catch {
      return null;
    }
  }

  /**
   * 把后端内部配置转换为前端可见配置。
   * 这里主动丢弃 apiKey 明文，只保留 hasApiKey 状态。
   */
  private toPublicSettings(settings: StoredLlmSettings): LlmSettings {
    return {
      providerId: settings.providerId,
      protocol: settings.protocol,
      apiStyle: settings.apiStyle ?? getLlmProviderPreset(settings.providerId).apiStyle,
      baseUrl: settings.baseUrl,
      chatModel: settings.chatModel,
      reasoningModel: settings.reasoningModel,
      longContextModel: settings.longContextModel,
      embeddingModel: settings.embeddingModel,
      rerankModel: settings.rerankModel,
      hasApiKey: Boolean(settings.apiKey),
      updatedAt: settings.updatedAt
    };
  }
}

/**
 * 从环境变量推断 provider。
 * 兼容旧版 .env 只写 Base URL 的情况，减少用户升级配置成本。
 */
function envProviderId(): LlmSettings["providerId"] {
  const explicit = process.env.LLM_PROVIDER;
  if (explicit) return getLlmProviderPreset(explicit).id;

  const baseUrl = process.env.LLM_BASE_URL ?? "";
  if (baseUrl.includes("volces.com")) return "doubao";
  if (baseUrl.includes("dashscope")) return "qwen";
  if (baseUrl.includes("moonshot")) return "kimi";
  if (baseUrl.includes("bigmodel")) return "zhipu";
  if (baseUrl.includes("minimax")) return "minimax";
  if (baseUrl.includes("baidu")) return "baidu";
  if (baseUrl.includes("tencent")) return "hunyuan";
  if (baseUrl.includes("xf-yun")) return "spark";
  return "deepseek";
}

/**
 * 归一化可选模型名。
 * 空字符串在业务上表示未单独配置，后端会回退到 chatModel 或供应商默认值。
 */
function normalizeOptionalModel(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * 模型连接测试请求参数。
 * SettingsService 只用它做短文本探活，不参与论文问答的业务提示构造。
 */
interface RequestLlmTextInput {
  baseUrl: string;
  apiKey: string;
  model: string;
  apiStyle: LlmSettings["apiStyle"];
  instruction: string;
  userMessage: string;
}

/**
 * 模型连接测试结果。
 * ok=false 表示 HTTP 层或解析层失败，message 会直接展示给设置页用户。
 */
interface RequestLlmTextResult {
  ok: boolean;
  text?: string;
  message: string;
}

/**
 * 根据当前 apiStyle 发送模型测试请求。
 * 豆包 Responses API 和 OpenAI chat completions 的请求/响应结构不同，必须分支处理。
 */
async function requestLlmText(input: RequestLlmTextInput): Promise<RequestLlmTextResult> {
  const response =
    input.apiStyle === "responses"
      ? await fetch(`${input.baseUrl.replace(/\/$/, "")}/responses`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${input.apiKey}`
          },
          body: JSON.stringify({
            model: input.model,
            input: [
              {
                role: "system",
                content: [{ type: "input_text", text: input.instruction }]
              },
              {
                role: "user",
                content: [{ type: "input_text", text: input.userMessage }]
              }
            ]
          })
        })
      : await fetch(`${input.baseUrl.replace(/\/$/, "")}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${input.apiKey}`
          },
          body: JSON.stringify({
            model: input.model,
            messages: [
              { role: "system", content: input.instruction },
              { role: "user", content: input.userMessage }
            ],
            temperature: 0
          })
        });

  if (!response.ok) {
    return {
      ok: false,
      message: `模型接口返回 ${response.status} ${response.statusText}`
    };
  }

  const data = (await response.json()) as unknown;
  const text =
    input.apiStyle === "responses"
      ? parseResponsesText(data)
      : parseChatCompletionsText(data);

  return {
    ok: Boolean(text),
    text,
    message: text ? "模型连接正常。" : "模型接口返回成功，但没有解析到文本内容。"
  };
}

/**
 * 解析 OpenAI-compatible chat completions 文本。
 * 这里只服务设置页测试，不抛异常，避免供应商结构差异打断配置流程。
 */
function parseChatCompletionsText(data: unknown): string | undefined {
  const parsed = data as { choices?: Array<{ message?: { content?: string } }> };
  return parsed.choices?.[0]?.message?.content?.trim() || undefined;
}

/**
 * 解析火山方舟 Responses API 文本。
 * 优先读取 output_text；没有时从 output[].content[].text 兜底。
 */
function parseResponsesText(data: unknown): string | undefined {
  const parsed = data as {
    output_text?: string;
    output?: Array<{ content?: Array<{ text?: string }> }>;
  };
  const outputText = parsed.output_text?.trim();
  if (outputText) return outputText;

  return parsed.output
    ?.flatMap((item) => item.content ?? [])
    .map((content) => content.text?.trim())
    .filter(Boolean)
    .join("\n")
    .trim() || undefined;
}
