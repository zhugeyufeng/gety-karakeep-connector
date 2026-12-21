# Gety Karakeep Connector

适用于 Gety 0.8.0 的非官方只读数据连接器，基于 Gety 官方 Sample Connector SDK 合约与 Karakeep REST API。无需 MCP Gateway，也不需要额外的 LLM。Gety 自己负责全文和语义索引；Karakeep 负责管理、抓取、摘要和归档。

## 1. 安装（无需 Node.js 或 Deno）

在 Gety 中打开「设置 → 连接器 → 从远程安装 → npm」，输入 `gety-karakeep-connector`。审查网络权限后，填写 Karakeep 服务地址和 API Key。

```bash
gety connector install --npm gety-karakeep-connector
```

也可以在「从远程安装 → GitHub」中输入 `zhugeyufeng/gety-karakeep-connector`，或使用 CLI：

```bash
gety connector install --github zhugeyufeng/gety-karakeep-connector
```

### 从本地文件夹安装

1. 解压 ZIP 到一个永久保留的目录，例如 `D:\GetyConnectors\gety-karakeep-connector`。确保此目录下直接存在 `manifest.json` 和 `dist/main.js`。
2. 在 Karakeep 设置 → API Keys 创建一个 API Key，复制一次。不要将密钥写进源码或提交到 GitHub。
3. 打开 Gety 0.8.0，进入 Settings → Connectors → Install from local folder（中文界面为设置 → 连接器 → 从本地文件夹安装）。选择上述目录，不是 zip 文件。
4. 审查并允许网络权限：仅用户配置的 Karakeep 地址/端口。填写 URL 与 Key，保存后启动同步。
5. 首轮完成后搜索一个已知的书签标题或正文中的词；使用 Gety 的连接器过滤项只看 Karakeep。
6. 搜索结果默认打开 Karakeep 的书签详情页。选择原始网页则优先打开书签的原 URL，文本与上传 PDF 无原 URL 时回到 Karakeep。

Gety Server 0.8.0：连接器目录须位于 Gety Server 进程能够读取的机器/容器路径中，Karakeep 地址也必须从该机器/容器可达。Docker 不应填写宿主机的 localhost；如有共享 Docker 网络，可填写 Karakeep 服务名与内部端口。Server 版的安装入口请以实际 Web UI/CLI 版本为准；可先执行 `gety connector --help` 查本地文件夹安装参数。未在 Server Edition 真实客户端验证。

## 2. 配置

| 字段 | 默认 | 说明 |
|---|---|---|
| server_url | 必填 | Karakeep 根地址，例如 https://bookmarks.example.com 或 http://192.168.1.20:3000；可带 /api/v1，连接器会规范化 |
| api_key | 必填 | Karakeep API Key（密码字段，不是 Gety API Key） |
| page_size | 100 | 1～100，每页数量 |
| sync_lists | true | 获取收藏列表及父级路径，包含 API 返回的 smart list |
| sync_pdfs | true | 已提取 PDF 文本及本地 PDF 文本提取 |
| max_pdf_mb | 30 | 下载大小限制 1～100 MiB；已提取文本不需要下载 |
| max_pdf_pages | 300 | 本地 PDF 文本提取最多页数 1～1000 |
| link_target | karakeep | karakeep / original |
| 调度 | 900 秒 | 在 Gety 的连接器调度界面调整（如版本支持） |

仅在可信内网使用 HTTP，公网建议 HTTPS。连接器不跟随重定向，须直接填写最终地址。使用自签证书时请将 CA 正确配置到 Gety 运行环境的系统信任链，不要关闭证书校验。更换 URL 或 API Key 后需通过 Gety 的 Rebuild index 重新构建，以防不同账户的书签混在同一索引。

## 3. 同步逻辑与范围

- 直接请求 `GET /api/v1/bookmarks?includeContent=true&limit=...&cursor=...`，分页结束以 nextCursor=null 为准；归档与普通书签均同步。自动标签、人工标签、AI 摘要、笔记和原 URL 进入文档。
- 列表：`GET /api/v1/lists` 与各列表的 `GET /api/v1/lists/{id}/bookmarks` （分页）组成成员映射，保存父级路径，列表改名也会触发索引更新。仅包含 API 可见的列表与书签。
- 网页：HTML 转可搜索文本，过滤脚本、样式和图片。若 inline HTML 缺失，则尝试读取 contentAssetId；HTML 资源最多 8 MiB。
- PDF：普通 PDF 书签、网页 PDF 归档及文件名以 .pdf 结尾的附件。优先复用 Karakeep 返回的 PDF 正文；其他 PDF 通过 `GET /api/v1/assets/{id}` 获取二进制，用 bundled PDF.js 本地提取文本。扫描图像型/加密/缺字体或特殊编码 PDF 可能无法提取；不额外执行 OCR；过大或解析失败时保留提示和元数据。
- 每条书签生成一个稳定 ID `karakeep:<bookmark-id>`，PDF 正文并入同一条文档；索引以 100 万字符为上限。列表、标签、摘要、正文与笔记统一进入全文检索。
- 增量是**索引层增量**：Karakeep 当前 API 没有可靠的 modified-since 查询，故每轮完整分页扫描，对构建后的文档计算 SHA-256，与 Gety 的 lastState 比较，只 upsert 改变的文档。PDF 未有服务器已提取正文时每轮可能重新下载/解析；大型书签库建议延长调度间隔或关闭 PDF。同轮只读，无 Karakeep 写操作。
- 删除保护：仅当完整扫描成功之后才记录缺失，两轮连续完整成功扫描仍缺失才从 Gety 索引删除；网络失败、401、403、异常页或重复 cursor 使整轮失败，不执行删除。API 分页并非事务快照，双轮确认只能降低而非消除并发变动的风险。
- 状态仅由官方宿主成功提交后生效；分批（25 条）提交。如果宿主在应用部分更新时异常，通常下轮能重放收敛；极端情况下新写入文档随即在源删除且提交状态失败，需 Rebuild index 清理。大型初始索引会暂存变化文档在内存。
- 网络：只向配置地址 GET，请求超时约 60 秒；429/5xx/网络错误有限重试；不输出 API Key。SDK 的状态中有服务器地址+Key 的 SHA-256 指纹（不是 Key 明文）。Gety 会本地索引你的书签数据，启用 AI 分享时仍以 Gety 数据共享设置为准。

## 4. 开发、复现测试

需要 Node.js 22+、npm、Deno 2.x；Python 3 仅用于 fixture HTTP 服务及 release 打包。项目已包括构建后的可安装 bundle。

```bash
npm ci
deno task verify
deno task build
```

检查流程：生成 manifest 类型、vendor SDK 完整性哈希检查、TypeScript 类型检查、Deno 单元/沙箱测试、esbuild（SDK external，PDF.js 与 HTML parser bundle 内置）、manifest schema 检查。

单独执行：

```bash
deno task check
deno task test
deno task sync-sdk:check
deno task build
```

本地模拟服务测试，在两个终端运行：
```bash
python3 tests/mock_server.py --port 8765
```
复制 `.env.example` 为 `.env` 并修改 SERVER_URL=http://127.0.0.1:8765、API_KEY=test-key、PAGE_SIZE=1，再执行：
```bash
deno task runner -- --reset-state --polls 2 --interval 0
```
首次预期 2 upserts，第二轮 0 upserts，PDF fixture 文本出现在 dev/runs/*/docs/。真实服务器调试可将 .env 改为自己的参数。runner 输出包含同步的私有原文，勿公开 dev/runs 与 .env。Windows 可用 PowerShell `Copy-Item .env.example .env`。

## 5. 项目文件

- manifest.json：Gety 配置、网络授权、入口、调度和跳转字段。
- src/api.ts / types.ts：认证、分页、列表、附件下载、边界检查。
- src/index.ts：正文转换、元数据、列表收集、增量索引、删除保护。
- src/pdf.ts：本地 PDF 文本提取。
- src/index.test.ts：模拟 API 的单元与同步行为测试。
- tests/mock_server.py、tests/fixtures/sample.pdf：本机 HTTP 模拟，包含 PDF fixture。
- vendor/gety-deno：官方 SDK、runner、JSON Schema 和来源记录；未修改。
- dev/：官方样例的本地 runner、sandbox 和对应测试。
- dist/：Gety 直接加载的构建产物，安装不需要 npm ci。
- scripts/：构建、manifest 生成、schema 与 SDK 检查、release 打包。
- licenses/：第三方许可文本；THIRD_PARTY_NOTICES.md：来源和注意事项。
- TEST_REPORT.md：验证结果与边界。

## 6. 后续更新及自发布

修改源码后执行 `deno task verify`，再在 Gety 中 Restart。需要彻底重索引时使用 Rebuild index。

发布新版本时，更新 `manifest.json` 和 `CHANGELOG.md`，运行 `deno task verify` 和 `deno task package`。提交后推送与 manifest 版本匹配的标签（如 `v0.1.0`），并在 GitHub Release 上传 `release/manifest.json` 和 `release/karakeep-<version>.zip`。ZIP 根目录包含 manifest 和构建入口。安装 GitHub Release 的用户需要删除已安装的连接器，再安装新版本。[Gety 发布指南](https://docs.gety.ai/zh-Hans/build-a-connector#发布连接器)

## 7. 官方资源与兼容性

- Gety 0.8.0 发布记录：https://gety.ai/changelog/
- 官方 Sample：https://github.com/gety-ai/gety-sample-connector commit 8e24ceed33610a58b28b6b933403bd6b78627d0e；vendored SDK 对应 Gety 0.7.0 / protocol 0.2.0，官方样例 min_gety_app_version=0.7.0。
- Gety connector reference：https://docs.gety.ai/connector-reference
- Karakeep API：https://docs.karakeep.com/api/karakeep-api/；OpenAPI：https://github.com/karakeep-app/karakeep/blob/main/packages/open-api/karakeep-openapi-spec.json （参考公开 v0.36.0 文档）。
- Karakeep 书签详情 URL 已核对官方 main 源码路由 apps/web/app/dashboard/preview/[bookmarkId]/page.tsx。

实测官方 vendored runtime、manifest schema、构建及模拟 HTTP，不代表真实 Gety 0.8.0 桌面/Server 与你的 Karakeep 实例已经安装联调；旧版本 Karakeep 的 API 字段/列表/附件端点可能不一致。

## 许可证

项目原创内容采用 [MITNC-1.0](LICENSE)。第三方组件的出处和许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 及 `licenses/`。
