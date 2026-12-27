import { mount } from "@vue/test-utils";
import { defineComponent, ref } from "vue";
import { ElInputNumber } from "element-plus";
import { describe, it, expect } from "vitest";
import { differences, type AiConfig, type Usage } from "@/api/ai";
import AiQuotaFields from "@/components/admin/AiQuotaFields.vue";
import {
  dailyLimitLabel,
  remainingCallsLabel,
  remainingTokensLabel,
  validDailyLimit,
} from "@/utils/ai-quota";

function editor(
  dailyLimit: number,
  editable = true,
  remainingCalls: number | null = -1,
) {
  const quota = ref({ dailyLimit, reserveTokens: 500 });
  const usage: Usage = {
    requests: 8,
    tokens: 160,
    remainingTokens: 12000,
    quotaVerified: true,
    items: [],
    remainingCalls,
  };
  const root = defineComponent({
    components: { AiQuotaFields },
    setup: () => ({ quota, usage, editable }),
    template:
      '<AiQuotaFields v-model="quota" :target="24" :editable="editable" :usage="usage" />',
  });
  return { wrapper: mount(root), quota };
}

describe("每日模型请求策略", () => {
  it.each([
    [0, "off"],
    [24, "limited"],
    [-1, "unlimited"],
  ] as const)("回显已保存的 %s，打开页面不写回配置", (value, mode) => {
    const { wrapper, quota } = editor(value);
    expect(
      wrapper.get<HTMLInputElement>('input[type="radio"]:checked').element
        .value,
    ).toBe(mode);
    expect(wrapper.findAllComponents(ElInputNumber)).toHaveLength(
      value > 0 ? 2 : 1,
    );
    expect(
      wrapper.getComponent(AiQuotaFields).emitted("update:modelValue"),
    ).toBeUndefined();
    expect(quota.value).toEqual({ dailyLimit: value, reserveTokens: 500 });
    expect(wrapper.text()).toContain("当前目标 · 24 次/日");
    wrapper.unmount();
  });
  it("不限次数和停用分别提交 -1 和 0，恢复自定义时沿用最近的正数", async () => {
    const { wrapper, quota } = editor(24);
    const input = wrapper.getComponent(ElInputNumber);
    input.vm.$emit("update:modelValue", 36);
    await wrapper.vm.$nextTick();
    expect(quota.value.dailyLimit).toBe(36);
    await wrapper.get('input[value="unlimited"]').setValue();
    expect(quota.value).toEqual({ dailyLimit: -1, reserveTokens: 500 });
    expect(wrapper.text()).toContain("预留量和核验有效期仍然生效");
    await wrapper.get('input[value="off"]').setValue();
    expect(quota.value.dailyLimit).toBe(0);
    await wrapper.get('input[value="limited"]').setValue();
    expect(quota.value).toEqual({ dailyLimit: 36, reserveTokens: 500 });
    wrapper.unmount();
  });
  it("只读状态禁止手工切换与直接发出组件修改事件", async () => {
    const { wrapper, quota } = editor(24, false);
    expect(
      wrapper
        .findAll('input[type="radio"]')
        .every((el) => el.attributes("disabled") !== undefined),
    ).toBe(true);
    wrapper.getComponent(ElInputNumber).vm.$emit("update:modelValue", 12);
    await wrapper.vm.$nextTick();
    expect(quota.value.dailyLimit).toBe(24);
    wrapper.unmount();
  });
  it("共享池不限、余额未知及耗尽分别显示，免费 Token 仍单列", () => {
    for (const [remaining, label] of [
      [null, "未知"],
      [-1, "不设日上限"],
      [0, "0 次"],
      [8, "8 次"],
    ] as const) {
      const { wrapper } = editor(-1, true, remaining);
      const balances = wrapper
        .findAll(".balances strong")
        .map((el) => el.text());
      expect(balances).toEqual(["12,000 Token", label]);
      expect(wrapper.text()).not.toContain("-1 次");
      wrapper.unmount();
    }
    expect(remainingTokensLabel(-1)).toBe("未知");
    expect(remainingCallsLabel(undefined)).toBe("未知");
    expect(remainingTokensLabel(0)).toBe("0 Token");
  });
  it("只接受 -1、0 和上限范围内正整数，差异显示策略含义", () => {
    expect([-1, 0, 1, 24, 100000].every(validDailyLimit)).toBe(true);
    expect([undefined, null, -2, 1.1, 100001, "24"].some(validDailyLimit)).toBe(
      false,
    );
    const config = (dailyLimit: number) =>
      ({ quota: { dailyLimit, reserveTokens: 0 } }) as AiConfig;
    expect(differences(config(24), config(-1))).toEqual([
      {
        key: "quota.dailyLimit",
        title: "每日请求上限",
        before: "24 次/日",
        after: "不限每日次数",
      },
    ]);
    expect(differences(config(-1), config(0))[0]?.after).toBe("停用模型请求");
    expect(dailyLimitLabel(undefined)).toBe("未知");
  });
});
