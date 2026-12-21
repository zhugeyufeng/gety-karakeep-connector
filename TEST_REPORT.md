# 验证报告
验证日期：2026-12-21；目标：Gety 0.8.0；本机 Linux x86_64 Deno 2.9.9 / Node.js 运行环境。

## 已验证
- 官方 sample commit 8e24ceed33610a58b28b6b933403bd6b78627d0e，vendored SDK 0.7.0 / protocol 0.2.0。SDK 文件 SHA-256 对照 SOURCE.json 通过。
- Karakeep 官方 OpenAPI：bookmarks、lists、list bookmarks、assets 路径与 Bearer 认证、分页响应；核对官方 main 中实际 preview 路由。
- deno task verify 成功；Manifest JSON Schema 验证通过；源码类型检查通过；esbuild 成功，SDK 保持 external。
- Deno 测试：16 通过、0 失败（4 个连接器测试组合覆盖 HTML、PDF、大小限制、分页、列表更新、首次/增量、401失败保护、重复游标、二次删除确认、重新出现、取消、换 Key 保护；12 个官方 runner/sandbox 测试）。
- 官方 vendored host runner，真实本机 HTTP 模拟 Karakeep，按 manifest 授权沙箱（仅 localhost 的指定端口，不授予 unrestricted）。首轮 2 upserts、0 deletes、state committed；第二轮 0 upserts、0 deletes、state committed。模拟网页关联的 PDF 实际内容 “Karakeep PDF integration test” 在输出正文中存在。

- 最终 ZIP 解压到不含 node_modules 的隔离目录，再次运行官方 host runner 成功；首轮 2 upserts、第二轮 0 upserts；PDF 文本仍可检索。该运行使用 --no-remote --no-npm 的实际沙箱子进程。

## 验证边界
不是实际 Gety 0.8.0 GUI、Server Edition 或用户 Karakeep 实例的端到端验收；无真实 URL/API Key。SDK 是官方最新公开 sample 中 vendored 0.7.0 合约，尚无独立 0.8.0 runtime 测试。PDF 解析测试使用含文字的单页 PDF；加密/扫描/特殊编码、复杂大 PDF、旧 API 和并发分页不保证完整提取。未公开发布 GitHub/NPM。具体限制详见 README。
