import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import { ElSwitch } from "element-plus";
import AiQuotaFields from "@/components/admin/AiQuotaFields.vue";
describe("百炼控制免费额度", () => {
  for (const editable of [false, true])
    it("本地仅启停且遵循编辑权限 " + editable, () => {
      const wrapper = mount(AiQuotaFields, {
        props: {
          modelValue: { dailyLimit: 24, reserveTokens: 1000 },
          editable,
          target: 24,
          usage: {
            requests: 1,
            tokens: null,
            source: "LOCAL",
            todayRequests: 1,
            missing: 1,
            quotaVerified: true,
            items: [],
          },
        },
      });
      expect(wrapper.text()).toContain("未知");
      expect(wrapper.text()).toContain("统计不完整");
      expect(wrapper.text()).not.toContain("自定义上限");
      wrapper.getComponent(ElSwitch).vm.$emit("change", false);
      expect(wrapper.emitted("update:modelValue")).toEqual(
        editable ? [[{ dailyLimit: 0, reserveTokens: 0 }]] : undefined,
      );
    });
});
