import { Inject, Injectable } from "@nestjs/common";
import type { Citation, PaperCard, SelectionAction, SelectionContext } from "@readmind/shared";
import { SettingsService } from "../settings/settings.service.js";

/**
 * LLM 生成请求。
 * 让 AgentService 不直接拼接供应商 HTTP 细节，便于切换 DeepSeek、Kimi 或其他兼容服务。
 */
interface GenerateAnswerInput {
  instruction: string;
  userMessage: string;
  citations: Citation[];
}

/**
 * 国内模型 API provider。
 * 默认按 OpenAI-compatible chat completions 协议调用；没有 API key 时返回本地 fallback，保证开发闭环可跑。
 */
@Injectable()
export class LlmProviderService {
  constructor(@Inject(SettingsService) private readonly settingsService: SettingsService) {}

  /**
   * 针对 PDF 选区生成中文解释、翻译、总结或笔记。
   * 选区场景不走全文 RAG，重点是忠实解释用户选中的原文。
   */
  async generateSelectionAnswer(
    action: SelectionAction,
    selection: SelectionContext
  ): Promise<string> {
    const instruction = selectionInstruction(action);
    return this.generateAnswer({
      instruction,
      userMessage: `页码：${selection.page}\n选中文本：\n${selection.text}`,
      citations: [
        {
          documentId: "",
          page: selection.page,
          quote: selection.text
        }
      ]
    });
  }

  /**
   * 基于 PDF 选区回答用户的自由追问。
   * 与快捷“解释”不同，这里优先满足用户在输入框中补充的具体问题。
   */
  async generateSelectionQuestionAnswer(
    question: string,
    selection: SelectionContext
  ): Promise<string> {
    return this.generateAnswer({
      instruction:
        "你是 ReadMind 的论文阅读助手。请只基于用户选中的论文文本，用中文回答用户问题；如果选中文本不足以回答，请明确说明缺少依据。",
      userMessage: `问题：${question}\n\n页码：${selection.page}\n选中文本：\n${selection.text}`,
      citations: [
        {
          documentId: "",
          page: selection.page,
          quote: selection.text
        }
      ]
    });
  }

  /**
   * 根据检索上下文生成文档级问题回答。
   * citations 对应 RAG 检索结果，提示模型只基于这些原文回答。
   */
  async generateDocumentAnswer(question: string, citations: Citation[]): Promise<string> {
    const context = citations
      .map((citation) => `第 ${citation.page} 页：${citation.quote ?? ""}`)
      .join("\n\n");

    return this.generateAnswer({
      instruction:
        "你是 ReadMind 的论文阅读助手。请只基于给定论文片段用中文回答；如果片段里没有依据，明确说论文中未找到依据。",
      userMessage: `问题：${question}\n\n论文片段：\n${context}`,
      citations
    });
  }

  /**
   * 根据论文检索片段生成结构化论文卡片。
   * 有模型配置时要求模型返回 JSON；没有模型配置时使用本地 fallback 生成可展示卡片。
   */
  async generatePaperCard(documentId: string, title: string, citations: Citation[]): Promise<PaperCard> {
    const settings = await this.settingsService.resolveLlmSettings();
    if (!settings.apiKey) {
      return fallbackPaperCard(documentId, title, citations);
    }

    const context = citations
      .map((citation) => `第 ${citation.page} 页：${citation.quote ?? ""}`)
      .join("\n\n");
    const content = await this.generateAnswer({
      instruction:
        "你是论文阅读助手。请只基于给定论文片段生成 JSON，不要输出 Markdown。JSON 字段必须包含 researchQuestion、contributions、method、experiments、limitations、recommendedSections，每个字段值为中文字符串。",
      userMessage: `论文标题：${title}\n\n论文片段：\n${context}`,
      citations
    });

    return parsePaperCardJson(documentId, title, citations, content);
  }

  /**
   * 调用 OpenAI-compatible chat completions。
   * 没有配置 API key 时使用本地 fallback，避免开发环境被模型凭据阻塞。
   */
  private async generateAnswer(input: GenerateAnswerInput): Promise<string> {
    const settings = await this.settingsService.resolveLlmSettings();
    if (!settings.apiKey) {
      return fallbackAnswer(input.userMessage);
    }

    const response =
      settings.apiStyle === "responses"
        ? await fetch(`${settings.baseUrl.replace(/\/$/, "")}/responses`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${settings.apiKey}`
            },
            body: JSON.stringify({
              model: settings.chatModel,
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
        : await fetch(`${settings.baseUrl.replace(/\/$/, "")}/chat/completions`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${settings.apiKey}`
            },
            body: JSON.stringify({
              model: settings.chatModel,
              messages: [
                {
                  role: "system",
                  content: input.instruction
                },
                {
                  role: "user",
                  content: input.userMessage
                }
              ],
              temperature: 0.2
            })
          });

    if (!response.ok) {
      throw new Error(`LLM request failed: ${response.status} ${response.statusText}`);
    }

    const data = (await response.json()) as unknown;
    const content =
      settings.apiStyle === "responses"
        ? parseResponsesText(data)
        : parseChatCompletionsText(data);

    if (!content) {
      console.warn(`LLM response did not contain text for apiStyle=${settings.apiStyle}`);
    }

    return content || fallbackAnswer(input.userMessage);
  }
}

/**
 * 把选区动作映射为模型指令。
 * 指令保持短而明确，降低国内模型在局部任务上发散的概率。
 */
function selectionInstruction(action: SelectionAction): string {
  const instructions: Record<SelectionAction, string> = {
    explain:
      "你是论文阅读助手。请用中文解释用户选中的英文论文内容，说明关键术语和这段话在论文里的作用。",
    translate: "请把用户选中的论文文本翻译成准确、自然的中文，保留必要学术术语。",
    summarize: "请用中文概括用户选中文本的核心意思，控制在 3 条要点以内。",
    note: "请根据用户选中的论文文本生成一条中文学习笔记，便于之后复习。"
  };

  return instructions[action];
}

/**
 * 本地 fallback 回答。
 * 用于没有配置模型 API key 的开发环境，保证真实 PDF 选区到右侧回答的闭环仍可演示。
 */
function fallbackAnswer(userMessage: string): string {
  return `当前未配置 LLM_API_KEY，所以这是本地占位回答。\n\n我已收到以下论文上下文，并会在配置国内模型 API 后基于它生成中文解释：\n${userMessage.slice(
    0,
    800
  )}`;
}

/**
 * 本地论文卡片 fallback。
 * 用于没有模型 key 或模型输出不可解析时，保证前端论文卡片功能仍能完成闭环。
 */
function fallbackPaperCard(documentId: string, title: string, citations: Citation[]): PaperCard {
  const quote = citations[0]?.quote ?? "当前文档已建立索引，但没有可展示的原文片段。";
  const baseCitation = citations.slice(0, 3);

  return {
    documentId,
    title,
    researchQuestion: {
      title: "研究问题",
      content: `基于当前已索引片段，这篇论文主要围绕以下内容展开：${quote.slice(0, 180)}`,
      citations: baseCitation
    },
    contributions: {
      title: "核心贡献",
      content: "模型 API 尚未配置，因此这里展示本地占位贡献摘要。配置 LLM_API_KEY 后会生成真实贡献总结。",
      citations: baseCitation
    },
    method: {
      title: "方法",
      content: "当前版本会从文档 chunk 中提取方法相关上下文，并交给模型生成中文方法说明。",
      citations: baseCitation
    },
    experiments: {
      title: "实验",
      content: "配置模型后会总结数据集、指标、对比方法和实验结论；当前为本地 fallback。",
      citations: baseCitation
    },
    limitations: {
      title: "局限",
      content: "配置模型后会从论文片段中提取作者承认的局限或可推断的适用边界。",
      citations: baseCitation
    },
    recommendedSections: {
      title: "值得精读的章节",
      content: "建议先读摘要、方法和实验部分；后续会基于章节识别给出更准确推荐。",
      citations: baseCitation
    },
    createdAt: new Date().toISOString()
  };
}

/**
 * 解析模型返回的论文卡片 JSON。
 * 如果模型输出不是合法 JSON，退回本地 fallback，避免前端拿到半结构化内容。
 */
function parsePaperCardJson(
  documentId: string,
  title: string,
  citations: Citation[],
  content: string
): PaperCard {
  try {
    const parsed = JSON.parse(content) as Record<string, string>;
    const makeSection = (key: string, sectionTitle: string) => ({
      title: sectionTitle,
      content: parsed[key] || "模型未返回该部分内容。",
      citations: citations.slice(0, 3)
    });

    return {
      documentId,
      title,
      researchQuestion: makeSection("researchQuestion", "研究问题"),
      contributions: makeSection("contributions", "核心贡献"),
      method: makeSection("method", "方法"),
      experiments: makeSection("experiments", "实验"),
      limitations: makeSection("limitations", "局限"),
      recommendedSections: makeSection("recommendedSections", "值得精读的章节"),
      createdAt: new Date().toISOString()
    };
  } catch {
    return fallbackPaperCard(documentId, title, citations);
  }
}

/**
 * 解析 OpenAI-compatible chat completions 返回文本。
 * 该路径服务 DeepSeek、Kimi、通义等兼容供应商。
 */
function parseChatCompletionsText(data: unknown): string | undefined {
  const parsed = data as { choices?: Array<{ message?: { content?: string } }> };
  return parsed.choices?.[0]?.message?.content?.trim() || undefined;
}

/**
 * 解析火山方舟 Responses API 返回文本。
 * 优先读取 output_text；若供应商只返回 output.content，则拼接所有 text 片段作为兜底。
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
