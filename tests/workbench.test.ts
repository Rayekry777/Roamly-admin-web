import { describe, expect, it, vi, afterEach } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { mount, flushPromises } from "@vue/test-utils";
import { ElSwitch, ElMessageBox } from "element-plus";
import { useAuthStore } from "@/stores/auth";
import * as ai from "@/api/ai";
import AiWorkbench from "@/views/AiWorkbenchView.vue";

afterEach(() => vi.restoreAllMocks());
function show(publish: boolean, first = false) {
  setActivePinia(createPinia());
  const store = useAuthStore();
  store.current = {
    id: "1",
    username: "admin",
    displayName: "管理员",
    role: "PLATFORM_ADMIN",
    roleLabel: "管理员",
    status: "ACTIVE",
    statusLabel: "正常",
    forcePasswordChange: false,
    permissions: [
      "admin:ai:read",
      "admin:ai:edit",
      ...(publish ? ["admin:ai:publish"] : []),
    ],
  };
  vi.spyOn(ai, "readConfig").mockResolvedValue({
    envCode: "cloud",
    activeRevision: first ? "0" : "1",
    draftId: first ? "1" : undefined,
    lockVersion: 2,
  } as ai.AiState);
  vi.spyOn(ai, "evaluationHistory").mockResolvedValue([]);
  vi.spyOn(ai, "readEvaluation").mockResolvedValue({ status: "EMPTY" });
  return mount(AiWorkbench, { global: { stubs: { RouterLink: true } } });
}

describe("评测工作台", () => {
  it("诊断按权限主动加载，回放与载入案例均不运行真实推理", async () => {
    const read = vi.spyOn(ai, "readDiagnostics").mockResolvedValue({
      environment: "cloud",
      suite: "roamly-120-v2",
      smoke: true,
      quality: { passed: false, reasons: ["缺少验收记录"] },
      traces: [
        {
          traceId: "bbd04f36-a52c",
          at: 100,
          goal: "BUY",
          outcome: "OBJECT",
          elapsed: 211,
          revision: "5",
          steps: [{ name: "previewPurchase", ok: true, ms: 205 }],
        },
      ],
    });
    const start = vi.spyOn(ai, "startEvaluation");
    const limited = show(false);
    await flushPromises();
    expect(limited.text()).not.toContain("读取诊断");
    limited.unmount();
    const full = show(true);
    try {
      await flushPromises();
      expect(read).not.toHaveBeenCalled();
      await full
        .findAll("button")
        .find((b) => b.text() === "读取诊断")!
        .trigger("click");
      await flushPromises();
      expect(full.text()).toContain("缺少验收记录");
      expect(full.text()).toContain("previewPurchase");
      await full
        .findAll("button")
        .find((b) => b.text() === "载入同类匿名案例")!
        .trigger("click");
      await flushPromises();
      expect(full.text()).toContain("未选");
      expect(start).not.toHaveBeenCalled();
    } finally {
      full.unmount();
    }
  });
  it("默认零外呼，三题回归集经过预览后只提交一次", async () => {
    const wrapper = show(false);
    try {
      await flushPromises();
      const budget = {
        live: false,
        previewId: "x",
        digest: "y",
        maxCalls: 0,
        count: 3,
        environment: "cloud" as const,
      };
      const preview = vi
        .spyOn(ai, "previewEvaluation")
        .mockResolvedValue(budget);
      const start = vi.spyOn(ai, "startEvaluation").mockResolvedValue({
        evaluationId: "job",
        startedAt: 1,
        target: "ACTIVE",
        count: 3,
        status: "COMPLETED",
        city: "610100",
        items: [],
      } as unknown as ai.Evaluation);
      expect(wrapper.getComponent(ElSwitch).props("disabled")).toBe(true);
      expect(wrapper.getComponent(ElSwitch).props("modelValue")).toBe(false);
      const button = (name: string) =>
        wrapper.findAll("button").find((b) => b.text() === name)!;
      await button("载入回归集").trigger("click");
      await button("运行离线检查").trigger("click");
      await flushPromises();
      expect(preview).toHaveBeenCalledWith(
        expect.objectContaining({ lockVersion: 2 }),
        "ACTIVE",
        "610100",
        expect.arrayContaining(["帮我取消第一笔订单"]),
        false,
        false,
      );
      expect(start).toHaveBeenCalledExactlyOnceWith(budget, expect.any(String));
      expect(wrapper.text()).toContain("执行结束");
      expect(wrapper.text()).toContain("我的历史报告");
    } finally {
      wrapper.unmount();
    }
  });
  it("首次发布默认离线检查已保存的草稿", async () => {
    const wrapper = show(true, true);
    try {
      await flushPromises();
      expect(wrapper.getComponent(ElSwitch).props("disabled")).toBe(false);
      expect(wrapper.getComponent(ElSwitch).props("modelValue")).toBe(false);
      const preview = vi
        .spyOn(ai, "previewEvaluation")
        .mockRejectedValue(new Error("停止预览"));
      const click = (name: string) =>
        wrapper
          .findAll("button")
          .find((b) => b.text() === name)!
          .trigger("click");
      await click("载入回归集");
      await click("运行离线检查");
      await flushPromises();
      expect(preview.mock.calls[0]?.[1]).toBe("DRAFT");
    } finally {
      wrapper.unmount();
    }
  });
  it("拒绝真实推理的预算确认后不得启动", async () => {
    const wrapper = show(true);
    try {
      await flushPromises();
      vi.spyOn(ai, "previewEvaluation").mockResolvedValue({
        live: true,
        previewId: "x",
        digest: "y",
        maxCalls: 4,
        count: 1,
        environment: "cloud",
      });
      const confirm = vi
        .spyOn(ElMessageBox, "confirm")
        .mockRejectedValue("cancel");
      const start = vi.spyOn(ai, "startEvaluation");
      await wrapper.get("textarea").setValue("西安吃什么");
      await wrapper.getComponent(ElSwitch).get("input").setValue(true);
      await wrapper
        .findAll("button")
        .find((b) => b.text() === "预览调用预算")!
        .trigger("click");
      await flushPromises();
      expect(confirm).toHaveBeenCalledOnce();
      expect(start).not.toHaveBeenCalled();
    } finally {
      wrapper.unmount();
    }
  });
});
