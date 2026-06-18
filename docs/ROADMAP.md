# ReadMind Roadmap

ReadMind 的产品方向是“论文结构化阅读助手”，不是单纯的 PDF 聊天框。底层可以使用检索、chunk、embedding 等能力，但产品体验应该围绕论文阅读流程、章节结构、引用回跳和可复用阅读资产来设计。

## Guiding Principles

- 优先把上传、解析、索引、打开历史文档这些基础链路做稳。
- 回答问题时先利用论文结构，例如摘要、引言、方法、实验、结论、局限，而不是默认走裸向量检索。
- 所有 AI 结论都尽量带页码和原文引用，避免只给顺滑但不可追溯的回答。
- RAG 是底层能力，不是产品心智；先做章节感知问答，再补轻量检索和向量检索。
- 每个阶段完成后在本文档勾选，并补充实际验证结果。

## Milestone Checklist

### M1: Async Indexing And Status

- [x] 上传 PDF 后立即返回 `indexing` 状态，不在上传请求里长时间阻塞。
- [x] 后台 worker 从 RustFS/S3 读取 PDF，抽取页文本、chunk，并更新 `ready` 或 `failed`。
- [x] 记录索引失败原因，前端能显示可理解的失败状态。
- [x] 前端上传后轮询文档状态，`ready` 后启用问答和论文卡片。
- [x] 索引失败时不留下半残 page/chunk 数据。

Acceptance:

- [x] 大 PDF 上传请求不会等待完整解析完成。
- [x] 关闭 worker 或传入坏 PDF 时，文档最终进入 `failed`，UI 不白屏。
- [x] 重新启动 API 后，仍能查询文档状态和已有索引结果。

Validation:

- `npx pnpm@9.15.0 -r typecheck`
- `npx pnpm@9.15.0 -r lint`
- `npx pnpm@9.15.0 -r build`

### M2: Document Library And Reopen

- [x] 新增文档列表 API，按创建时间展示已上传论文。
- [x] 左侧栏从真实 API 加载文档列表，不再只服务当前上传文件。
- [x] 点击历史文档可以重新打开阅读页。
- [x] 恢复该文档的 chat session 和历史消息。
- [x] 支持删除文档，并清理数据库记录和对象存储文件。

Acceptance:

- [x] 重启应用后仍能看到历史文档。
- [x] 打开历史文档后，标题、页数、状态、聊天历史一致。
- [x] 删除文档后，列表、数据库、对象存储保持一致。

Validation:

- `npx pnpm@9.15.0 -r typecheck`
- `npx pnpm@9.15.0 -r lint`
- `npx pnpm@9.15.0 -r build`
- `GET /documents` 返回历史文档，`GET /documents/:id/file` 返回 `application/pdf`，`GET /chat/documents/:documentId/session` 返回最近 session 和消息。

### M3: Paper Structure Index

- [ ] 从页文本中识别章节标题和起止页。
- [ ] 支持常见论文章节类型：Abstract、Introduction、Related Work、Method、Experiments、Results、Discussion、Limitations、Conclusion、References。
- [ ] 将 section 信息持久化，供问答、论文卡片和 UI 大纲复用。
- [ ] 识别失败时保留按页和 chunk 的 fallback。
- [ ] 前端大纲从真实 section 数据渲染。

Acceptance:

- [ ] 至少 5 篇不同格式论文能生成可用章节大纲。
- [ ] 章节点击能跳到对应 PDF 页。
- [ ] 没识别出章节的 PDF 仍能阅读和问答。

### M4: Section-Aware Answers

- [ ] 根据问题类型选择优先上下文：贡献看摘要/引言/结论，方法看 Method，实验看 Experiments/Results，局限看 Discussion/Limitations/Conclusion。
- [ ] 选区解释只使用选区和所在页附近文本，不默认检索全文。
- [ ] 回答中附带页码 citation，并支持点击回跳。
- [ ] 找不到依据时明确说明，而不是编造。
- [ ] 保留轻量关键词检索作为兜底。

Acceptance:

- [ ] “核心贡献是什么”“实验怎么做”“有什么局限”能命中合理章节。
- [ ] 选区追问不会引入无关全文内容。
- [ ] citation 页码能回跳到对应 PDF 页。

### M5: Paper Card Upgrade

- [ ] 论文卡片基于真实章节和引用生成，而不是 fallback 文本。
- [ ] 卡片包含研究问题、核心贡献、方法、实验设置、主要结论、局限、推荐精读章节。
- [ ] 每个卡片 section 都有 citation。
- [ ] 生成失败时展示可恢复的错误状态。

Acceptance:

- [ ] 一篇已索引论文能生成完整论文卡片。
- [ ] 卡片内容能追溯到原文页码。
- [ ] 没配置模型 key 时仍有明确 fallback 或提示。

### M6: Retrieval Enhancements

- [ ] 实现 section-filtered keyword search。
- [ ] 根据当前页、当前章节和全文三种范围构造上下文。
- [ ] 评估是否需要 embedding/pgvector，而不是默认上重型 RAG。
- [ ] 如果引入 embedding，保留关键词检索作为精确术语兜底。
- [ ] 为检索结果记录 score、section、page 和 chunkId。

Acceptance:

- [ ] 具体术语问题能找到对应页。
- [ ] 语义问题能优先命中相关章节或 chunk。
- [ ] 检索结果可解释、可回跳、可调试。

### M7: Architecture And Quality

- [ ] 拆分桌面端巨型 `App.tsx`，至少抽出上传、聊天、设置、文档库相关 hooks/components。
- [ ] API 增加统一配置解析和校验，覆盖数据库、S3、LLM、Redis、worker。
- [ ] 为核心服务补单元测试或集成测试。
- [ ] 建立前端关键流程的 smoke test。
- [ ] 更新 README，保持启动说明和实际架构一致。

Acceptance:

- [ ] 新功能不再继续堆进单个巨型组件。
- [ ] 缺配置时启动或调用接口能给清晰错误。
- [ ] 类型检查、构建和核心 smoke test 稳定通过。

## Current Notes

- RustFS/S3 预签名直传已接入，线上可用同一套 S3-compatible 配置切到阿里云 OSS。
- 当前 PDF 索引已切到 BullMQ + Redis 异步 worker；开发时需同时运行 API、worker 和 desktop。
- 当前章节大纲仍是前端示例数据，M3 后应切到真实 section 数据。
- 当前全文问答是轻量关键词检索加模型回答，后续应先做章节感知，再决定是否引入 pgvector embedding。
