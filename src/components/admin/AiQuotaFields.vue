<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ElInputNumber } from "element-plus";
import type { AiConfig, Usage } from "@/api/ai";
import { envName } from "@/api/scope";
import { stamp } from "@/utils/operations";
import {
  dailyLimitLabel,
  MAX_DAILY_CALLS,
  remainingCallsLabel,
  remainingTokensLabel,
  UNLIMITED_CALLS,
  validDailyLimit,
} from "@/utils/ai-quota";

const quota = defineModel<AiConfig["quota"]>({ required: true });
const props = defineProps<{
  editable: boolean;
  target: number;
  usage?: Usage;
}>();
const choices = [
  { key: "off", label: "停用" },
  { key: "limited", label: "自定义上限" },
  { key: "unlimited", label: "不限次数" },
] as const;
type Mode = (typeof choices)[number]["key"];
const mode = computed<Mode | undefined>(() => {
  const calls = quota.value.dailyLimit;
  if (!validDailyLimit(calls)) return undefined;
  if (calls === UNLIMITED_CALLS) return "unlimited";
  return calls === 0 ? "off" : "limited";
});
// 在本轮编辑中保留原正数，反复切换不会清空管理员录入的上限。
const previous = ref(
  validDailyLimit(props.target) && props.target > 0 ? props.target : 1,
);
watch(
  () => quota.value.dailyLimit,
  (n) => {
    if (validDailyLimit(n) && n > 0) previous.value = n;
  },
  { immediate: true },
);
function choose(choice: Mode) {
  if (!props.editable || mode.value === choice) return;
  const dailyLimit =
    choice === "off"
      ? 0
      : choice === "unlimited"
        ? UNLIMITED_CALLS
        : previous.value;
  quota.value = { ...quota.value, dailyLimit };
}
function setLimit(value?: number | null) {
  if (
    !props.editable ||
    mode.value !== "limited" ||
    !validDailyLimit(value) ||
    value < 1
  )
    return;
  quota.value = { ...quota.value, dailyLimit: value };
}
function setReserve(value?: number | null) {
  if (
    !props.editable ||
    value == null ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > 10_000_000
  )
    return;
  quota.value = { ...quota.value, reserveTokens: value };
}
</script>
<template>
  <div class="quota-fields">
    <section class="quota-editor">
      <header class="op-row">
        <h3>每日模型请求</h3>
        <small>当前目标 · {{ dailyLimitLabel(target) }}</small>
      </header>
      <div role="radiogroup" aria-label="每日请求策略" class="modes">
        <label v-for="choice in choices" :key="choice.key">
          <input
            type="radio"
            name="ai-daily-request-limit"
            :value="choice.key"
            :checked="mode === choice.key"
            :disabled="!editable"
            @change="choose(choice.key)"
          />
          <span>{{ choice.label }}</span>
        </label>
      </div>
      <label v-if="mode === 'limited'" class="op-row">
        每日请求上限
        <ElInputNumber
          :model-value="quota.dailyLimit"
          :disabled="!editable"
          aria-label="每日请求上限"
          :min="1"
          :max="MAX_DAILY_CALLS"
          :precision="0"
          :value-on-clear="previous"
          @update:model-value="setLimit"
        />
      </label>
      <p v-if="!mode" class="op-error" role="alert">
        上限无效，请重新选择每日请求策略。
      </p>
      <p v-else class="explanation" aria-live="polite">
        <template v-if="mode === 'off'"
          >发布后停止调用文本模型，保留可用的基础查询。</template
        >
        <template v-else-if="mode === 'unlimited'"
          >当前环境不限制每日请求次数。共享池限额、免费 Token
          余额、预留量和核验有效期仍然生效。</template
        >
        <template v-else
          >当前环境每天最多发起
          {{ quota.dailyLimit.toLocaleString("zh-CN") }}
          次模型请求。一次提问可能发起多次请求。</template
        >
      </p>
      <label class="op-row">
        预留 Token
        <ElInputNumber
          :model-value="quota.reserveTokens"
          :disabled="!editable"
          aria-label="预留 Token"
          :min="0"
          :max="10000000"
          :precision="0"
          :value-on-clear="quota.reserveTokens"
          @update:model-value="setReserve"
        />
      </label>
    </section>
    <section class="quota-summary">
      <header class="op-row">
        <h3>共享免费预算</h3>
        <small :class="{ warn: usage && !usage.quotaVerified }">{{
          usage ? (usage.quotaVerified ? "已核验" : "尚未核验") : "暂未读取"
        }}</small>
      </header>
      <div class="balances">
        <div>
          <span>免费 Token 余额</span>
          <strong :class="{ warn: usage?.remainingTokens === 0 }">{{
            remainingTokensLabel(usage?.remainingTokens)
          }}</strong>
        </div>
        <div>
          <span>共享池今日剩余请求</span>
          <strong :class="{ warn: usage?.remainingCalls === 0 }">{{
            remainingCallsLabel(usage?.remainingCalls)
          }}</strong>
        </div>
      </div>
      <p class="op-muted">
        仅使用已核验的免费额度。余额按服务端预算计算，可能与供应商显示不同。
      </p>
      <div v-if="usage" class="op-diff">
        <p>核验截止 {{ stamp(usage.validUntil || undefined) }}（北京时间）</p>
        <p>
          累计调用 {{ usage.requests ?? "—" }} 次 · 消耗
          {{ usage.tokens ?? "—" }} Token
        </p>
        <p v-for="(item, i) in usage.items" :key="i">
          {{
            item.envCode ? envName(item.envCode) : item.instanceId || "本地统计"
          }}
          {{
            item.role === "PLUS"
              ? "主角色"
              : item.role === "FLASH"
                ? "轻量角色"
                : ""
          }}
          · {{ item.requests ?? "—" }} 次 · {{ item.tokens ?? "—" }} Token
          {{ item.reason || "" }}
        </p>
      </div>
      <p v-else class="op-note">暂无额度统计，请重新读取。</p>
    </section>
  </div>
</template>
<style scoped>
.quota-fields,
.quota-editor,
.quota-summary {
  display: grid;
  min-width: 0;
  gap: 14px;
}
.quota-fields {
  gap: 22px;
}
.quota-editor {
  padding-bottom: 20px;
  border-bottom: 1px solid var(--roamly-border);
}
.quota-fields p {
  margin: 0;
}
.modes {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 3px;
  padding: 4px;
  background: var(--roamly-bg);
  border-radius: 9px;
}
.modes label {
  position: relative;
  display: flex;
}
.modes input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
.modes input:disabled {
  cursor: default;
}
.modes span {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  padding: 9px 3px;
  text-align: center;
  color: #5b576b;
  border-radius: 6px;
  line-height: 1.45;
}
.modes input:checked + span {
  color: #5542bb;
  background: white;
  font-weight: 650;
  box-shadow: 0 1px 4px #30205720;
}
.modes input:focus-visible + span {
  outline: 2px solid var(--roamly-accent);
  outline-offset: 1px;
}
.explanation {
  font-size: 13px;
  color: #585264;
}
.balances {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(158px, 100%), 1fr));
  gap: 10px;
}
.balances div {
  display: grid;
  gap: 6px;
  padding: 14px;
  background: #f7f6fc;
  border-radius: 8px;
}
.balances span {
  font-size: 13px;
  color: #625e75;
}
.balances strong {
  font-size: 18px;
  font-variant-numeric: tabular-nums;
}
.warn {
  color: var(--roamly-warning);
}
</style>
