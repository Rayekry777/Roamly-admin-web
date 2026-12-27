import { test, expect, type Page } from "@playwright/test";

const model = "deepseek-v4.1-flash-1017";
const config = {
  enabled: true,
  actionsEnabled: false,
  providerRef: "dashscope",
  region: "cn-beijing",
  credentialRef: "DASHSCOPE_API_KEY",
  main: { enabled: true, model },
  light: { enabled: true, model },
  inference: {
    temperature: 0.2,
    maxTokens: 600,
    timeoutMs: 5000,
    enableThinking: false,
  },
  memory: { readEnabled: true, learningEnabled: true, retentionDays: 60 },
  audio: {
    asrEnabled: false,
    ttsEnabled: false,
    speaker: "longwan_v2",
    asrModel: "paraformer-realtime-v2",
    ttsModel: "cosyvoice-v2",
    timeoutMs: 3000,
  },
  quota: { dailyLimit: 0, reserveTokens: 1000 },
  tools: { enabled: ["searchShops"], maxCalls: 4 },
  prompts: {
    persona: "你是本地向导",
    recommendation: "请在{{city}}推荐餐厅",
    followUp: "请确认预算",
  },
};
const now = "2026-12-27T08:00:00Z";
const checks = {
  status: "UP",
  checkedAt: now,
  services: [
    {
      name: "voice",
      status: "DEGRADED",
      latencyMs: 16,
      detail: "未核验模型额度",
      checkedAt: now,
    },
  ],
  metrics: [{ name: "cpu", value: 14, unit: "%", checkedAt: now }],
};
const admin = {
  id: "1",
  username: "admin",
  displayName: "值班人",
  role: "PLATFORM_ADMIN",
  roleLabel: "平台管理员",
  status: "ACTIVE",
  statusLabel: "启用",
  forcePasswordChange: false,
  permissions: [
    "admin:dashboard:read",
    "admin:ai:read",
    "admin:ai:edit",
    "admin:ai:publish",
    "admin:ai:rollback",
    "admin:monitor:read",
    "admin:alert:ack",
    "admin:alert:manage",
    "admin:diagnostic:read",
  ],
};
async function fixture(page: Page, alreadyReleased = false) {
  const calls: string[] = [],
    leaks: string[] = [];
  let released = alreadyReleased;
  const alert = {
    id: "ev1",
    title: "语音服务降级",
    detail: "额度未核验",
    status: "FIRING",
    severity: "WARNING",
    read: false,
    createdAt: now,
    ackBy: "",
  };
  let draft: typeof config | undefined;
  await page.route("**/control/**", async (route) => {
    const r = route.request(),
      path = new URL(r.url()).pathname,
      method = r.method();
    calls.push(method + " " + path);
    const headers = r.headers();
    const respond = (data: unknown) =>
      route.fulfill({ json: { code: "OK", message: "成功", data } });
    if (
      headers.authorization ||
      (method !== "GET" && headers["x-csrf-token"] !== "demo-csrf")
    )
      leaks.push(path);
    if (path === "/control/session")
      return respond({
        displayName: admin.displayName,
        environments: [
          { code: "mono", name: "单体", online: false },
          { code: "cloud", name: "微服务", online: true },
        ],
        csrfToken: "demo-csrf",
      });
    if (path === "/control/logout") return respond({});
    if (path === "/control/contexts") {
      const { envCode } = r.postDataJSON();
      return respond({
        contextId: "ctx-" + envCode,
        envCode,
        admin,
        offline: envCode === "mono",
      });
    }
    const env = path.split("/")[3];
    const endpoint = path.replace("/control/e/" + env, "");
    if (["/alert-events", "/v1/admin/events"].includes(endpoint))
      return route.fulfill({
        contentType: "text/event-stream",
        body: "event: connected\ndata: {}\n\n",
      });
    if (headers["x-control-context"] !== "ctx-" + env) leaks.push(path);
    if (endpoint === "/v1/admin/event-tickets")
      return respond({ ticket: "demo" });
    if (endpoint === "/health/summary" || endpoint === "/diagnostics")
      return respond(checks);
    if (endpoint === "/metrics") return respond(checks.metrics);
    if (endpoint === "/logs")
      return respond([
        { time: now, service: "voice", message: "已完成本地只读检测" },
      ]);
    if (endpoint === "/alerts") return respond([alert]);
    if (endpoint === "/alerts/ev1/read") {
      alert.read = true;
      return respond(true);
    }
    if (endpoint === "/alerts/ev1/ack") {
      alert.ackBy = "值班人";
      return respond(true);
    }
    if (endpoint === "/channels")
      return respond([
        {
          id: "e",
          type: "email",
          configured: false,
          enabled: false,
          recipient: "mail-group",
          pendingCount: 1,
          failedCount: 2,
          sentCount: 23,
          severity: "WARNING",
        },
      ]);
    if (endpoint === "/rules")
      return respond([
        {
          id: "cpu",
          version: 1,
          name: "CPU 负载",
          enabled: true,
          threshold: 80,
          duration: 300,
        },
      ]);
    const action = endpoint.replace("/v1/admin/ai", "");
    if (action === "/config")
      return respond({
        envCode: env,
        config,
        draft,
        draftId: draft ? "3" : null,
        activeRevision: released ? "4" : "2",
        checksum: "demo",
        credentialConfigured: false,
        lockVersion: 1,
        policyEpoch: 1,
      });
    if (action === "/capabilities")
      return respond({
        envCode: env,
        models: [model],
        tools: ["getWeather", "searchShops"],
        credentialConfigured: false,
        quotaVerified: false,
      });
    if (action === "/usage")
      return respond({
        quotaVerified: false,
        tokens: 0,
        requests: 0,
        remainingTokens: null,
        items: [],
      });
    if (action === "/draft" || action === "/draft/validate") {
      if (method === "PUT") draft = r.postDataJSON().config;
      return respond({
        lockVersion: 2,
        retentionImpact:
          r.postDataJSON().config.memory.retentionDays < 60
            ? {
                previousDays: 60,
                retentionDays: 30,
                affectedUsers: 3,
                affectedPreferences: 4,
                affectedSignals: 20,
                available: true,
              }
            : undefined,
        valid: true,
        draftId: "3",
        errors: {},
        diff: ["修改模型开关"],
        checksum: "demo",
      });
    }
    if (action === "/confirmations")
      return respond({
        confirmationId: "ticket",
        expiresAt: new Date(Date.now() + 60000).toISOString(),
        diff: ["修改模型开关"],
        checksum: "demo",
      });
    if (action === "/releases") released = true;
    if (action.startsWith("/releases/by-request/"))
      return respond({
        id: "4",
        status: "PARTIAL",
        expected: 2,
        applied: 1,
        instances: [],
      });
    if (
      action === "/releases" ||
      action === "/releases/4" ||
      action === "/releases/2" ||
      action === "/rollbacks"
    )
      return respond({
        id: "4",
        expected: 2,
        applied: 1,
        status: "PARTIAL",
        instances: [
          {
            instanceId: "voice-1",
            revision: "4",
            status: "ACTIVE",
            updatedAt: now,
          },
        ],
      });
    const revision = {
      id: "2",
      operatorId: "1",
      createdAt: now,
      kind: "RELEASE",
      reason: "初始发布",
      config,
      baseRevision: "1",
      diff: ["启用助手"],
    };
    if (action === "/revisions")
      return respond({ items: [revision], total: 1 });
    if (action.startsWith("/revisions/"))
      return respond({ ...revision, id: action.split("/").pop() });
    return route.fulfill({
      status: 404,
      json: { code: "UNEXPECTED", message: "未登记" },
    });
  });
  return { calls, leaks };
}
async function login(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /微服务.*可连接/ }).click();
  await expect(
    page.getByRole("heading", { name: "值班人，欢迎回来" }),
  ).toBeVisible();
}
test("八个模块、保存草稿、确认发布与实例部分生效", async ({ page }) => {
  const { calls, leaks } = await fixture(page);
  await login(page);
  await page.goto("/ai/config");
  const nav = page.getByRole("navigation", { name: "配置模块" });
  await expect(nav.getByRole("button")).toHaveCount(8);
  for (const text of [
    "推理",
    "提示词",
    "工具",
    "记忆",
    "语音",
    "额度",
    "版本",
    "模型",
  ]) {
    await nav.getByRole("button", { name: new RegExp(text) }).click();
    await expect(
      page.getByRole("heading", { name: text, exact: true }),
    ).toBeVisible();
  }
  await page
    .locator("label")
    .filter({ hasText: "启用助手" })
    .locator(".el-switch__core")
    .click();
  await page.getByRole("button", { name: "保存草稿" }).click();
  await page.getByRole("button", { name: "发布草稿" }).click();
  await page.getByRole("textbox", { name: "操作原因" }).fill("服务验证");
  await page.getByRole("button", { name: "核对变更" }).click();
  await expect(page.getByText("修改模型开关")).toBeVisible();
  expect(calls.filter((c) => c.endsWith("/releases"))).toHaveLength(0);
  await page.getByRole("button", { name: "确认发布" }).click();
  await expect(page.getByText(/部分生效.*1\/2/)).toBeVisible();
  expect(calls.filter((c) => c.endsWith("/releases"))).toHaveLength(1);
  expect(leaks).toEqual([]);
});
test("不限每日次数保存为 -1，重新读取后仍需核对变更和确认发布", async ({
  page,
}) => {
  const { calls, leaks } = await fixture(page);
  await login(page);
  await page.goto("/ai/config");
  await page.getByRole("button", { name: /额度/ }).click();
  await expect(page.getByRole("radio", { name: "停用" })).toBeChecked();
  await page.getByRole("radio", { name: "不限次数" }).check();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(1);
  const request = page.waitForRequest(
    (r) => r.method() === "PUT" && r.url().endsWith("/v1/admin/ai/draft"),
  );
  await page.getByRole("button", { name: "保存草稿" }).click();
  expect((await request).postDataJSON().config.quota).toEqual({
    dailyLimit: -1,
    reserveTokens: 1000,
  });
  await expect(page.getByText("已保存草稿", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "重新读取" }).click();
  await expect(page.getByRole("radio", { name: "不限次数" })).toBeChecked();
  await expect(page.getByText("当前目标 · 停用模型请求")).toBeVisible();
  await page.getByRole("button", { name: "校验", exact: true }).click();
  await page.getByRole("button", { name: "发布草稿" }).click();
  await expect(
    page.getByText(/停用模型请求 → 不限每日次数。仍受共享池/),
  ).toBeVisible();
  await page.getByRole("textbox", { name: "操作原因" }).fill("调整请求策略");
  await page.getByRole("button", { name: "核对变更" }).click();
  await expect(page.getByRole("button", { name: "确认发布" })).toBeVisible();
  expect(calls.filter((c) => c.endsWith("/releases"))).toHaveLength(0);
  expect(leaks).toEqual([]);
});
test("切换至离线环境后不遗留配置权限与旧确认框", async ({ page }) => {
  const { calls, leaks } = await fixture(page);
  await login(page);
  await page.getByRole("button", { name: "切换工作环境" }).click();
  await page.getByRole("menuitem", { name: /单体/ }).click();
  await page.getByRole("button", { name: "切换环境", exact: true }).click();
  await expect(page.getByText(/当前环境离线/)).toBeVisible();
  await page.goto("/ai/config");
  await expect(
    page.getByRole("heading", { name: "无权访问此页面" }),
  ).toBeVisible();
  expect(calls.filter((c) => c.includes("/mono/v1/"))).toHaveLength(0);
  expect(leaks).toEqual([]);
});
test("诊断与告警按环境查询，无模型请求和渠道外发", async ({ page }) => {
  const { calls, leaks } = await fixture(page);
  await login(page);
  await page.goto("/monitor");
  await expect(page.getByText("CPU 使用率")).toBeVisible();
  await page.getByRole("link", { name: "诊断 →", exact: true }).click();
  await page.getByRole("button", { name: "一键检查" }).click();
  await page.getByRole("button", { name: "查询日志" }).click();
  await expect(page.getByText(/已完成本地只读检测/)).toBeVisible();
  await page.goto("/alerts");
  await page.getByRole("button", { name: /语音服务降级/ }).click();
  await page.getByRole("button", { name: "确认告警" }).click();
  await page.getByRole("textbox", { name: "操作原因" }).fill("已知悉");
  await page.getByRole("button", { name: "确认执行" }).click();
  await expect(page.getByText(/确认人 值班人/)).toBeVisible();
  expect(calls.some((c) => c.endsWith("/test") || c.includes("probes"))).toBe(
    false,
  );
  expect(leaks).toEqual([]);
});
test("双标签独立授权，离线支持告警只读与退出同步", async ({
  page,
  context,
}) => {
  await fixture(page);
  await login(page);
  const b = await context.newPage();
  const { calls } = await fixture(b);
  await b.goto("/");
  await b.getByRole("button", { name: /单体.*查看离线状态/ }).click();
  await expect(b.getByText(/当前环境离线/)).toBeVisible();
  await b.goto("/alerts");
  await b.getByRole("button", { name: /语音服务降级/ }).click();
  await expect(b.getByRole("heading", { name: "语音服务降级" })).toBeVisible();
  await expect(b.getByRole("button", { name: "确认告警" })).toHaveCount(0);
  expect(calls.some((c) => c.includes("/mono/alert-events"))).toBe(true);
  expect(
    calls.filter((c) => c.startsWith("POST /control/e/mono")),
  ).toHaveLength(0);
  await page.goto("/ai/config");
  await expect(
    page.getByRole("navigation", { name: "配置模块" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "打开管理员菜单" }).click();
  await page.getByRole("menuitem", { name: "退出登录" }).click();
  await expect(b.getByRole("link", { name: /统一登录/ })).toBeVisible();
});
test("回滚二次核对后生成新版本并核实实例", async ({ page }) => {
  const { calls } = await fixture(page, true);
  await login(page);
  await page.goto("/ai/releases");
  await page.getByRole("button", { name: /初始发布/ }).click();
  await page.getByRole("button", { name: "回滚此版" }).click();
  await page.getByRole("textbox", { name: "操作原因" }).fill("测试回滚");
  await page.getByRole("button", { name: "核对变更" }).click();
  await expect(page.getByText("修改模型开关")).toBeVisible();
  expect(calls.filter((c) => c.endsWith("/rollbacks"))).toHaveLength(0);
  await page.getByRole("button", { name: "确认回滚" }).click();
  await expect(page).toHaveURL(/releases\?id=4$/);
  await expect(page.getByText(/部分生效.*1\/2/)).toBeVisible();
  expect(calls.filter((c) => c.endsWith("/rollbacks"))).toHaveLength(1);
});
test("规则遇到版本冲突刷新后再保存，配置渠道仅显示统计", async ({ page }) => {
  const { calls } = await fixture(page);
  let version = 1;
  const writes: number[] = [];
  await page.route("**/control/e/cloud/rules**", async (route) => {
    const rule = {
      id: "cpu",
      name: "CPU 负载",
      threshold: 80,
      duration: 60,
      enabled: true,
      version,
    };
    const respond = (data: unknown) =>
      route.fulfill({ json: { code: "OK", message: "成功", data } });
    if (route.request().method() === "GET") return respond([rule]);
    writes.push(route.request().postDataJSON().version);
    version++;
    if (version === 2)
      return route.fulfill({
        status: 409,
        json: { code: "CONFLICT", message: "冲突" },
      });
    return respond({ ...rule, version });
  });
  await login(page);
  await page.goto("/alerts");
  await page.getByRole("button", { name: "规则与维护" }).click();
  for (const next of [2, 3]) {
    const threshold = page.getByRole("spinbutton", { name: "CPU 负载阈值" });
    await threshold.fill("90");
    await threshold.blur();
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect(page.getByText(/阈值 90 · 持续/)).toBeVisible();
    await page.getByRole("button", { name: "确认执行" }).click();
    await expect(page.getByText("CPU 负载 · 版本 " + next)).toBeVisible();
  }
  expect(writes).toEqual([1, 2]);
  await page.getByRole("button", { name: "通知渠道" }).click();
  await expect(page.getByText(/待投递 1 · 失败 2 · 已发送 23/)).toBeVisible();
  expect(calls.some((c) => c.endsWith("/test"))).toBe(false);
});
test("统一认证异常明确告知，禁止切换至本地密码", async ({ page }) => {
  await fixture(page);
  let status = 401;
  await page.route("**/control/session", (route) =>
    route.fulfill({ status, json: { code: "AUTH", message: "拒绝访问" } }),
  );
  await page.goto("/");
  await expect(page.getByRole("link", { name: /统一登录/ })).toHaveAttribute(
    "href",
    "/control/login",
  );
  await expect(page.locator("input[type=password]")).toHaveCount(0);
  status = 403;
  await page.reload();
  await expect(page.getByText(/当前身份尚未关联/)).toBeVisible();
  status = 503;
  await page.reload();
  await expect(page.getByText(/统一认证暂不可用/)).toBeVisible();
});
test("缩短读取窗口提示影响，发布超时后只按原编号查询", async ({ page }) => {
  const { calls } = await fixture(page);
  const submitted: string[] = [];
  await page.route("**/v1/admin/ai/releases", (route) => {
    submitted.push(route.request().headers()["idempotency-key"]!);
    return route.fulfill({
      status: 504,
      json: { code: "TIMEOUT", message: "超时" },
    });
  });
  await login(page);
  await page.goto("/ai/config");
  await page
    .getByRole("navigation", { name: "配置模块" })
    .getByRole("button", { name: /记忆/ })
    .click();
  const retention = page.getByRole("spinbutton", { name: "保留天数" });
  await retention.fill("30");
  await retention.blur();
  await page.getByRole("button", { name: "保存草稿" }).click();
  await expect(page.getByText(/涉及 3 位用户、4 条偏好/)).toBeVisible();
  await page.getByRole("button", { name: "发布草稿" }).click();
  await expect(
    page.getByRole("dialog").getByText(/不删除用户设置/),
  ).toBeVisible();
  await page.getByRole("textbox", { name: "操作原因" }).fill("缩短保留期");
  await page.getByRole("button", { name: "核对变更" }).click();
  await page.getByRole("button", { name: "确认发布" }).click();
  await expect(page.getByText(/提交结果尚未确认/)).toBeVisible();
  await page.goto("/ai/releases");
  await expect(page.getByText(/部分生效.*1\/2/)).toBeVisible();
  expect(submitted).toHaveLength(1);
  expect(
    calls.some((c) => c.endsWith("/releases/by-request/" + submitted[0])),
  ).toBe(true);
});
test("核心页面在 1440、1024、768、390 宽度下无横向溢出", async ({
  page,
}, info) => {
  test.skip(info.project.name === "mobile", "已逐个设置验证视口");
  test.setTimeout(90000);
  await fixture(page);
  await login(page);
  for (const path of [
    "/dashboard",
    "/ai/config",
    "/ai/releases",
    "/monitor",
    "/alerts",
    "/diagnostics",
  ]) {
    await page.goto(path);
    await expect(page.locator("h1")).toBeVisible();
    for (const width of [1440, 1024, 768, 390]) {
      await page.setViewportSize({ width, height: 920 });
      await page.waitForTimeout(140);
      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(overflow, path + " " + width).toBeLessThanOrEqual(1);
      if (
        (path === "/dashboard" || path === "/ai/config") &&
        (width === 1440 || width === 390)
      )
        await page.screenshot({
          path: info.outputPath(
            path.slice(1).replace("/", "-") + "-" + width + ".png",
          ),
          fullPage: true,
        });
    }
  }
});
