# SJTUKnow：视觉分析、Canvas 与持续学习研究融合版

本目录是可直接运行的完整项目，不需要覆盖另一个 HyperKnow 目录。前端品牌与冲突样式采用 zjh0401 的 SJTUKnow；视觉分析、连贯课程正文、首页课件草稿和每单元参考融合自 visual-16。

## Windows x64 直接运行

1. 完整解压 ZIP，进入解压后的 `hyperknow` 目录。
2. 如需正式模型、搜索、百炼或视觉能力，复制 `.env.example` 为 `.env` 后填写；也可在右上角配置页面保存本机供应商配置。不要把 `.env` 打包或发送给他人。
3. 在命令提示符执行：

```bat
cd /d "<解压后的项目目录>"
runtime\node.exe portable-launcher.mjs
```

也可双击 `start.bat`，两者使用同一入口。保持窗口开启，访问 `http://127.0.0.1:8788/`。运行包已包含 Windows x64 Node.js 和生产依赖，不需要执行 `npm install`。Canvas 的绑定、组内测试与其他平台说明见 [Canvas 使用说明](canvas/README.md)。

## 融合功能

- **多种建课方式**：无文件联网建课；首页上传一份或多份课件后与网页证据混合建课；从 Canvas 导入；创建空白课程并手工建章。
- **课件与网页视觉分析**：支持 PDF、Office、图片、文本与代码课件；保留百炼切片图片绑定、独立视觉检索、图片选择、身份复核、无损 PNG 裁剪、本地永久视觉资产、网页图片分析及真实失败诊断。Office 图解需要本机 LibreOffice；未安装时保留文字课程。
- **连贯图文课程**：每页以多自然段正文解释概念、机制、例子和适用条件，自然写出真实机构、作者、文件及观点；支持“图片前正文 → 原图 → 图片后正文”，不把视觉模型原始模板当作课程正文。
- **每单元参考**：左侧当前单元显示“本单元参考”，保留网页 S、课件 M／MC、研究 R 与 Canvas 固定版本来源。新切片编号不冒充页码，旧课程中的 P／PC 编号继续兼容。模型返回的缺失、错误或虚构 `sourceIds` 不直接进入课程，后端根据真实证据确定性分配并校验。
- **Canvas 与章节**：保留 Canvas 导入、固定版本资料、更新、作业、日历、章节、练习、设置、学习进度、笔记、对话和错题流程。Canvas 文本发送给模型前仍需明确授权。
- **持续学习研究**：提供计划式多轮网页研究、查证、最新资料、相反观点、案例、换资料重讲、证据审核与独立课程版本。
- **多供应商模型**：支持 Chat Completions、OpenAI Responses、Anthropic Messages；`.env.example` 采用 visual-16 的完整视觉与搜索配置，并补充多供应商和 Canvas 配置。

项目仍使用原生 Node.js HTTP 服务、SQLite 和普通前端脚本，没有 React/Vite 构建步骤。完整包不包含 `.env`、旧 `data`、真实课件、课程或学习记录；`data` 仅提供空运行目录。本地原始课件默认通过 `COURSEWARE_RETAIN_LOCAL=true` 保留，供后续视觉分析与裁剪。

主要新增或融合文件：

- `courseware-visuals.mjs`：多格式视觉分析、选图、复核、裁剪、网页图片与永久资产；
- `courseware-formats.mjs`、`narrative-utils.mjs`：格式识别、正文清洗和图文契约；
- `bailian-pdf.mjs`：多格式上传、课程版本链共享知识库、原文与独立视觉检索、章节/Canvas 联合证据；
- `research-agent.mjs`、`course-search-agent.mjs`：计划研究、学习期证据回答、网页读取、网页图片候选与安全检查；
- `server.mjs`：首页草稿、混合建课、视觉资产与刷新路由、确定性单元引用；
- `public/integration.js`、`public/original.js`、`public/research-ui.js`：SJTUKnow 页面中的每单元参考、视觉控件、图文板书和研究回答；
- `courseware-test.mjs` 及双方原有测试：全部使用本地模拟服务的回归验收。

## 配置

### 使用 Magpie 订阅（立即生效）

1. 在运行学习助手的电脑上启动 [Magpie](https://usemagpie.ai/docs/subscriptions)，在 Magpie 内登录订阅并启用模型。学习助手不会安装 Magpie 或读取订阅登录凭据。
2. 点击右上角模型状态 → **Magpie 订阅** → **检测模型**。首次使用从 Magpie 的 `settings.json` 获取端口提示。Windows 默认路径为 `%USERPROFILE%\.config\magpie\settings.json`，设置了 `XDG_CONFIG_HOME` 时优先使用该目录。读取失败时预填 `3425`，可手动修改。已启用的端口随模型保留，换端口后需重新检测并启用。当前仅列出网关提供的 `codex/`、`claude/`、`copilot/`、`gemini/`、`antigravity/` 订阅模型。检测和启用仅读取网关信息与模型清单。
3. 选择模型后可点 **测试一次**，发送一条固定的短消息，会消耗少量模型额度。点击 **启用订阅** 后，新的课程调研、内容生成、问答和 Canvas 模型辅导会通过该模型处理。课程内容和提问会经 Magpie 转发给对应服务商。学习助手仅在本机数据库记录端口和模型，重启后仍有效。
4. 使用 **切回 API** 恢复原 API 配置。未配置 API 密钥时可选 **返回示范模式**。Magpie 不可用时，学习助手不会自动改用原来的付费模型。请在 Magpie 中检查路由和用量，实际额度取决于订阅和网关配置。

[本机网关接口](https://usemagpie.ai/docs/integrate)仅连接 `127.0.0.1`，用量标识为 `sjtuknow`。联网搜索、百炼文件解析和视觉服务独立配置，可能另行收费。订阅模式不会复用原模型密钥进行搜索，单独指定 DeepSeek 搜索但未提供独立搜索密钥时使用 DuckDuckGo。

### API 与其他服务配置（保存后重启生效）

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

启用 PDF 上传与重建需要配置百炼三项凭据，并启用 Magpie 订阅或配置 API 模型。当前流程直接调用百炼 `Retrieve`，**不需要额外配置 DashScope API Key、agent_id 或已发布知识检索应用**。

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
6. 后端为真实来源分配 `S1、S2……`，再把调研报告和带编号来源交给课程生成模型。模型无需返回 `sourceIds`；后端忽略模型给出的缺失、错误或虚构编号，按单元内容和真实证据重新分配，再验证最终引用均存在且 PDF 证据没有跨单元混用。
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

## 课件教材与视觉模式

进入现有课程的「课程资料」可追加课件；也可在首页先上传可选课件，再与网页调研共同建课。首页草稿不会出现在正常课程列表中，生成成功后复用草稿 ID，避免重复课程。

### 上传限制与第三方处理

- 支持 PDF、Office、常见图片、文本、代码和可规范化为 UTF-8 的文本文件；可执行程序、安装包与压缩归档会被拒绝；
- 默认最大 100 MB，可通过 `BAILIAN_PDF_MAX_BYTES` 在 1 KB 至 200 MB 间调整，实际仍受百炼账号配额与服务规则约束；
- 每次上传前都必须主动确认。未确认时后端返回 400，且不会调用百炼；课件、文件名和课程内容会离开本机，请先确认资料适合第三方处理；
- PDF 与 Office 验证文件头，文本规范化文件会生成独立 UTF-8 索引副本；原文件默认保留供视觉分析。

### 云端处理、重建与图解

1. 服务端流式限制实际字节数，计算 SHA-256 和 MD5，通过 `ApplyFileUploadLease` 与预签名 URL 上传，再以 `DASHSCOPE_DOCMIND` 解析。
2. 同一课程的 `versionOf` 版本链只使用一个百炼知识库，与章节、知识点和版本数量无关。首份就绪课件执行 `CreateIndex`＋`SubmitIndexJob`，后续课件执行 `SubmitIndexAddDocumentsJob`，追加请求显式携带 `SourceType=DATA_CENTER_FILE`。根课程 `courseKey`、每份课件的 `indexOperation=create/add` 和 `indexJobId` 均持久化；重启后按这些字段继续提交或查询，不依赖一次运行内的临时变量。同课程并发上传按版本链根课程串行化，避免重复建库。共享库内按 `doc_id` 隔离单份资料检索，前端显示解析、索引阶段与失败原因。
3. 重建时先调用百炼 `Retrieve` 获取目录、章节和逐单元原文；没有可核验原文时停止，不保存半成品课程。
4. 最终课程的单元引用由后端根据真实证据分配并校验。完整文字课程另存为新版本，原课程的进度、笔记、对话和错题不被覆盖。
5. 首页混合建课分别执行文字检索与独立视觉检索，合并文字切片和带 `metadata.image_url` 的纯图片切片，避免文字 TopK 占满视觉证据名额。多份所选 PDF 会分别预留证据名额，并在保存前校验每份资料都有文字证据实际进入讲次；练习、实践与测评同样校验所选资料的实际引用覆盖，不允许只检索多份而最终只使用第一份。
6. **所有上传入口都进入同一自动图解流程**：首页草稿、普通课程、已有讲次、空白课程和手工建章上传的新课件，索引后都会执行文字证据＋视觉证据检索，并自动调用 `coursewareVisuals.enrichCourse()`。空草稿或空章暂时没有讲次时保持就绪，后续生成讲次后自动执行，不需要先使用“强制插图”。
7. 配置 `VISION_API_KEY` 或 `DASHSCOPE_API_KEY` 后，代理可分析 PDF/Office 页面、原始图片和已采用网页图片，执行选图、图片身份复核、无损 PNG 裁剪与图文正文融合。百炼绑定图、本地课件页和网页候选分别记录 `boundExamined`、`coursewareExamined`、`webExamined`，互不占掉对方的首次分析机会；全课程页面预算和每讲插图上限仍然有效。插图失败只降级并记录原因，不回滚已保存的文字课程。
8. 本地课件图片通过 `/api/visual-assets/:id` 提供永久资产；网页图片只保留来源页面和原图链接，不绕过 401/403、SSRF 或其他访问控制。

练习的“课件出处”优先直接显示切片 `metadata.image_url` 对应的百炼绑定图片，并同时显示该切片的完整文字片段；只有邻近上下文时会明确标注其并非图片自身文字。图片加载失败保留原图链接和文字回退。新证据使用 `M`／`MC` 编号，题干、选项、解析、参考答案和自评要点均清理切片编码；旧练习的 `P`／`PC` 证据关联仍保留，不因显示层清理而失效。

`COURSEWARE_RETAIN_LOCAL=true` 是默认值，索引成功后仍保留本地原始课件供后续图解。设为 `false` 可在索引后删除本地文件，但已有课程可能无法再生成新图解。无论本地是否保留，都不等于删除百炼云端文件、切片或知识库；云端资源与费用需另行管理。

云端明确返回 `Success=false` 的业务拒绝与“请求已发出但结果未知”分开处理：前者允许安全重试；后者仍暂停自动重试，要求先核对云端知识库或任务，避免重复计费和重复资源。若百炼明确返回 `Index.IndexNotExist`，系统会在生成模型前报出具体错误，并把同一版本链中使用该失效 ID 的课件标为可恢复失败。用户核对后点击任一失败课件的“重试索引”，才会显式把本地保留完整的课程课件重建到**同一个替代共享知识库**；系统不会自动另建、删除或合并旧云端资源。任一所需本地文件或 MD5 缺失时停止恢复并保留原映射，需先恢复文件或新建课程重新上传。

### 旧 Gemini 数据的兼容边界

旧数据库中的 Gemini Store、文档和 operation 标识不会被当成百炼 `indexId` 使用。旧文档在资料区标为不可用于百炼重建，需要重新上传 PDF。已经保存的旧课程及其证据仍可查看，详情会明确标为旧版 Gemini 记录。

升级后，新课程及后续上传遵守“一门课程版本链一个知识库”。对历史上已经存在多个百炼知识库的课程，系统会复用最早已就绪的可用知识库，**不会自动合并、迁移或删除其余云端知识库**，也不会冒充旧云端资源已完成严格迁移；如需清理，应先在百炼控制台核对文档归属、费用和保留策略。旧 P／PC 切片编号只在数据兼容层保留，新检索结果使用 M／MC。

## 在前端查看全部参考资料

进入课程后，左侧课程名称下方显示「参考资料（数量）」：

- `S` 编号表示建课调研实际采用的网络资料，包含课程大纲、书籍目录及其他网页；点击「访问来源」会在新标签页打开原网站；
- `M` 编号表示文字课件证据，`MC` 编号表示以视觉内容为主的课件证据；点击「查看详情」可核对教材内容，不会跳转到伪造的外部地址。旧课程的 `P`／`PC` 编号继续可读；
- `R` 编号表示学习中经用户确认后加入新课程版本的研究来源；`E` 编号只用于单次研究回答，不等同于课程永久来源；
- 当前单元下方显示「本单元参考」。`S1、R1` 等按钮打开相应网站，`M1、MC2` 等按钮打开该单元自己的证据详情。编号只标识检索切片，不是页码；页码单独来自百炼 metadata；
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

每个单元包含 `sourceIds`。建课网络资料使用 `S1、S2……`，新建课的文字／视觉课件证据使用 `M1、MC2……`，学习期采用的资料使用 `R1、R2……`；旧课程的 `P1、PC2……` 仍按原 ID 兼容。将 `sourceIds` 与同一课程的 `research.sources` 按 `id` 对照，即可形成「单元 → 来源编号 → URL 或课件原文证据」的映射。`researchSessions[].claims[].evidenceIds` 则把单次回答的观点连接到当次 `E` 证据。编号只在对应课程及其检索结果内使用，不能当作物理页码。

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
- `POST /api/courses/:id/pdf-documents/:documentId/retry`：重试仍保留本地文件的失败索引；对明确的 `IndexNotExist`，显式重建本课程本地完整课件共用的替代知识库；
- `POST /api/courses/:id/pdf-rebuild`：以 `documentId` 和可选 `title` 创建异步重建任务；
- `GET /api/courses/:id/pdf-jobs`、`GET /api/courses/:id/pdf-jobs/:jobId`：查询进度和结果课程 ID。

接口按课程校验文档和任务归属。原始上传路由位于 JSON body 解析之前，避免大文件进入 Base64 或 JSON 内存流程。

## 验证

需要 Node.js 22.13+，在原项目执行：

```text
npm test
```

本次合并版的 **191 项测试全部通过（0 失败、0 取消）**。测试使用本地模拟阿里云百炼、DeepSeek、视觉模型、Canvas 和搜索服务，不消耗真实 API 额度，覆盖：

- 无文件联网建课、首页课件草稿、网页与课件混合建课、空白课程、手工建章和草稿列表隔离；
- 模型缺失、格式错误或虚构 `sourceIds` 不进入最终课程，多份 PDF 均有文字证据实际进入讲次、练习和测评；
- 课程版本链唯一共享知识库、跨版本追加、追加 `SourceType`、同课程并发上传防重复建库，以及共享库内 `doc_id` 检索隔离；
- `courseKey` 与 `create/add` 操作类型跨重启恢复、已有任务只续查不重复提交、明确业务失败与不确定结果分流，以及追加或检索遇到 `IndexNotExist` 后的显式单共享库重建；
- PDF/Office/图片/文本格式、第三方确认、大小限制、文件头、上传、解析、索引、重试和永久本地保留；
- 所有上传入口的自动图解、文字与独立视觉检索、纯图片切片上下文、选图、身份复核、无损裁剪、图文融合、视觉资产与失败降级；
- 百炼绑定图、本地课件页、网页候选的独立分析计数，练习图片／完整文字出处、图片失败回退、新 M／MC 编号与旧 P／PC 数据兼容；
- Canvas 导入、固定版本、授权、更新、章节、练习、作业、日历及 PDF/Canvas 混合证据；
- 多供应商协议、仅临时传输错误重试、研究证据审核、版本隔离、前端任务锁和视图切换保护；
- 左侧“本单元参考”、S／M／Canvas 来源、图片前后正文和公式/XSS 安全渲染。

真实 Chromium 验收使用独立临时数据，未读取或复制真实 `.env`、课程库和学习记录。普通课程与手工建章课程均可同时选择两份 PDF，并显示完整 10 题及双文档出处；百炼绑定图片、完整文字片段、邻近上下文和图片加载失败回退均通过检查，题干与选项不含切片编码。桌面和 390px 手机视口无横向溢出，控制台无错误或警告，本地视觉资产请求返回 200。便携启动入口也已实际启动服务。

未使用真实 DeepSeek、百炼、视觉模型、Canvas 账号做云端端到端验证；Windows 原生依赖按 Windows x64 安装并检查包架构，但未在 Linux 沙箱中冒充执行 Windows 二进制。第一次正式使用时，请先用小型非敏感资料检查账号权限、模型协议、搜索与网页读取、DocMind 解析、Retrieve metadata、视觉模型、云端费用和保留策略。

## 边界

计划式建课的搜索和正文读取由独立搜索层实际执行；旧 DeepSeek Web Tools 路径则由模型决定是否调用，`tool_choice` 不能强制指定搜索工具。两条路径都在后端设置硬约束：没有真实搜索记录和可用网页证据就不生成网络课程，但不再要求特定资料类别；PDF 没有真实原文证据就不进入课程骨架或最终生成；学习回答引用不存在的 E 编号就拒绝返回。

这些检查能够确认调用发生、引用编号存在、PDF 证据没有跨单元混用、版本采用不覆盖原课程，但不能保证所有检索结果准确，也不能证明最终课程的每项内容都得到来源原文的语义支持。生成内容仍应结合可靠来源核对。
