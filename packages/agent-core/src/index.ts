import type { Citation, SelectionContext } from "@readmind/shared";
import { buildCitationContext, searchChunks } from "@readmind/rag-core";

/**
 * ReaderAgent 的问答输入。
 * Agent 只接收受控上下文，不直接读取数据库或 PDF 文件，便于后续记录 trace 和权限边界。
 */
export interface AnswerQuestionInput {
  /** 当前问题所属文档，限制工具检索范围。 */
  documentId: string;
  /** 当前对话会话，后续用于持久化 AgentRun 和消息上下文。 */
  sessionId: string;
  /** 用户原始问题。 */
  message: string;
  /** 可选 PDF 选区，用于“解释这段话”这类局部任务。 */
  selection?: SelectionContext;
}

/**
 * Agent 回答结果。
 * answer 是展示给用户的自然语言内容，citations 用于回跳论文原文。
 */
export interface AgentAnswer {
  answer: string;
  citations: Citation[];
}

/**
 * ReaderAgent 允许调用的工具清单。
 * 这里先固定契约，后续接入 OpenAI Agents SDK 时按这些名字注册真实 tool。
 */
export const readerAgentTools = [
  "search_chunks",
  "get_page_text",
  "get_section",
  "create_note"
] as const;

/** ReaderAgent 工具名联合类型，避免工具注册和调用时拼写漂移。 */
export type ReaderAgentToolName = (typeof readerAgentTools)[number];

/**
 * 回答用户对论文提出的问题。
 * 当前实现是可编译的 mock 编排：有选区时直接解释选区；无选区时走 search_chunks 占位检索并返回引用。
 */
export async function answerQuestion(input: AnswerQuestionInput): Promise<AgentAnswer> {
  if (input.selection) {
    return {
      answer: `这段内容主要是在说明：${input.selection.text}`,
      citations: [
        {
          documentId: input.documentId,
          page: input.selection.page,
          quote: input.selection.text
        }
      ]
    };
  }

  const chunks = searchChunks({
    documentId: input.documentId,
    query: input.message,
    topK: 5
  });

  return {
    answer:
      "这是 ReaderAgent 的占位回答。当前已通过 search_chunks 工具拿到论文相关片段，后续会替换为真实 OpenAI Agents SDK 工具调用和流式输出。",
    citations: buildCitationContext(chunks)
  };
}
