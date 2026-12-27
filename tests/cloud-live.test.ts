// @vitest-environment jsdom
// @vitest-environment-options {"url":"http://127.0.0.1:5174/"}
import { mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import { describe, expect, it, vi } from "vitest";
import { createAppRouter } from "@/router";
import { useAuthStore } from "@/stores/auth";
import { cloudDirect } from "@/api/scope";
import { getAlerts, getHealth, getLogs, metricDisplay } from "@/api/monitor";
import { listAdminOrders } from "@/api/operations";
import DashboardView from "@/views/DashboardView.vue";
import MonitorView from "@/views/MonitorView.vue";

it("监控界面保留真实读数的量纲和缺失状态", () => {
  expect(metricDisplay({ name: "memory", value: 59.2356, unit: "%" })).toEqual({
    text: "59.24",
    unit: "%",
  });
  expect(
    metricDisplay({ name: "heap", value: 3 * 1024 * 1024, unit: "B" }),
  ).toEqual({ text: "3", unit: "MiB" });
  expect(
    metricDisplay({ name: "networkRx", value: 1024, unit: "B/s" }),
  ).toEqual({ text: "1", unit: "KiB/s" });
  expect(metricDisplay({ name: "model", value: null, unit: "" }).text).toBe(
    "暂无数据",
  );
});

// 只有显式选择联调时才连接 5174。测试账号从进程注入，不进入 VITE_* 或静态产物。
describe.runIf(process.env.ROAMLY_CLOUD_LIVE === "1")("微服务真实联调", () => {
  it("通过实际管理员会话渲染运营摘要与监控并读取告警、日志", async () => {
    const username = process.env.ROAMLY_TEST_ADMIN;
    const password = process.env.ROAMLY_TEST_PASSWORD;
    if (!cloudDirect || !username || !password)
      throw new Error("请使用直连模式并提供开发测试账号");
    const pinia = createPinia();
    const router = createAppRouter(pinia);
    const auth = useAuthStore(pinia);
    const profile = await auth.login(username, password);
    try {
      expect(profile.role).toBe("PLATFORM_ADMIN");
      expect(auth.hasPermission("admin:monitor:read")).toBe(true);
      await router.push("/dashboard");
      await router.isReady();
      const global = { plugins: [pinia, router] };
      const orders = await listAdminOrders(undefined, 1, 1);
      const dashboard = mount(DashboardView, { global });
      try {
        await vi.waitFor(
          () =>
            expect(dashboard.find(".metric b").text()).toBe(
              String(orders.total),
            ),
          { timeout: 14000, interval: 250 },
        );
      } finally {
        dashboard.unmount();
      }
      const health = await getHealth();
      expect(
        health.services.some(
          (s) => s.name === "roamly-voice" && s.status === "UP",
        ),
      ).toBe(true);
      const monitor = mount(MonitorView, { global });
      try {
        await vi.waitFor(() => expect(monitor.text()).toContain("CPU 使用率"), {
          timeout: 14000,
          interval: 250,
        });
        expect(monitor.text()).toContain("roamly-gateway");
        expect(monitor.text()).toContain("运行容器数");
        expect(monitor.findAll(".service-row").length).toBe(
          health.services.length,
        );
      } finally {
        monitor.unmount();
      }
      const alerts = await getAlerts();
      const logs = await getLogs({
        service: "roamly-voice",
        minutes: 60,
        limit: 10,
      });
      expect(Array.isArray(alerts)).toBe(true);
      expect(logs.length).toBeLessThanOrEqual(10);
      expect(logs.every((line) => line.service === "voice")).toBe(true);
    } finally {
      await auth.logout();
    }
  }, 45000);
});
