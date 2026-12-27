# Roamly 管理 Web｜技术栈与解决方案

Roamly 管理 Web 面向平台运营与值班人员，覆盖账号、商户与商品治理、交易、财务、客服、AI 配置、监控和告警。首页从当前环境读取业务与健康数据。管理端根据服务端权限显示入口，变更、审计与资金计算由后端负责。

## 技术栈

| 领域       | 技术与版本                                             | 用途                                     |
| ---------- | ------------------------------------------------------ | ---------------------------------------- |
| 前端框架   | Vue 3.5.30、TypeScript 5.9.3                           | 组件化页面和类型安全                     |
| 构建工具   | Vite 7.3.2、Node.js 24.x、pnpm 11.x                    | 开发、构建和依赖管理                     |
| UI 与图表  | Element Plus 2.13.5、Element Plus Icons                | 管理表格、表单和反馈                     |
| 状态与路由 | Pinia 3.0.4、Vue Router 5.0.3                          | 会话、权限和页面导航                     |
| 网络层     | Axios 1.13.6                                           | 统一鉴权、响应解包和错误映射             |
| 实时通信   | EventSource（SSE）                                     | 审核、退款、核销和结算资源刷新           |
| 质量保障   | ESLint 9.39、Prettier 3.8、Vitest 4.0、Playwright 1.62 | 静态检查、单元测试、端到端测试和构建校验 |

## 核心解决方案

### 认证、路由和权限三层防线

- 独立模式沿用管理员账号登录和 `Bearer` 请求。登录成功后回查 `/v1/admin/auth/me`，401 时清理本地会话。
- 统一模式只通过同源 `/control` 登录。浏览器以 Cookie 关联会话，按标签页选择单体或微服务，向目标环境换取当前权限。切换成功后中止旧请求、关闭订阅、销毁旧页面及确认框。
- Vue Router 路由元数据声明 `public`、`permission` 和标题，导航守卫负责登录、强制改密和无权访问跳转；页面按钮仍需以后端权限为最终依据。

### AI 助手与系统管理

- **AI 配置** 按模型、推理、提示词、工具、记忆、语音、额度与版本分区。可检查已部署凭据是否就绪，页面只执行本地探测。模型固定为 `deepseek-v4.1-flash-1017`，主、轻角色分开配置。外部调用能否运行由后端已核实的额度和开关共同决定。
- **额度** 可选“停用”“自定义上限”或“不限次数”。页面分别显示当前环境的日上限、共享池剩余次数和 Token 用量。选择“不限次数”仍需满足[共享池的免费额度规则](https://github.com/Rayekry777/Roamly-control/tree/main/quota-server)。
- **版本与回滚** 从服务端读取变更与实例回执。超级管理员在指定环境中填写原因、核对变更并确认。提交结果不明时按原请求查询，禁止自动重发。回滚创建新版本，已消耗的额度不恢复。
- **运行健康、告警中心、在线诊断** 在统一模式按环境查看指标趋势、服务检查、脱敏日志与投递统计。具备管理权限时可设置规则和维护时段，邮件和 Webhook 使用部署时登记的别名。离线环境只显示服务端授权的只读视图。开发时也可启用下方的微服务直连模式，检查单个环境。

### 治理与资金操作的安全边界

- 商户申请、门店和团购券审核使用明确的状态动作；操作按钮按权限和当前状态收敛，提交携带 `Idempotency-Key` 防止重复审核或重复变更。
- 退款、核销撤销、佣金规则和结算批次均展示服务端返回的金额、状态和时间；前端只提交操作意图，不重新计算资金结果。
- XLSX 导出走独立二进制请求，统一处理 Blob 错误响应，并沿用管理员鉴权；导出字段和数据范围由服务端白名单控制。

### 统一 HTTP 模型和错误体验

- `src/api` 按账号、治理、运营、财务、审核和实时能力拆分；`client.ts` 将 `{code,message,data}` 解包为业务数据，将错误转换为带状态、业务码和字段错误的 `ApiError`。
- 表格查询保留筛选条件和分页模型，详情和操作完成后按资源回查，避免本地乐观更新造成状态漂移。
- 网络失败、响应结构异常、字段校验和无权限分别给出可操作提示；表单错误优先定位到字段，系统错误保留后端业务码便于排查。

### SSE 实时刷新与降级

- 管理布局先通过短期票据建立 SSE，监听 `PAYMENT_UPDATED`、`REFUND_UPDATED`、`VOUCHER_REDEEMED`、`MERCHANT_REVIEWED` 和 `SETTLEMENT_UPDATED` 等资源事件。
- 事件只表示“资源发生变化”，页面收到后重新请求对应 REST 数据，资金和审核结果不依赖浏览器事件内容。
- 连接断开或票据获取失败时自动重试，并每 30 秒触发一次 `FALLBACK_REFRESH`；页面显示连接状态，保证弱网下仍可使用。

- 统一模式下，告警流与业务流独立。接收创建或恢复事件后重新拉取告警，离线只读时仍可接收告警。

## 工程结构

```text
src
├─ api           HTTP、二进制导出和 SSE 接口
├─ stores        管理员会话与权限状态
├─ router        路由、权限元数据和导航守卫
├─ layouts       管理工作台布局与实时连接
├─ views         运营、治理、交易、财务、AI 和系统管理页面
├─ components    表格、表单、状态和反馈组件
├─ types         HTTP、管理员、交易和财务模型
└─ styles        Roamly 主题令牌与全局样式
```

页面边界和验收标准见[管理端功能细节说明](docs/管理端功能细节说明.md)；跨端状态机、权限和资金规则见[后端 README](https://github.com/Rayekry777/Roamly/blob/master/README.md)与[退款客服资金细节](https://github.com/Rayekry777/Roamly/blob/master/docs/project-details/退款客服与资金结算业务细节.md)。

## 本地开发与验证

```text
pnpm install --frozen-lockfile
pnpm dev
pnpm format:check
pnpm verify
pnpm test:e2e
pnpm test:control
```

默认构建为独立模式，使用 `/api` 前缀，可通过 `VITE_API_BASE_URL` 覆盖。

使用 `pnpm dev:cloud` 启动 [微服务直连开发入口](http://127.0.0.1:5174)。仅监听本机，自动设置 `VITE_CONTROL_ENABLED=false` 和 `VITE_CLOUD_DIRECT=true`。请使用实际的开发环境管理员账号登录。业务请求通过同源 `/api/v1/` 转发到 `192.168.126.129:18080`，页面的业务操作会影响开发库。单独运行 `pnpm dev` 仍启动 5173 的本地单体入口。

直连时无需额外部署 SSO。每次读监控都向网关核验当前用户，只对已启用且无需改密的平台管理员开放。开发机需已配置 OpenSSH、已确认的主机指纹和用户目录下的 `.ssh/streamora_vm`，连接 `ub001@192.168.126.129`。主机和 Docker 计数来自只读命令，应用指标来自 Prometheus。告警页只读取 Alertmanager 当前告警，日志页只读取 Loki 的指定服务和时段。采样按页面请求触发，趋势最多保留最近一小时，重启后重新积累。没有直连监控写入接口，不公开监控端口。AI 入口按已部署服务授予的权限显示。缺少采样或连接失败时不补演示值。

如要做真实联调，先启动上述 `pnpm dev:cloud`，再向单独测试进程注入开发管理员凭据 `ROAMLY_TEST_ADMIN`、`ROAMLY_TEST_PASSWORD`，同时设置 `ROAMLY_CLOUD_LIVE=1`、`VITE_CLOUD_DIRECT=true`、`VITE_CONTROL_ENABLED=false`。执行 `pnpm exec vitest run tests/cloud-live.test.ts` 会经过真实网关登录，渲染运营摘要及监控，读取当前告警、语音服务日志后退出测试会话。该用例默认跳过。不要在客户端环境变量、命令行参数或日志里保存凭据。

构建统一模式时，在 PowerShell 中执行以下命令。

```powershell
$env:VITE_CONTROL_ENABLED = 'true'
pnpm build
Remove-Item Env:VITE_CONTROL_ENABLED
```

将 `dist/` 放到与控制服务同源的站点，静态路由回退到 `index.html`。将 `/control/**` 转发到独立的 Roamly-control，保留 Cookie、请求头、重定向与查询参数，关闭 SSE 响应缓冲。勿在任何 `VITE_*` 变量中放置凭据。统一模式不会在认证错误时自动切换到本地密码。

`pnpm verify` 检查类型、ESLint、Vitest 并生成独立站点构建。清除统一构建开关后再运行独立站点的 `pnpm test:e2e`。`pnpm test:control` 单独构建 `dist-control/` 并运行统一模式用例。两套 Playwright 用例使用本地 HTTP 模拟，可用 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定已有 Chrome。真实统一登录、环境授权和消息投递仍需部署后分别验收，详见[统一管理端操作与验收](docs/管理端功能细节说明.md#统一管理端操作与验收)。

计费与补贴计算统一见 [计费、补贴与结算计算细节](https://github.com/Rayekry777/Roamly/blob/master/docs/project-details/计费、补贴与结算计算细节.md)，页面操作说明继续维护在本项目对应细节文档。
