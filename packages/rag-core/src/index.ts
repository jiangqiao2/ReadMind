import type { Citation } from "@readmind/shared";

/**
 * PDF 单页文本输入。
 * RAG 切块只关心页码、文本和可选章节标题，不依赖 PDF.js 或数据库实现。
 */
export interface DocumentTextPage {
  /** 从 1 开始的 PDF 页码，用于后续生成引用。 */
  page: number;
  /** 该页抽取出的纯文本。 */
  text: string;
  /** 当前页所属章节标题，可能来自 PDF outline 或标题识别。 */
  sectionTitle?: string;
}

/**
 * 文档切块输入。
 * 调用方负责提供已抽取文本；本包只负责把文本整理成可检索 chunk。
 */
export interface DocumentChunkInput {
  documentId: string;
  pages: DocumentTextPage[];
  /** 单个 chunk 的最大字符数，MVP 用字符近似 token 控制。 */
  maxCharacters?: number;
}

/**
 * 检索命中的文本块。
 * 这是 Agent 和引用构造之间的稳定边界，后续可替换真实向量检索实现。
 */
export interface RetrievedChunk {
  chunkId: string;
  documentId: string;
  pageStart: number;
  pageEnd: number;
  sectionTitle?: string;
  text: string;
  score: number;
}

/**
 * 文档内检索输入。
 * documentId 限定检索范围，避免用户在单篇论文问答时串到其他文档。
 */
export interface SearchChunksInput {
  documentId: string;
  query: string;
  topK?: number;
}

/**
 * 将按页文本切成 RAG chunk。
 * 当前实现按段落累计到字符上限，保留页码和章节标题；不会写数据库，也不会生成 embedding。
 */
export function chunkDocumentText(input: DocumentChunkInput): RetrievedChunk[] {
  const maxCharacters = input.maxCharacters ?? 1600;

  return input.pages.flatMap((page) => {
    const paragraphs = page.text
      .split(/\n{2,}/)
      .map((text) => text.trim())
      .filter(Boolean);

    const chunks: RetrievedChunk[] = [];
    let current = "";

    for (const paragraph of paragraphs) {
      const next = current ? `${current}\n\n${paragraph}` : paragraph;
      if (next.length > maxCharacters && current) {
        chunks.push(createChunk(input.documentId, page.page, current, page.sectionTitle));
        current = paragraph;
      } else {
        current = next;
      }
    }

    if (current) {
      chunks.push(createChunk(input.documentId, page.page, current, page.sectionTitle));
    }

    return chunks;
  });
}

/**
 * 检索文档 chunk 的占位实现。
 * MVP 先返回固定 Transformer 片段，后续替换为 pgvector/混合检索时保持返回结构不变。
 */
export function searchChunks(input: SearchChunksInput): RetrievedChunk[] {
  return [
    {
      chunkId: "mock-transformer-overview",
      documentId: input.documentId,
      pageStart: 6,
      pageEnd: 6,
      sectionTitle: "3.1 Overview",
      text: "Our model is based on the Transformer architecture and relies entirely on attention mechanisms.",
      score: 0.92
    }
  ].slice(0, input.topK ?? 5);
}

/**
 * 把检索结果转换为 AI 回答引用。
 * 这里刻意只保留短 quote，完整上下文仍由检索层或数据库按 chunkId 获取。
 */
export function buildCitationContext(chunks: RetrievedChunk[]): Citation[] {
  return chunks.map((chunk) => ({
    documentId: chunk.documentId,
    page: chunk.pageStart,
    chunkId: chunk.chunkId,
    sectionTitle: chunk.sectionTitle,
    quote: chunk.text.slice(0, 240)
  }));
}

/**
 * 根据页码和文本生成本地 chunk 对象。
 * 这是切块阶段的私有 helper，保证 mock chunk 也有稳定 chunkId 供引用使用。
 */
function createChunk(
  documentId: string,
  page: number,
  text: string,
  sectionTitle?: string
): RetrievedChunk {
  return {
    chunkId: `${documentId}-p${page}-${hashText(text)}`,
    documentId,
    pageStart: page,
    pageEnd: page,
    sectionTitle,
    text,
    score: 1
  };
}

/**
 * 为文本生成轻量稳定 hash。
 * 当前只用于 scaffold 的 chunkId，不承担安全签名或去重一致性保证。
 */
function hashText(text: string): string {
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash << 5) - hash + text.charCodeAt(index);
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}
