# HyperKnow REA：DeepSeek 联网搜索、持续学习研究与百炼 PDF 教材补丁

交大 Canvas 课程导入、课件更新和学习日历已接入课程首页。Windows x64 完整解压后双击 `start.bat` 即可连接，无需安装 Python。两种平台的绑定与组内测试步骤见[Canvas 使用说明](canvas/README.md)。

此补丁把 Search Agent 从“建课前搜索一次”扩展为贯穿建课与学习的证据基础设施，同时保留原有 PDF 教材链路：

- **计划式网络建课与真实进度**：先由 DeepSeek 制定可见、可编辑的调研计划；用户确认后，独立搜索层执行多轮检索、网页正文读取和缺口补查，保存去重后的 `S1、S2……` 来源，再由 DeepSeek 生成课程。首页显示网页调研、整理报告、生成课程、校验引用、保存课程五个阶段，并展示后端实际返回的检索轮次、网页读取序号和来源数量，不使用定时器伪造百分比。推荐使用同一 DeepSeek 账号的 Search／Fetch API，不需要额外搜索厂商。
- **学习中按需研究**：提供查证、最新资料、相反观点、案例、继续研究和换资料重讲；支持仅课程、课程＋百炼 PDF、智能联网、始终联网四种范围，以 `E1、E2……` 建立观点—证据关系，并显示已支持、部分支持、存在争议或证据不足。
- **证据审核与课程版本**：新 PDF／网页证据默认进入“待采用”，不会自动改写课程。支持多选、全选和批量审核；批量采用只另存一个新版本，并以 `R1、R2……` 保留证据对应关系。研究补充板书正文、朗读和导出内容不显示临时 `E` 或永久 `R` 内联编号；观点摘要及对应 `R` 证据统一放在「观点与证据」折叠区。排除只改变证据状态。
- **显示与公式修复**：首页和下拉列表按 `versionOf` 版本链只显示当前版本；PDF 上传主按钮与“PDF 已就绪”后的课程重建按钮均使用显式紫底白字样式，正常、悬停、禁用状态不再依赖可能缺失的编译类；研究回答只转义一次，板书、追问和聊天公式统一归一化外层分隔符后交给 KaTeX。
- **PDF 教材模式**：用户明确同意后，将 PDF 发送至阿里云百炼，完成文档解析、独立知识库索引和原文检索；PDF 是课程主证据，网页仅作补充，冲突应并列展示，不能静默覆盖教材。

原有原生 Node.js HTTP 服务、SQLite、三栏学习页面、学习进度、笔记、对话和错题流程均保留，不迁移到新的前端或后端框架。本地课堂资料的上传、粘贴、保存和读取链路已移除；旧追问、深入讲解与单元重生成也不再读取这些资料。

## 安装补丁

1. 备份原项目，尤其是 `.env` 和 `data`。
2. 将补丁 `hyperknow` 目录中的全部文件复制到原项目同名目录并覆盖。
3. 在项目目录运行 `npm install`，安装百炼官方 SDK：`@alicloud/bailian20231229 2.15.0`、`@alicloud/openapi-client 0.4.15`、`@alicloud/tea-util 1.4.11`。
4. 将 `.env.example` 中需要的配置项合并到现有 `.env`，不要用空值覆盖已有密钥。
5. 重启服务并打开 `http://127.0.0.1:8788`。

主要文件：

- `research-agent.mjs`：建课计划、多轮网页研究、学习期证据回答、证据审核与课程版本隔离；
- `course-search-agent.mjs`：DeepSeek Search／Fetch、Tavily、Brave、DuckDuckGo、正文读取、来源去重和 SSRF／重定向防护；
- `bailian-pdf.mjs`：PDF 流式上传、百炼解析与索引、Retrieve 原文证据、学习期检索、重建任务与恢复；
- `server.mjs`：研究计划、学习研究、证据中心、PDF 路由、角色化模型配置和引用校验；
- `public/index.html`：保留原三栏界面，增加研究操作、证据状态、计划编辑和移动端样式；
- `public/research-ui.js`：计划确认、研究回答、实际调研记录、证据审核与新版本打开；
- `public/integration.js`：PDF 上传确认、索引与重建进度、来源列表和证据详情；
- `test.mjs`、`pdf-test.mjs`、`research-test.mjs`、`search-test.mjs`：本地模拟回归测试与 DeepSeek 搜索协议测试；
- `package.json`、`package-lock.json`：固定依赖与完整测试命令；
- `.env.example`、`README.md`、`START-HERE.txt`：配置和使用说明。

补丁不包含 `.env`、`data`、真实 PDF、课程或学习记录。数据库新增 `pdf_documents` 与 `pdf_jobs` 表，原课程表和学习记录表不被替换。

## 配置

### 页面配置（保存后重启生效）

点击页面右上角的模型状态按钮，在“模型与服务配置 → 模型供应商”中新增、编辑、删除配置，并选择下次启动使用项。每项独立保存名称、协议、API 根地址、密钥、默认模型及高级角色模型；角色留空继承本项默认模型。旧版单套配置会作为“现有配置”保留，首次保存时转换成本地多供应商格式。新增项不会继承其他供应商密钥；修改有密钥的地址时必须重新填写密钥或明确清除，避免误发凭据。

支持 OpenAI Chat Completions、OpenAI Responses、Anthropic Messages 三种协议。Chat/Responses 使用服务商提供的根地址（如要求 `/v1` 就保留），分别追加 `/chat/completions`、`/responses`；Messages 根地址可以带 `/v1`，仅追加一次 `/v1/messages`。不要填写完整请求路径；上游必须实际支持所选协议。Messages 使用官方 Anthropic SDK，首版仅文本/JSON生成，不提供通用工具代理、OAuth、自动故障转移或流式代理。

供应商卡片中“设为使用项”和“保存供应商”，以及独立的“保存搜索与百炼”，都只写入本机 `data/settings.json`，不会验证云端或自动重启。关闭原启动窗口后重新运行 `start.bat` 才生效；弹窗区分当前运行项与下次启动项。至少保留一项，删除选中项前先改选另一项。搜索和百炼配置独立，不随模型切换；只有官方 DeepSeek 地址与 Chat Completions 协议允许搜索复用主密钥，其他协议应配置独立搜索密钥。非官方/非Chat供应商不走 DeepSeek 专有原生联网路径，请通过调研计划建课。

密钥输入不回填，编辑留空保留、明确清除才清空，且清空后不回退到 `.env`。页面配置优先于环境变量，不修改 `.env`；保存不是验证，服务权限、额度和协议可用性仍需另行确认。百炼首版仍仅支持北京区域。

这是本机单用户共享配置，不是每个浏览器独立的多用户账号。密钥以明文存放在本机配置文件，限制文件访问和备份权限；不要公开服务端口。`.env`、`.claude/` 和 `data/` 已被 Git 忽略，不要把配置文件或真实凭据提交到版本库。接口只允许本机同源调用，浏览器不使用 localStorage 保存密钥。

### 环境变量配置

DeepSeek 网络调研、课程骨架与最终生成：

```text
LLM_API_KEY=你的 DeepSeek 密钥
LLM_BASE_URL=https://api.deepseek.com
LLM_MODEL=deepseek-flash
PORT=8788
```

研究模型可按角色拆分；不填写时回退到 `LLM_MODEL`：

```text
RESEARCH_PLANNER_MODEL=deepseek-flash
RESEARCH_WRITER_MODEL=deepseek-flash
CONTENT_EXTRACTOR_MODEL=deepseek-flash
```

独立搜索层配置（推荐直接使用 DeepSeek）：

```text
SEARCH_PROVIDER=deepseek
COURSE_SEARCH_ENABLED=true
SEARCH_FETCH_PAGES=true
SEARCH_MAX_RESULTS=5
SEARCH_MAX_SOURCES=6
SEARCH_TIMEOUT_MS=12000
SEARCH_EXCERPT_CHARS=6000
DEEPSEEK_SEARCH_API_KEY=
SEARCH_ALLOW_PRIVATE_URLS=false
```

当 `LLM_BASE_URL=https://api.deepseek.com`（也允许尾部 `/v1`）时，`DEEPSEEK_SEARCH_API_KEY` 留空即可复用 `LLM_API_KEY`。如果模型使用第三方兼容网关，为避免把网关密钥误发给 DeepSeek，必须单独填写官方 `DEEPSEEK_SEARCH_API_KEY`。`DEEPSEEK_SEARCH_BASE_URL` 默认是 `https://api.deepseek.com`，只有本地模拟测试才应覆盖。

DeepSeek 适配器调用 `POST /v1/tools/search` 获取标题、URL 和长摘要，再对选中的网页调用 `POST /v1/tools/fetch` 获取 Markdown 正文；搜索时不预取所有结果正文。检索式按官方限制截断为最多 128 个 Unicode 字符，实际发送的检索式保存在调研记录中。PDF 来源不经过 Fetch，仍使用原有直接下载、大小限制和本地页码解析流程。

独立 Search／Fetch API 按成功请求计费，并非包含在模型 Token 费用中；DeepSeek 官方当前标价均为每 1000 次成功请求 5 元，请求失败、搜索无结果或 Fetch 无正文不计费。价格和规则可能调整，请以[DeepSeek 网页搜索与抓取文档](https://api-docs.deepseek.com/zh-cn/guides/search/)及[价格页](https://api-docs.deepseek.com/zh-cn/quick_start/pricing)为准。

其他提供方仍保留：`auto` 优先显式 `DEEPSEEK_SEARCH_API_KEY`，其次 Tavily、Brave，再复用官方 DeepSeek 模型密钥，都没有时使用 DuckDuckGo；如果官方模型密钥和 Tavily 同时存在，为兼容旧配置仍优先 Tavily。可显式设置 `SEARCH_PROVIDER=tavily`、`brave` 或 `duckduckgo`。`SEARCH_PROVIDER=none` 或 `COURSE_SEARCH_ENABLED=false` 可停用独立联网。停用后，计划式网络建课会被阻止，学习研究仍可在课程／教材范围内回答。`SEARCH_ALLOW_PRIVATE_URLS=true` 只允许用于隔离的本地模拟测试，正式使用必须保持 `false`。

搜索服务只接收必要检索式，Fetch 只接收待读取的公开 URL，不接收整段 PDF、私有板书、学习笔记或历史对话。网页读取仍执行公网地址和协议检查；直接读取时还执行重定向和大小限制。

可选 PDF 教材模式：

```text
ALIBABA_CLOUD_ACCESS_KEY_ID=你的阿里云 AccessKey ID
ALIBABA_CLOUD_ACCESS_KEY_SECRET=你的阿里云 AccessKey Secret
WORKSPACE_ID=你的百炼业务空间 ID
BAILIAN_ENDPOINT=bailian.cn-beijing.aliyuncs.com
BAILIAN_PDF_MAX_BYTES=100000000
```

只有百炼三项凭据和 `LLM_API_KEY` 均配置后，前端才启用 PDF 上传与重建。当前流程直接调用百炼 `Retrieve`，**不需要额外配置 DashScope API Key、agent_id 或已发布知识检索应用**。

权限与地域：

- 中国站文档搜索类知识库使用华北 2（北京）管理端点 `bailian.cn-beijing.aliyuncs.com`；
- 子账号需加入对应百炼业务空间，并具备 `AliyunBailianDataFullAccess` 权限；只读权限不足以完成上传和建库；
- `WORKSPACE_ID` 也可写成 `BAILIAN_WORKSPACE_ID`，两者只需配置一个；
- 正式使用时请核对百炼文档解析、向量索引、检索及 DeepSeek 生成的计费与配额。

以下高级配置通常不用填写：

- `BAILIAN_POLL_INTERVAL_MS`：解析和索引轮询间隔，默认 3000 毫秒；
- `BAILIAN_INDEX_TIMEOUT_MS`：每段解析或索引等待上限，默认 1800000 毫秒，即 30 分钟；
- `BAILIAN_CONNECT_TIMEOUT_MS`、`BAILIAN_READ_TIMEOUT_MS`、`BAILIAN_UPLOAD_TIMEOUT_MS`：连接、读取和预签名上传超时；
- `BAILIAN_PDF_MAX_BYTES`：默认 100000000 字节，服务端允许在 1 KB 至 200 MB 间调整；
- `BAILIAN_ENDPOINT`、`BAILIAN_PROTOCOL`：正式使用保持默认北京 HTTPS 端点；本地覆盖仅用于模拟测试。

修改 `.env` 后必须重启。AccessKey、Secret、DeepSeek 密钥、业务空间配置和预签名上传 URL 只由服务端使用；`/api/status` 只返回配置布尔值、提供方和大小限制，不返回这些凭据或远端标识。

## 计划式网络建课

1. 首页输入主题后，先调用 `POST /api/research-plans`。DeepSeek 只制定计划，不假装已经搜索；计划包含学习目标、研究目标、检索式和资料类型。
2. 用户可以修改目标与检索式、取消方向或补充方向。至少保留一个包含研究目标和检索式的有效方向；不强制要求大学课程大纲或教材目录。
3. 用户确认后，独立搜索层最多执行两轮检索；首轮证据不足时补充查询，并实际打开候选网页。检索式、打开页面、采用证据、排除原因、正文读取状态和警示保存在 `research.operations`。默认调研主题的核心概念、权威解释、应用案例与争议边界。
4. 前端生成唯一 `progressId`，每 500 毫秒查询 `GET /api/course-generation/:id`。后端通过真实研究回调更新五阶段状态；调研阶段可显示当前轮次、检索方向数、候选网页读取序号和实际来源数。进度仅保留在短期内存中，不是课程持久化数据，也不提供虚假的工作百分比。
5. 搜索层停用或没有可用网页资料时，阻止课程生成，不退化为仅凭模型记忆生成；资料类别不再影响建课资格。
6. 后端为真实来源分配 `S1、S2……`，再把调研报告和带编号来源交给课程生成模型。每个单元必须返回 `sourceIds`；空引用、格式错误、虚构编号或跨单元 PDF 引用都会阻止保存。
7. `sourceContentVerified` 只表示至少一份来源实际读取了正文；`semanticSupportVerified=false` 明确表示最终课程的每项语义支持并未被独立证明。

直接调用 `POST /api/courses` 且不传 `plan` 时，仍保留旧的 DeepSeek 原生 `deepseek_web_search` 路径以兼容旧调用。该路径同样检查 `message.server_tool_calls`、`usage.server_tool_use` 和真实来源；第三方代理不支持扩展字段时会返回错误。

## 学习中按需研究与证据审核

学习页右侧提供「查证这段内容」「补充最新资料」「寻找相反观点」「找一个具体案例」「换资料重新讲解」「根据疑问研究」。四种检索范围为：

- `course`：只读取当前课程和已采用证据，不调用百炼 PDF 或网页检索；
- `textbook`：增加当前课程可访问的已索引百炼 PDF 原文，不联网，也不再读取本地课堂资料；
- `web`：智能联网。独立的证据充分性判断器根据问题与现有证据原文判断能否直接、完整、可核验地回答，不根据领域关键词或证据数量跳过搜索。证据只覆盖背景、相邻概念或间接类比，以及来源、时间、地域等限制未满足时，应联网；无法判断或判断失败时也必须补搜。初步回答仍有证据缺口时再自动补搜一轮，有新增证据则重新生成回答；
- `web_force`：始终联网核查。用户直接覆盖自动判断，每次均执行网页搜索和原文读取，适用于用户认为“联网更稳妥”或自动机制可能漏判的任何主题。

联网决策不由某一个模型单独控制：用户决定权限与是否强制；`planner` 角色的独立检索决策提示只评估证据充分性；后端对要求外部新资料的研究动作、判断器故障和回答后证据缺口实施强制补搜。最终是否实际搜索以 `research.operations` 中的 `search` 记录为准，而不是以范围名称或模型自述为准。

每次回答保存真实 `researchSessions`：模型规划、检索决策、搜索和打开网页记录、证据原文、来源位置、正文／摘要核验状态、观点支持状态及未查清问题。`answer` 是包含直接回答、分点推理、例子和适用条件的完整教学讲解；`claims` 只是可核验观点摘要，不能代替完整讲解。证据不足只限制事实性结论，不压缩仍可进行的概念解释。单次回答使用 `E1、E2……`，后端会拒绝不存在的 E 编号；`supported/partial` 必须关联证据，`disputed` 至少需要两项证据。

新 PDF 和网页证据默认 `pending`，可以在左侧「研究证据」中展开原文和关联观点：

- **采用并另存新版本**：仅当证据关联了非“证据不足”的观点时可用；新课程获得新 ID、版本号、`R` 来源和研究补充板书，原课程不变。补充板书显示完整回答并保留段落换行，关联观点显示在独立的折叠区；被采用来源在保存数据中的 `E` 引用会同步转换为新的 `R` 编号，但正文、朗读和导出内容会统一隐藏 `E数字`／`R数字` 内联标记，避免把单次会话编号带入长期课程；已有补充板书也在显示时自动清理，无需重新生成；
- **多选、全选与批量审核**：全选只选择可采用的待审核证据；批量采用在一次后端操作中校验全部项目、分配连续 `R` 编号并只保存一个新版本，同一研究回答只追加一个合并板书，共同观点会保留多个来源；批量排除只改变状态，不创建版本；
- **排除这条证据**：只把状态改为 `rejected`，不创建课程版本；
- 同一证据可用于当前回答，不代表已自动进入课程。研究记录保存在课程 JSON 中，刷新或重新进入讲次后恢复；
- 首页课程卡片和「已保存的课程」下拉列表按 `versionOf` 关系归组，每个版本链只显示版本号最高的当前版本；即使各版本标题不同也会归组。历史版本仍保留在数据库中，不按标题删除或合并。

PDF 与网页冲突时，模型被要求区分资料类型并并列展示，不能用网页静默覆盖教材。PDF 检索失败与“没有检索到资料”分别记录，避免把故障误报为空证据。

## PDF 教材模式

进入任一现有课程，点击左侧「课程资料」。弹窗只保留「PDF 教材模式」，不再提供本地文件选择、课堂笔记粘贴或保存资料入口。

### 上传限制与第三方处理

- 本地课堂资料功能已删除，不再用于学习研究、旧追问、深入讲解或重生成单元；
- PDF 教材模式只接受 `.pdf`，默认最大 100 MB，以原始二进制流上传，不转 Base64 JSON；
- 百炼 PDF 并非不限大小：可通过 `BAILIAN_PDF_MAX_BYTES` 调整，代码允许在 1 KB 至 200 MB 之间设置；实际使用还受百炼账号配额和服务规则约束；
- 每次 PDF 上传前都必须主动勾选明确同意。未确认时后端返回 400，且不会调用百炼；
- PDF、文件名和课程内容将离开本机并发送至阿里云百炼，请先确认教材内容适合第三方处理。

### 云端处理和重建步骤

1. 选择 PDF，勾选第三方上传确认，点击「上传并开始索引」。
2. 服务端预检 `Content-Length`，流式限制实际字节数，验证 `%PDF-` 文件头，同时计算 SHA-256 和 MD5。
3. 服务端执行 `ApplyFileUploadLease`，通过返回的预签名 URL 以 PUT 流式上传 PDF，再以 `AddFile` 和 `DASHSCOPE_DOCMIND` 提交解析。
4. 轮询 `DescribeFile` 至 `PARSE_SUCCESS`；随后执行 `CreateIndex`、`SubmitIndexJob`，并轮询 `GetIndexJobStatus` 至 `COMPLETED`。
5. 每份 PDF 创建独立知识库，以其 `indexId` 检索，避免不同教材的证据混杂；前端持续显示解析、索引阶段和失败原因。
6. 索引成功后，本地待索引副本删除，文档状态变为「可重建」。失败时若本地文件仍保留，可点击「重试索引」；重试会申请新租约并重新上传，不复用失败的文件或索引任务。
7. 填写新课程标题，点击「依据此 PDF 创建课程新版本」。后端先调用百炼 `Retrieve` 获取目录与章节切片；没有原文切片时，在任何 DeepSeek 调用前停止。
8. DeepSeek 依据真实目录切片生成 3—5 个单元的课程骨架。后端再逐单元调用 `Retrieve`；任一单元没有可核验原文都会停止，不保存半成品。
9. 证据齐全后，DeepSeek 生成最终课程。后端验证 `sourceIds` 并阻止跨单元使用 P 编号。
10. 完整课程通过校验后才另存为新课程版本，前端刷新课程列表并打开新版本。

原课程的进度、笔记、对话、错题和 `research` 不被覆盖，也不会复制成新课程的已完成学习记录。服务重启时会尝试恢复未完成索引；进行中的重建会标记中断，避免重复保存。若任务已保存完整新课程，重启恢复会将其识别为已完成。

索引成功后的本地清理**不等于删除百炼云端文件、切片或知识库**。当前补丁不代替你执行云端删除；失败重试也不会自动清理上一次远端文件或知识库。请按自己的保留策略在阿里云侧管理，并注意可能的持续费用。

### 旧 Gemini 数据的兼容边界

旧数据库中的 Gemini Store、文档和 operation 标识不会被当成百炼 `indexId` 使用。旧文档在资料区标为不可用于百炼重建，需要重新上传 PDF。已经保存的旧课程及其证据仍可查看，详情会明确标为旧版 Gemini 记录。

## 在前端查看全部参考资料

进入课程后，左侧课程名称下方显示「参考资料（数量）」：

- `S` 编号表示建课调研实际采用的网络资料，包含课程大纲、书籍目录及其他网页；点击「访问来源」会在新标签页打开原网站；
- `P` 编号表示 PDF 建课原文证据；点击「查看详情」可核对教材内容，不会跳转到伪造的外部地址；
- `R` 编号表示学习中经用户确认后加入新课程版本的研究来源；`E` 编号只用于单次研究回答，不等同于课程永久来源；
- 当前单元下方显示「本单元参考」。`S1、R1` 等按钮打开相应网站，`P1、P2` 等按钮打开该单元自己的证据详情；
- 内置示范课、旧版课程或未启用检索时创建的课程可能没有来源，此时显示空状态；
- 网络外链仅允许 `http/https`，并使用 `target="_blank"` 与 `noopener/noreferrer`。

每条百炼 PDF 证据保存并显示：

- 文件名、所属章节、用途、检索说明和原文切片；
- `pageNumber`：只读取百炼 Retrieve 节点 `metadata` 中明确存在的页码字段；未返回有效正整数时保存 `null`，前端显示「页码未返回」，不根据切片顺序推测；
- `score`、切片 ID 和 `unitIndex`：用于核对检索结果、去重和限定证据所属单元；
- `supportedClaims=[]`：百炼 Retrieve 不提供 Gemini `groundingSupports` 的等价字段，因此新课程不展示或伪造这类支持段落。

前端明确提示：原文和页码来自真实检索记录，但最终课程的每项语义支持并未被独立证明，仍应结合教材核对。

## 在课程 JSON 中核对引用

课程地址：

```text
http://127.0.0.1:8788/api/courses/课程ID
```

每个单元包含 `sourceIds`。建课网络资料使用 `S1、S2……`，PDF 建课证据使用 `P1、P2……`，学习期采用的资料使用 `R1、R2……`。将 `sourceIds` 与同一课程的 `research.sources` 按 `id` 对照，即可形成「单元 → 来源编号 → URL 或 PDF 原文证据」的映射。`researchSessions[].claims[].evidenceIds` 则把单次回答的观点连接到当次 `E` 证据。编号只在对应课程及其检索结果内使用。

百炼 PDF 课程的 `research` 包含：

- `kind=aliyun-bailian-knowledge-base-pdf`、`provider=aliyun-bailian`；
- `searchExecuted=true`、`retrievalVerified=true`：实际执行了百炼 Retrieve；
- `sourceContentVerified=true`：保存的原文来自实际返回节点，页码只来自节点 metadata；
- `semanticSupportVerified=false`：最终课程的每项内容并未经过独立语义支持证明；
- `retriever`、`generator`、`queries`、`outline`、`outlineRetrievalNodes` 和逐单元 `sources`。

`pdfSource` 还保存提供方、PDF 文档 ID、文件名和 SHA-256，`versionOf` 指向原课程。历史事件接口 `http://127.0.0.1:8788/api/history` 会记录 PDF 索引和课程重建结果。

## 学习研究接口

- `POST /api/research-plans`：以 `title` 生成可编辑建课计划；
- `POST /api/courses`：传入 `title`、用户确认的 `plan` 和前端生成的 `progressId`，执行计划式多轮研究并生成课程；
- `GET /api/course-generation/:id`：查询普通课程生成的短期真实阶段进度；与 PDF 索引／重建的百分比任务进度相互独立；
- `POST /api/courses/:id/research`：传入 `lesson`、`question`、`scope`、`action`，可选当前板书 `context` 和最近 `history`；
- `GET /api/courses/:id/evidence`：查看证据中心和待采用数量；
- `POST /api/courses/:id/evidence`：传入 `centerIds` 数组和 `decision=adopt|reject`，批量采用只创建一个版本；
- `POST /api/courses/:id/evidence/:centerId`：保留单条兼容接口，以 `decision=adopt` 另存新版本，或以 `decision=reject` 排除证据。

研究动作包括 `ask`、`verify`、`supplement`、`counterexample`、`case`、`reexplain`。研究接口保存最近 50 次 session，证据中心最多保留 100 项。

## PDF 接口

- `POST /api/courses/:id/pdf-documents`：原始 PDF 流式上传；需要 `Content-Type: application/pdf`、URL 编码的 `X-File-Name` 和确认头 `X-PDF-Consent: aliyun-bailian-knowledge-base-v1`；
- `GET /api/courses/:id/pdf-documents`：文档、解析与索引状态、错误和课程骨架；
- `POST /api/courses/:id/pdf-documents/:documentId/retry`：重试仍保留本地文件的失败索引；
- `POST /api/courses/:id/pdf-rebuild`：以 `documentId` 和可选 `title` 创建异步重建任务；
- `GET /api/courses/:id/pdf-jobs`、`GET /api/courses/:id/pdf-jobs/:jobId`：查询进度和结果课程 ID。

接口按课程校验文档和任务归属。原始上传路由位于 JSON body 解析之前，避免大文件进入 Base64 或 JSON 内存流程。

## 验证

需要 Node.js 22.13+，在原项目执行：

```text
npm test
```

全部 33 项测试使用本地模拟阿里云百炼、DeepSeek 和搜索服务，不消耗真实 API 额度，覆盖：

- 原有课程、学习进度、笔记、练习、导入、证据中心 GET 和访问边界；
- DeepSeek 工具请求顺序、真实搜索轨迹、来源去重与编号注入；
- 缺失、格式错误、虚构或跨单元 `sourceIds` 的阻止逻辑；
- 仅使用核心概念、原理、案例等通用网页证据即可建课，不再自动补充或强制要求大纲／教材目录；
- PDF 第三方确认、大小限制、文件头、MD5/SHA-256、预签名流式上传、解析、建库和索引轮询；
- 解析失败后的新租约重试、逐单元原文、真实 metadata 页码和无证据停止；
- 仅课程不检索百炼 PDF 或网页、PDF 证据足够时不必要联网、联网只发送检索式；
- 通用证据充分性路由能识别间接证据和未满足的来源约束，不依赖特定领域关键词；决策器故障默认补搜；始终联网可绕过自动判断；初步回答仍有证据缺口时自动补搜并重新回答；中国政府网站域名进入权威来源评分；
- 本地课堂资料界面和读写路由已移除，教材与联网范围均不再调用本地资料检索；
- 新证据默认待采用、采用后课程 ID 隔离、原课程板书和待审核状态不变；
- 批量采用只保存一个新版本、连续分配 R 编号、合并同一回答的共同观点及多个来源；批量排除只保存一次；混合无效选择不会部分保存；
- 首页按完整版本链去重，不依赖标题不变，兼容分支和缺失父版本；五阶段进度节点、真实研究／网页读取／报告回调、前后端 `progressId` 轮询，以及 PDF 上传与重建按钮的正常、悬停、禁用紫色样式和证据多选控件；
- 研究回答只转义一次，板书和追问公式入口均归一化 `$…$`、`$$…$$`、`\(...\)`、`\[...\]` 外层分隔符，保留 XSS 防护；
- 研究补充板书保留完整多段讲解、观点摘要独立展示、被采用证据由 E 编号转换为 R 编号；正文清洗同时覆盖新旧 E／R 内联标记、保留普通方括号文本和段落换行，折叠区继续保留可追踪的 R 证据；
- 虚构 E 编号拦截、建课证据缺口触发第二轮检索、研究 UI 入口和安全外链；
- DeepSeek 官方端点复用模型密钥、第三方网关不泄露密钥、显式搜索密钥和旧 Tavily 优先级；
- DeepSeek Search 请求字段、128 字符限制、长摘要映射、Fetch Markdown 正文、计划式建课串联和内网 URL 阻止。

此前已用本地模拟模型、搜索和网页服务完成真实浏览器验收：计划编辑、取消／补充方向、六种研究动作、三种范围、观点证据、排除、采用、新版本和刷新恢复。本轮补充验收仅使用核心概念、应用案例等通用调研方向，未提供任何大纲或教材目录证据，成功生成课程并保存 3 个 S 来源、完成 3 次页面读取；桌面课程页和 375px 手机计划弹窗均无横向溢出，控制台无错误。

本轮已用本地模拟研究记录完成真实浏览器验收：采用证据后生成独立版本，研究补充板书完整显示多段回答并保留换行，观点摘要与 R1 证据在折叠区独立展示；桌面控制台无错误，375px 手机视口无横向溢出。

此前 PDF 链路也已用本地模拟服务完成桌面和手机浏览器验证，包括未同意拦截、上传、索引、重建、自动打开新版本和 P 编号证据查看。

本轮仅百炼 PDF 改造已完成真实浏览器验收：资料弹窗只显示百炼 PDF 区域，唯一文件输入为 `pdfFile`，没有课堂资料文本区、保存资料按钮或本地 `documents` 请求；研究范围显示「查百炼 PDF 教材后回答」。桌面控制台无错误，375px 手机视口和弹窗均无横向溢出。

本轮通用联网决策改造已完成真实浏览器验收：四种范围均显示，选择「始终联网核查」后提示与取值同步更新；桌面控制台无错误，375px 手机视口无横向溢出。

本轮显示修复已用隔离的本地课程数据完成真实浏览器验收：三个历史版本只显示当前版本；上传按钮禁用与悬停状态均为白字深色背景；全选选中两条可采用证据并禁用无支持观点的项目；批量采用后只新增一个版本并生成 R1、R2；含 `<`、`&`、`\land`、行内与展示公式的聊天和追问板书均生成 KaTeX 节点，无公式错误、重复分隔符或可见 HTML 实体；375px 手机弹窗无横向溢出，控制台无错误。

本轮建课进度与按钮修复已用本地模拟模型、Search／Fetch 和网页正文完成真实浏览器验收：页面实际观察到首轮网页调研、候选网页 `1/1` 读取、整理调研报告、生成完整课程和保存完成，课程带着真实 `S1` 引用入库；上传按钮与 PDF 已就绪后的重建按钮正常状态为 `#4f46e5` 紫底白字，悬停为 `#4338ca`，禁用为 `#6366f1` 且仍保留白字；375px 手机视口下五阶段面板和 PDF 弹窗均无横向溢出，控制台与页面脚本无错误。

本轮研究补充板书编号清理已完成真实浏览器验收：同一正文中的 `[E1]`、`[E9]`、`[R15]`、`[R16]` 均不再出现在板书正文、朗读文本或导出的 Markdown 中，多段讲解完整保留；「观点与证据」折叠区仍保留 `[R16]` 及对应观点。桌面和 375px 手机视口均正常，控制台与页面脚本无错误。

本补丁未调用真实阿里云百炼、DeepSeek Search／Fetch、Tavily 或 Brave 账号做端到端测试；DeepSeek 适配器使用官方请求／响应格式完成了本地协议测试。第一次正式使用时，建议先用小型非敏感资料检查实际账号权限、搜索与网页读取、Search／Fetch 计费、PDF 解析和索引、Retrieve metadata、云端费用与保留策略。

## 边界

计划式建课的搜索和正文读取由独立搜索层实际执行；旧 DeepSeek Web Tools 路径则由模型决定是否调用，`tool_choice` 不能强制指定搜索工具。两条路径都在后端设置硬约束：没有真实搜索记录和可用网页证据就不生成网络课程，但不再要求特定资料类别；PDF 没有真实原文证据就不进入课程骨架或最终生成；学习回答引用不存在的 E 编号就拒绝返回。

这些检查能够确认调用发生、引用编号存在、PDF 证据没有跨单元混用、版本采用不覆盖原课程，但不能保证所有检索结果准确，也不能证明最终课程的每项内容都得到来源原文的语义支持。生成内容仍应结合可靠来源核对。
