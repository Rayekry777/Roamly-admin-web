import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentAdmin } from "@/types/admin";
import type { AiConfig, Release } from "@/api/ai";
import { createPinia, setActivePinia } from "pinia";
import { AxiosError, type InternalAxiosRequestConfig } from "axios";
const admin: CurrentAdmin = {
  id: "9007199254740993",
  username: "demo",
  displayName: "管理员",
  role: "PLATFORM_ADMIN",
  roleLabel: "管理员",
  status: "ACTIVE",
  statusLabel: "可用",
  forcePasswordChange: false,
  permissions: [
    "DASHBOARD_READ",
    "AI_READ",
    "ALERT_MANAGE",
    "UNKNOWN",
    "admin:monitor:read",
  ],
};
function answer<T>(config: InternalAxiosRequestConfig, data: T) {
  return {
    data: { code: "OK", message: "成功", data },
    status: 200,
    statusText: "OK",
    headers: {},
    config,
  };
}
beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  sessionStorage.clear();
  setActivePinia(createPinia());
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.doUnmock("@/api/identity");
});
describe("独立登录和环境隔离", () => {
  it("微服务直连只按已启用超级管理员身份开放只读监控，AI 依赖实际权限", async () => {
    vi.stubEnv("VITE_CLOUD_DIRECT", "true");
    const { normalizeAdmin, envName } = await import("@/api/scope");
    const { visibleMenu } = await import("@/navigation/menu");
    const selected = normalizeAdmin({
      ...admin,
      permissions: ["DASHBOARD_READ", "ALERT_ACK", "ALERT_MANAGE"],
    });
    expect(envName()).toBe("微服务 · 192.168.126.129");
    expect(visibleMenu(selected.permissions).map((m) => m.path)).toEqual([
      "/dashboard",
      "/monitor",
      "/containers",
      "/nacos",
      "/alerts",
      "/diagnostics",
    ]);
    expect(selected.permissions).not.toContain("admin:alert:manage");
    expect(selected.permissions).not.toContain("admin:alert:ack");
    expect(normalizeAdmin(admin).permissions).toContain("admin:ai:read");
    for (const profile of [
      { ...admin, role: "FINANCE" as const },
      { ...admin, status: "DISABLED" as const },
      { ...admin, forcePasswordChange: true },
    ]) {
      expect(normalizeAdmin(profile).permissions).not.toContain(
        "admin:monitor:read",
      );
    }
  });
  it("直连登录与诊断走同源 /api 和 Bearer，不换票、不确认或更新告警", async () => {
    vi.stubEnv("VITE_CLOUD_DIRECT", "true");
    vi.stubEnv("VITE_API_BASE_URL", "/other");
    const { http } = await import("@/api/client");
    const { getHealth, getMetrics, getLogs, getAlerts, diagnose, updateAlert } =
      await import("@/api/monitor");
    const calls: string[] = [];
    http.defaults.adapter = async (config) => {
      expect(config.baseURL).toBe("/api");
      expect(config.headers.get("X-Control-Context")).toBeUndefined();
      calls.push(config.url || "");
      if (config.url === "/v1/admin/auth/login")
        return answer(config, { token: "fixture" });
      expect(config.headers.get("Authorization")).toBe("Bearer fixture");
      if (config.url === "/v1/admin/auth/me") return answer(config, admin);
      if (config.url === "/alerts")
        return answer(config, [
          { id: "a", read: true, status: "FIRING" },
          { id: "b", status: "RESOLVED" },
        ]);
      return answer(config, []);
    };
    const auth = (await import("@/stores/auth")).useAuthStore(createPinia());
    await auth.initialize();
    await auth.login("demo", "fixture");
    expect(auth.hasPermission("admin:diagnostic:read")).toBe(true);
    await getHealth();
    await getMetrics();
    await getLogs({ minutes: 10, limit: 100 });
    expect((await getAlerts()).map((a) => a.id)).toEqual(["a"]);
    await diagnose();
    await expect(updateAlert("1", "read", "")).rejects.toMatchObject({
      status: 403,
    });
    await expect(updateAlert("1", "ack", "")).rejects.toMatchObject({
      status: 403,
    });
    expect(calls).toEqual([
      "/v1/admin/auth/login",
      "/v1/admin/auth/me",
      "/health/summary",
      "/metrics",
      "/logs",
      "/alerts",
      "/diagnostics",
    ]);
  });
  it("单体与云端隔离会话，在线检测不携带令牌", async () => {
    vi.stubEnv("VITE_LOCAL_ENVIRONMENTS", "true");
    sessionStorage.setItem("roamly.env", "mono");
    const { apiBase, detectEnvironments } = await import("@/api/scope");
    expect(apiBase).toBe("/mono");
    const session = await import("@/utils/session");
    session.writeAdminToken("test");
    expect(sessionStorage.getItem("roamly.admin.token.cloud")).toBeNull();
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      expect(init.credentials).toBe("omit");
      return {
        ok: url.startsWith("/mono/"),
        json: async () => ({ code: "OK" }),
      };
    });
    expect(
      (await detectEnvironments()).filter((e) => e.online).map((e) => e.code),
    ).toEqual(["mono"]);
    vi.unstubAllGlobals();
  });
  it("把受支持的枚举转换为前端权限，拒绝未登记权限", async () => {
    const { normalizeAdmin } = await import("@/api/scope");
    expect(normalizeAdmin(admin).permissions).toEqual([
      "admin:dashboard:read",
      "admin:ai:read",
      "admin:monitor:read",
    ]);
  });
  it("切换后取消前一环境读请求，迟到结果不能覆盖新环境", async () => {
    const scope = await import("@/api/scope");
    const { createHttpClient } = await import("@/api/client");
    scope.changeContext();
    const client = createHttpClient();
    client.defaults.adapter = async (config) => {
      scope.changeContext();
      return answer(config, "old-response");
    };
    await expect(client.get("/v1/admin/users")).rejects.toMatchObject({
      code: "SCOPE_CHANGED",
    });
  });
  it("超时发布只调用一次并按请求编号查询", async () => {
    const scope = await import("@/api/scope");
    const { http } = await import("@/api/client");
    const { publish, lookupSubmission } = await import("@/api/ai");
    scope.changeContext();
    const calls: string[] = [];
    http.defaults.adapter = async (config) => {
      calls.push(config.method + " " + config.url);
      if (config.method === "post") {
        expect(config.headers.get("Idempotency-Key")).toBe("request-id");
        throw new AxiosError("timeout", "ECONNABORTED", config);
      }
      return answer(config, { id: "42" });
    };
    await expect(
      publish(
        {
          action: "PUBLISH",
          draftId: "1",
          expectedActive: "0",
          lockVersion: 2,
          reason: "原因",
        },
        "confirm-id",
        "request-id",
      ),
    ).rejects.toMatchObject({ status: 0 });
    expect(await lookupSubmission("request-id")).toMatchObject({ id: "42" });
    expect(calls).toEqual([
      "post /v1/admin/ai/releases",
      "get /v1/admin/ai/releases/by-request/request-id",
    ]);
  });
});
describe("变更校验", () => {
  it("只显示明确编辑字段，凭据引用不会进入差异列表", async () => {
    const { differences } = await import("@/api/ai");
    const active = { credentialRef: "a", enabled: false } as AiConfig;
    expect(
      differences(active, { ...active, credentialRef: "b", enabled: true }),
    ).toEqual([
      { key: "enabled", title: "助手开关", before: "关闭", after: "开启" },
    ]);
  });
  it("无回执或仅一部分实例响应时不能报全部已生效", async () => {
    const { releaseStatus } = await import("@/api/ai");
    const s = { status: "ACTIVE", expected: 2, applied: 1 } as Release;
    expect(releaseStatus(s)).toBe("部分生效");
    expect(releaseStatus({ ...s, applied: 0, expected: 0 })).toBe("等待回执");
    expect(releaseStatus({ ...s, applied: 2 })).toBe("已生效");
  });
  it("本地检查不发起 LIVE，告警确认使用当前环境业务接口", async () => {
    vi.stubEnv("VITE_LOCAL_ENVIRONMENTS", "true");
    const { http } = await import("@/api/client");
    const { updateAlert } = await import("@/api/monitor");
    const { probe } = await import("@/api/ai");
    const requests: unknown[] = [];
    http.defaults.adapter = async (config) => {
      requests.push([config.url, JSON.parse(config.data)]);
      return answer(config, {});
    };
    await probe();
    await updateAlert("42", "ack", "已排查");
    expect(requests).toEqual([
      [expect.stringContaining("/v1/admin/ai/"), { mode: "LOCAL" }],
      ["/v1/admin/ai/ops/alerts/42/ack", { reason: "已排查" }],
    ]);
  });
});
it("一小时采样按名称合并并按时间排序，最后一项缺失不能显示过去的正常值", async () => {
  const { groupMetrics, metricName } = await import("@/api/monitor");
  expect(metricName("networkRx")).toBe("网络接收速率");
  expect(metricName("unknownKey")).toBe("unknownKey");
  const { latest, history } = groupMetrics([
    { name: "CPU", checkedAt: "2026-01-01T02:00:00Z", value: 20, unit: "%" },
    { name: "CPU", checkedAt: "2026-01-01T01:00:00Z", value: 10, unit: "%" },
    { name: "disk", checkedAt: "2026-01-01T03:00:00Z", value: null, unit: "%" },
    { name: "disk", checkedAt: "2026-01-01T02:00:00Z", value: 50, unit: "%" },
  ]);
  expect(latest).toHaveLength(2);
  expect(latest[0]?.value).toBe(20);
  expect(latest[1]?.value).toBeNull();
  expect(history.get("CPU")).toEqual([10, 20]);
});
