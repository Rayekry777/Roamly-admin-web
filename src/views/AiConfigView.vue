<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { onBeforeRouteLeave } from "vue-router";
import {
  ElButton,
  ElCheckbox,
  ElCheckboxGroup,
  ElInput,
  ElInputNumber,
  ElSwitch,
  ElMessage,
  ElMessageBox,
  ElDrawer,
} from "element-plus";
import AiQuotaFields from "@/components/admin/AiQuotaFields.vue";
import { validDailyLimit } from "@/utils/ai-quota";
import PageHeader from "@/components/admin/PageHeader.vue";
import ReleaseAction from "@/components/admin/ReleaseAction.vue";
import { useAuthStore } from "@/stores/auth";
import {
  monitoringEnabled,
  selected,
  envName,
  currentScope,
} from "@/api/scope";
import {
  draft,
  fields,
  probe,
  readConfig,
  readUsage,
  readCapabilities,
  differences,
  tools,
  snapshotModel,
  type AiState,
  type AiConfig,
  type Capabilities,
  type Validation,
  type Usage,
  type Probe,
} from "@/api/ai";
import { errorMessage } from "@/api/client";
const modules = [
  "模型",
  "推理",
  "提示词",
  "工具",
  "记忆",
  "语音",
  "用量",
  "版本",
];
const prompts = ["persona", "recommendation", "followUp"] as const;
const roles = ["main", "light"] as const;
const examples: Record<string, string> = {
  city: "西安",
  people: "2",
  budget: "100",
  taste: "不吃辣",
};
function render(prompt: string) {
  return prompt.replace(
    /\{\{(city|people|budget|taste)\}\}/g,
    (_, key) => examples[key] || "",
  );
}
const auth = useAuthStore(),
  scope = currentScope();
const active = ref(0),
  state = ref<AiState>(),
  form = ref<AiConfig>(),
  usage = ref<Usage>(),
  cap = ref<Capabilities>();
const result = ref<Validation>(),
  probeResult = ref<Probe>(),
  issue = ref(""),
  busy = ref(""),
  drawer = ref(false),
  reason = ref(""),
  showPreview = ref(false);
const baseline = ref(""),
  validated = ref(""),
  conflict = ref(false);
const formText = computed(() => JSON.stringify(form.value));
const dirty = computed(() => !!form.value && formText.value !== baseline.value);
const editable = computed(
  () => auth.hasPermission("admin:ai:edit") && !conflict.value && !busy.value,
);
const verified = computed(
  () => !!result.value?.valid && validated.value === formText.value,
);
const impactNote = computed(() => {
  const impact = result.value?.retentionImpact;
  if (!impact || validated.value !== formText.value) return "";
  const days =
    impact.previousDays + " 天缩短到 " + impact.retentionDays + " 天。";
  return (
    days +
    (impact.available
      ? "涉及 " +
        impact.affectedUsers +
        " 位用户、" +
        impact.affectedPreferences +
        " 条偏好和 " +
        impact.affectedSignals +
        " 条行为证据。"
      : "暂时无法估算影响。") +
    "发布只改变读取时间范围，不删除用户设置、收藏或订单。"
  );
});
const changes = computed(() =>
  state.value && form.value ? differences(state.value.config, form.value) : [],
);
async function discard() {
  if (!dirty.value || scope.signal.aborted) return true;
  try {
    await ElMessageBox.confirm(
      "离开会丢失尚未保存的修改。",
      "放弃未保存的内容？",
      { confirmButtonText: "放弃修改", cancelButtonText: "继续编辑" },
    );
    return true;
  } catch {
    return false;
  }
}
onBeforeRouteLeave(discard);
async function load() {
  if (busy.value || !(await discard())) return;
  busy.value = "读取";
  issue.value = "";
  result.value = undefined;
  probeResult.value = undefined;
  try {
    const [settings, capabilities, budget] = await Promise.all([
      readConfig(),
      readCapabilities(),
      readUsage().catch(() => undefined),
    ]);
    if (scope.signal.aborted) return;
    if (
      (monitoringEnabled && settings.envCode !== selected) ||
      settings.envCode !== capabilities.envCode
    ) {
      state.value = undefined;
      issue.value = "配置环境与当前环境不一致，请重新选择。";
      return;
    }
    state.value = settings;
    cap.value = capabilities;
    usage.value = budget;
    form.value = structuredClone(settings.draft ?? settings.config);
    baseline.value = formText.value;
    conflict.value = false;
    reason.value = "";
  } catch (e) {
    issue.value = errorMessage(e);
    conflict.value = true;
  } finally {
    busy.value = "";
  }
}
onMounted(load);
async function run(save: boolean) {
  if (
    !state.value ||
    !form.value ||
    !validDailyLimit(form.value.quota.dailyLimit) ||
    busy.value ||
    !editable.value ||
    scope.signal.aborted
  )
    return;
  busy.value = save ? "保存" : "校验";
  issue.value = "";
  try {
    const data = await draft(
      {
        baseRevision: state.value.activeRevision,
        lockVersion: state.value.lockVersion,
        config: form.value,
        reason: reason.value.trim() || undefined,
      },
      save,
    );
    if (scope.signal.aborted) return;
    result.value = data;
    validated.value = formText.value;
    if (data.valid && save) {
      state.value.lockVersion = data.lockVersion;
      state.value.draftId = data.draftId;
      baseline.value = formText.value;
      ElMessage.success("草稿已保存，线上版本未变");
    } else if (data.valid) ElMessage.success("校验通过");
    else drawer.value = true;
  } catch (e) {
    conflict.value = (e as { code?: string }).code === "AI_CONFIG_STALE";
    issue.value = conflict.value
      ? "草稿已更新，请重新读取后再编辑。"
      : errorMessage(e);
  } finally {
    busy.value = "";
  }
}
async function localProbe() {
  if (busy.value) return;
  busy.value = "检查";
  issue.value = "";
  try {
    probeResult.value = await probe();
  } catch (e) {
    issue.value = errorMessage(e);
  } finally {
    busy.value = "";
  }
}
</script>
<template>
  <section class="operations">
    <PageHeader
      eyebrow="AI 助手"
      title="AI 配置"
      :meta="
        state
          ? envName(state.envCode) + ' · 目标版本 ' + state.activeRevision
          : undefined
      "
    >
      <template #actions
        ><ElButton :loading="busy === '读取'" @click="load">重新读取</ElButton
        ><RouterLink class="op-link" to="/ai/workbench">Agent 调试</RouterLink
        ><RouterLink class="op-link" to="/ai/releases"
          >版本与回滚 →</RouterLink
        ></template
      >
    </PageHeader>
    <div v-if="issue" class="op-error" role="alert">{{ issue }}</div>
    <div v-if="!state && busy" class="panel op-muted">正在读取配置…</div>
    <template v-if="form && state && cap">
      <div class="config-layout">
        <nav aria-label="配置模块" class="module-nav panel">
          <button
            v-for="(title, i) in modules"
            :key="title"
            :aria-current="i === active ? 'step' : undefined"
            @click="active = i"
          >
            <small>0{{ i + 1 }}</small
            >{{ title }}
          </button>
        </nav>
        <section class="panel config-area">
          <header class="op-row">
            <h2>{{ modules[active] }}</h2>
            <span class="op-muted">{{
              !auth.hasPermission("admin:ai:edit")
                ? "只读"
                : dirty
                  ? "有未保存的修改"
                  : state.draftId
                    ? "已保存草稿"
                    : "当前版本"
            }}</span>
          </header>
          <fieldset :disabled="!editable" class="config-fields">
            <template v-if="active === 0">
              <label
                >启用助手<ElSwitch
                  v-model="form.enabled"
                  :disabled="!editable"
                  aria-label="启用助手"
              /></label>
              <label
                >允许生成交易确认卡<ElSwitch
                  v-model="form.actionsEnabled"
                  :disabled="!editable"
                  aria-label="允许生成交易确认卡"
              /></label>
              <div v-for="role in roles" :key="role" class="role-field">
                <label
                  >{{ role === "main" ? "主角色" : "轻量角色"
                  }}<ElSwitch
                    v-model="form[role].enabled"
                    :disabled="!editable"
                    :aria-label="role === 'main' ? '主角色' : '轻量角色'"
                /></label>
                <code>{{ form[role].model }}</code>
                <p class="op-muted">
                  {{
                    role === "main"
                      ? "多轮决策、推荐、工具调用和交易预览"
                      : "简单对话、意图提取与偏好整理，无交易工具"
                  }}
                </p>
                <p v-if="form[role].model !== snapshotModel" class="op-error">
                  快照不符合部署要求
                </p>
              </div>
              <p class="op-muted">
                {{ form.providerRef }} · {{ form.region }} ·
                {{
                  cap.credentialConfigured ? "凭据已配置" : "未配置凭据"
                }}。两角色使用同一快照，共享实际账户额度。
              </p>
            </template>
            <template v-else-if="active === 1">
              <label
                >随机性<ElInputNumber
                  v-model="form.inference.temperature"
                  aria-label="随机性"
                  :disabled="!editable"
                  :min="0"
                  :max="1"
                  :step="0.1"
              /></label>
              <label
                >最大输出 Token<ElInputNumber
                  v-model="form.inference.maxTokens"
                  aria-label="最大输出 Token"
                  :disabled="!editable"
                  :min="64"
                  :max="2048"
              /></label>
              <label
                >超时（毫秒）<ElInputNumber
                  v-model="form.inference.timeoutMs"
                  aria-label="推理超时"
                  :disabled="!editable"
                  :min="1000"
                  :max="8000"
                  :step="100"
              /></label>
              <label
                >深度思考<ElSwitch
                  v-model="form.inference.enableThinking"
                  disabled
                  aria-label="深度思考"
              /></label>
            </template>
            <template v-else-if="active === 2">
              <p class="op-muted">
                可用变量
                {{
                  Object.keys(examples)
                    .map((k) => "{" + "{" + k + "}" + "}")
                    .join(" ")
                }}。系统安全规则始终生效。
              </p>
              <section v-for="key in prompts" :key="key" class="op-stack">
                <strong>{{ fields["prompts." + key] }}</strong>
                <ElInput
                  v-model="form.prompts[key]"
                  :aria-label="fields['prompts.' + key]"
                  :disabled="!editable"
                  type="textarea"
                  maxlength="600"
                  :rows="4"
                  show-word-limit
                />
                <div v-if="showPreview" class="op-diff">
                  <small>原模板</small>
                  <p>{{ render(state.config.prompts[key]) }}</p>
                  <small>修改后</small>
                  <p>{{ render(form.prompts[key]) }}</p>
                </div>
              </section>
            </template>
            <template v-else-if="active === 3">
              <label
                >每轮最多调用<ElInputNumber
                  v-model="form.tools.maxCalls"
                  aria-label="每轮最多调用"
                  :disabled="!editable"
                  :min="1"
                  :max="8"
              /></label>
              <ElCheckboxGroup
                v-model="form.tools.enabled"
                :disabled="!editable"
                aria-label="允许使用的工具"
                class="tool-checks"
                ><ElCheckbox
                  v-for="tool in cap.tools"
                  :key="tool"
                  :value="tool"
                  >{{ tools[tool] || tool }}</ElCheckbox
                ></ElCheckboxGroup
              >
              <p class="op-muted">
                仅允许已注册的工具。订单预览必须由用户点卡片确认，助手无法直接支付。
              </p>
            </template>
            <template v-else-if="active === 4">
              <label
                >读取偏好<ElSwitch
                  v-model="form.memory.readEnabled"
                  aria-label="读取偏好"
                  :disabled="!editable"
              /></label>
              <label
                >自动学习<ElSwitch
                  v-model="form.memory.learningEnabled"
                  aria-label="自动学习"
                  :disabled="!editable"
              /></label>
              <label
                >保留天数<ElInputNumber
                  v-model="form.memory.retentionDays"
                  aria-label="保留天数"
                  :disabled="!editable"
                  :min="1"
                  :max="365"
              /></label>
              <p class="op-muted">
                用户的暂停与删除设置优先。发布不会直接清除历史偏好。
              </p>
              <p
                v-if="
                  form.memory.retentionDays < state.config.memory.retentionDays
                "
                class="op-note"
              >
                校验草稿可估算影响范围。发布只缩短读取窗口，不自动删除历史数据。
              </p>
            </template>
            <template v-else-if="active === 5">
              <label
                >语音识别<ElSwitch
                  v-model="form.audio.asrEnabled"
                  aria-label="语音识别"
                  :disabled="!editable" /></label
              ><code>{{ form.audio.asrModel }}</code>
              <label
                >语音播报<ElSwitch
                  v-model="form.audio.ttsEnabled"
                  aria-label="语音播报"
                  :disabled="!editable" /></label
              ><code>{{ form.audio.ttsModel }} · {{ form.audio.speaker }}</code>
              <label
                >超时（毫秒）<ElInputNumber
                  v-model="form.audio.timeoutMs"
                  :disabled="!editable"
                  aria-label="语音超时"
                  :min="1000"
                  :max="30000"
              /></label>
              <p class="op-muted">
                下次语音连接时生效。语音服务需要单独核验额度。
              </p>
            </template>
            <AiQuotaFields
              v-else-if="active === 6"
              :key="state.activeRevision + '-' + state.lockVersion"
              v-model="form.quota"
              :target="state.config.quota.dailyLimit"
              :editable="editable"
              :usage="usage"
            />
            <template v-else
              ><p>
                当前目标 {{ state.activeRevision }} · 草稿
                {{ state.draftId || "未保存" }}
              </p>
              <small
                >策略版本 {{ state.policyEpoch }} · 编辑版本
                {{ state.lockVersion }}</small
              >
              <p class="op-muted">
                在版本页查看各实例实际生效情况。回滚会创建一条新版本。
              </p></template
            >
          </fieldset>
          <ElButton v-if="active === 2" @click="showPreview = !showPreview">{{
            showPreview ? "收起预览" : "预览西安双人 100 元不辣场景"
          }}</ElButton>
          <template v-if="active === 0"
            ><ElButton :loading="busy === '检查'" @click="localProbe"
              >本地配置检查</ElButton
            >
            <p v-if="probeResult" role="status">
              {{ probeResult.message }} · {{ probeResult.elapsedMs }} ms
            </p></template
          >
          <div class="config-bottom">
            <p v-if="impactNote" class="op-note" role="status">
              {{ impactNote }}
            </p>
            <ElInput
              v-if="auth.hasPermission('admin:ai:edit')"
              v-model="reason"
              placeholder="草稿说明（可选）"
              aria-label="草稿说明"
              maxlength="200"
            />
            <div class="op-actions">
              <button class="op-link small-review" @click="drawer = true">
                变更 {{ changes.length }}
              </button>
              <template v-if="auth.hasPermission('admin:ai:edit')">
                <ElButton
                  :loading="busy === '校验'"
                  :disabled="
                    !editable || !validDailyLimit(form.quota.dailyLimit)
                  "
                  @click="run(false)"
                  >校验</ElButton
                >
                <ElButton
                  :loading="busy === '保存'"
                  :disabled="
                    !editable ||
                    !validDailyLimit(form.quota.dailyLimit) ||
                    (!dirty && !!state.draftId)
                  "
                  @click="run(true)"
                  >保存草稿</ElButton
                >
              </template>
              <ReleaseAction
                :state="state"
                :impact="impactNote"
                :target-daily-limit="form.quota.dailyLimit"
                :disabled="
                  !state.draftId || dirty || !verified || !!busy || conflict
                "
              />
            </div>
          </div>
        </section>
        <aside class="panel review">
          <h2>校验与差异</h2>
          <p class="op-note">
            {{
              cap.quotaVerified
                ? "免费资格已核验"
                : "免费资格尚未核验，外部能力受限"
            }}
          </p>
          <p class="op-muted">
            {{
              verified
                ? "配置校验通过"
                : dirty
                  ? "请校验并保存草稿"
                  : "请在发布前校验草稿"
            }}
          </p>
          <div
            v-for="(error, key) in result?.errors"
            :key="key"
            class="op-error"
          >
            {{ fields[key] || key }} · {{ error }}
          </div>
          <strong>与当前版本相比 · {{ changes.length }} 项</strong>
          <p v-for="c in changes" :key="c.key" class="change">
            <b>{{ c.title }}</b
            ><del>{{ c.before }}</del
            ><span>{{ c.after }}</span>
          </p>
        </aside>
      </div>
      <ElDrawer
        v-model="drawer"
        title="校验与差异"
        size="min(90%,420px)"
        destroy-on-close
      >
        <p>{{ cap.quotaVerified ? "免费资格已核验" : "免费资格尚未核验" }}</p>
        <div v-for="(error, key) in result?.errors" :key="key" class="op-error">
          {{ fields[key] || key }} · {{ error }}
        </div>
        <p v-for="c in changes" :key="c.key" class="change">
          <b>{{ c.title }}</b
          ><del>{{ c.before }}</del
          ><span>{{ c.after }}</span>
        </p>
        <p v-if="!changes.length">与当前版本一致</p>
      </ElDrawer>
    </template>
  </section>
</template>
<style scoped>
.config-layout {
  display: grid;
  grid-template-columns: 152px minmax(0, 1fr) minmax(240px, 28%);
  gap: 16px;
  align-items: start;
}
.module-nav {
  display: grid;
  gap: 4px;
  padding: 10px;
}
.module-nav button {
  border: 0;
  background: none;
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 12px;
  border-radius: 6px;
  cursor: pointer;
  color: #464255;
  text-align: left;
}
.module-nav small {
  opacity: 0.7;
  font-size: 11px;
}
.module-nav button:hover {
  background: #f7f7fc;
}
.module-nav button[aria-current] {
  background: #efedff;
  color: #5846ce;
  font-weight: 700;
}
.config-fields {
  display: grid;
  gap: 19px;
  margin: 20px 0;
  border: 0;
  padding: 0;
  min-width: 0;
}
.config-fields label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.role-field {
  display: grid;
  gap: 9px;
  padding: 14px;
  border: 1px solid var(--roamly-border);
  border-radius: 6px;
}
.role-field p {
  margin: 0;
}
.tool-checks {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(124px, 1fr));
}
.config-bottom {
  border-top: 1px solid var(--roamly-border);
  padding-top: 18px;
  margin-top: 22px;
  display: grid;
  gap: 12px;
}
.change {
  display: grid;
  gap: 5px;
  padding-top: 12px;
  border-top: 1px solid var(--roamly-border);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  font-size: 13px;
}
.change del {
  color: #8c8297;
}
.change span {
  color: var(--roamly-success);
}
.small-review {
  display: none;
}
@media (max-width: 1190px) {
  .config-layout {
    grid-template-columns: 130px minmax(0, 1fr);
  }
  .review {
    display: none;
  }
  .small-review {
    display: inline-block;
  }
}
@media (max-width: 810px) {
  .config-layout {
    display: block;
  }
  .module-nav {
    display: flex;
    flex-wrap: wrap;
    margin-bottom: 12px;
    gap: 2px;
  }
  .module-nav button {
    padding: 9px 12px;
  }
  .module-nav small {
    display: none;
  }
}
</style>
