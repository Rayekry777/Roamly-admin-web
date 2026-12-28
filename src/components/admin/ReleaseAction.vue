<script setup lang="ts">
import { computed, ref } from "vue";
import { ElButton, ElInput } from "element-plus";
import { useRouter } from "vue-router";
import { useAuthStore } from "@/stores/auth";
import { currentScope, envName } from "@/api/scope";
import {
  prepare,
  aiRequestId,
  publish,
  releaseKey,
  type AiState,
  type PublishInput,
  type Confirmation,
} from "@/api/ai";
import { mapHttpError } from "@/api/client";
import { dailyLimitLabel, UNLIMITED_CALLS } from "@/utils/ai-quota";
import { stamp } from "@/utils/operations";
import CommandDialog from "./CommandDialog.vue";
const props = defineProps<{
  state: AiState;
  source?: string;
  disabled?: boolean;
  impact?: string;
  targetDailyLimit?: number;
}>();
const auth = useAuthStore(),
  router = useRouter();
const rollback = computed(() => !!props.source);
const verb = computed(() => (rollback.value ? "回滚" : "发布"));
const allowed = computed(
  () =>
    auth.current?.role === "PLATFORM_ADMIN" &&
    auth.hasPermission(
      rollback.value ? "admin:ai:rollback" : "admin:ai:publish",
    ) &&
    (!auth.environment || auth.environment === props.state.envCode),
);
const open = ref(false),
  reason = ref(""),
  busy = ref(false),
  issue = ref("");
const pending = ref<{
  request: PublishInput;
  confirmation: Confirmation;
  key: string;
}>();
const uncertain = ref(false);
const awaitingResult = computed(() => {
  if (!auth.current) return false;
  const key = releaseKey(props.state.envCode, auth.current.id);
  const marker = sessionStorage.getItem(key);
  return !!marker && !/^\d+$/.test(marker);
});
const scope = currentScope();
function start() {
  if (
    !allowed.value ||
    props.disabled ||
    busy.value ||
    awaitingResult.value ||
    scope.signal.aborted
  )
    return;
  reason.value = "";
  issue.value = "";
  pending.value = undefined;
  open.value = true;
}
async function submit() {
  if (
    busy.value ||
    !allowed.value ||
    scope.signal.aborted ||
    props.disabled ||
    uncertain.value
  )
    return;
  if (!reason.value.trim()) {
    issue.value = "请填写操作原因";
    return;
  }
  const state = props.state;
  const storageKey = releaseKey(state.envCode, auth.current!.id);
  issue.value = "";
  busy.value = true;
  try {
    if (!pending.value) {
      const request: PublishInput = {
        action: rollback.value ? "ROLLBACK" : "PUBLISH",
        ...(rollback.value
          ? { sourceRevision: props.source }
          : { draftId: state.draftId }),
        expectedActive: state.activeRevision,
        lockVersion: state.lockVersion,
        reason: reason.value.trim(),
      };
      const confirmation = await prepare(request);
      if (!scope.signal.aborted)
        pending.value = { request, confirmation, key: aiRequestId() };
      return;
    }
    const { request, confirmation, key } = pending.value;
    if (
      !(Date.parse(confirmation.expiresAt) > Date.now()) ||
      request.expectedActive !== props.state.activeRevision ||
      request.lockVersion !== props.state.lockVersion
    ) {
      issue.value = "确认已过期或目标版本已改变，请重新核对。";
      pending.value = undefined;
      return;
    }
    sessionStorage.setItem(storageKey, key);
    uncertain.value = true;
    const release = await publish(request, confirmation.confirmationId, key);
    if (scope.signal.aborted) return;
    sessionStorage.setItem(storageKey, release.id);
    open.value = false;
    await router.push({ path: "/ai/releases", query: { id: release.id } });
  } catch (e) {
    if (scope.signal.aborted) return;
    const error = mapHttpError(e);
    if (
      uncertain.value &&
      (error.status === 0 || error.status >= 500 || error.status === 408)
    ) {
      issue.value =
        "提交结果尚未确认，请到版本与回滚核对原请求。不会自动重发。";
      return;
    }
    if (uncertain.value) sessionStorage.removeItem(storageKey);
    uncertain.value = false;
    pending.value = undefined;
    issue.value =
      error.code === "AI_CONFIG_STALE"
        ? "配置已变化，请刷新后重新核对。"
        : error.message;
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <ElButton
    v-if="allowed"
    :disabled="disabled || busy || uncertain || awaitingResult"
    :type="rollback ? 'danger' : 'primary'"
    :plain="rollback"
    @click="start"
    >{{ rollback ? "回滚此版" : "发布草稿" }}</ElButton
  >
  <p
    v-if="allowed && (awaitingResult || uncertain) && !open"
    role="alert"
    class="op-note"
  >
    上次提交结果待核实，请先到版本与回滚查询。
  </p>
  <CommandDialog
    v-model="open"
    :title="
      pending ? '确认' + verb + '到' + envName(state.envCode) : verb + '检查'
    "
    :confirm-text="uncertain ? '关闭' : pending ? '确认' + verb : '核对变更'"
    :danger="!!pending"
    :loading="busy"
    width="520px"
    @confirm="uncertain ? (open = false) : submit()"
  >
    <p class="op-emphasis">
      {{ envName(state.envCode) }} · {{ auth.current?.displayName }}
    </p>
    <p>
      当前版本 {{ state.activeRevision || "初始" }} →
      {{
        rollback ? "历史版本 " + source + " 的新副本" : "草稿 " + state.draftId
      }}
    </p>
    <p
      v-if="
        targetDailyLimit !== undefined &&
        state.config.quota.dailyLimit !== targetDailyLimit
      "
      class="op-note"
    >
      文本调用 · {{ dailyLimitLabel(state.config.quota.dailyLimit) }} →
      {{ dailyLimitLabel(targetDailyLimit)
      }}<span v-if="targetDailyLimit === UNLIMITED_CALLS"
        >。请核对百炼免费用完即停开关。</span
      >
    </p>
    <p v-if="impact" class="op-note">{{ impact }}</p>
    <p v-if="rollback" class="op-note">
      回滚将创建新版本，已用额度、已撤销凭据和用户删除的数据不会恢复。
    </p>
    <ElInput
      v-if="!pending"
      v-model="reason"
      aria-label="操作原因"
      type="textarea"
      :rows="3"
      maxlength="200"
      show-word-limit
      placeholder="填写操作原因，记录到审计日志"
    />
    <template v-else>
      <p>操作原因 · {{ pending.request.reason }}</p>
      <div class="op-diff">
        <p v-for="(entry, i) in pending.confirmation.diff" :key="i">
          {{ entry }}
        </p>
      </div>
      <small
        >确认有效至
        {{ stamp(pending.confirmation.expiresAt) }}（北京时间）</small
      >
      <p class="op-note">提交后请核对实例回执。只影响所选环境的新请求。</p>
    </template>
    <p v-if="issue" role="alert" class="op-error">{{ issue }}</p>
  </CommandDialog>
</template>
