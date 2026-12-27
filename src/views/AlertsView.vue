<script setup lang="ts">
import { ref, reactive, computed, onMounted, onBeforeUnmount } from "vue";
import { useRoute } from "vue-router";
import {
  ElButton,
  ElSelect,
  ElOption,
  ElInput,
  ElInputNumber,
  ElSwitch,
  ElMessage,
} from "element-plus";
import PageHeader from "@/components/admin/PageHeader.vue";
import StatusTag from "@/components/admin/StatusTag.vue";
import DetailDrawer from "@/components/admin/DetailDrawer.vue";
import CommandDialog from "@/components/admin/CommandDialog.vue";
import { cloudDirect, controlEnabled, envName } from "@/api/scope";
import { errorMessage, mapHttpError } from "@/api/client";
import { useAuthStore } from "@/stores/auth";
import { label, stamp, tone, useSnapshot } from "@/utils/operations";
import {
  getAlerts,
  updateAlert,
  getRules,
  saveRule,
  getChannels,
  saveChannel,
  testChannel,
  maintenance,
  type AlertItem,
  type Rule,
  type Channel,
} from "@/api/monitor";
const route = useRoute(),
  auth = useAuthStore(),
  canManage = controlEnabled && auth.hasPermission("admin:alert:manage");
const tab = ref(0),
  filter = ref("全部"),
  selected = ref(
    typeof route.query.event === "string" ? route.query.event : "",
  );
const { data: items, busy, error, refresh } = useSnapshot(getAlerts, 30);
const channels = useSnapshot(getChannels, 0, canManage),
  rules = useSnapshot(getRules, 0, canManage);
const channelItems = computed(() => reactive(channels.data.value || [])),
  ruleItems = computed(() => reactive(rules.data.value || []));
const current = computed(() =>
  items.value?.find((a) => a.id === selected.value),
);
const filtered = computed(
  () =>
    items.value?.filter(
      (a) =>
        filter.value === "全部" ||
        (filter.value === "未读" && !a.read) ||
        (filter.value === "待处理" && !a.ackBy && a.status !== "RESOLVED") ||
        (filter.value === "已恢复" && a.status === "RESOLVED"),
    ) || [],
);
const submitting = ref(false),
  issue = ref(""),
  reason = ref(""),
  dialog = ref(false),
  minutes = ref(30);
const task = ref<{
  title: string;
  detail: string;
  run: (reason: string) => Promise<unknown>;
  reason?: boolean;
}>();
function ask(
  title: string,
  detail: string,
  run: (why: string) => Promise<unknown>,
  needReason = false,
) {
  if (submitting.value) return;
  task.value = { title, detail, run, reason: needReason };
  reason.value = "";
  issue.value = "";
  dialog.value = true;
}
async function submit() {
  if (!task.value || submitting.value) return;
  if (task.value.reason && !reason.value.trim()) {
    issue.value = "请填写原因";
    return;
  }
  submitting.value = true;
  issue.value = "";
  try {
    await task.value.run(reason.value.trim());
    dialog.value = false;
    ElMessage.success("请求已受理");
    await refresh();
    window.dispatchEvent(new Event("roamly-alert-count"));
  } catch (e) {
    issue.value = errorMessage(e);
  } finally {
    submitting.value = false;
  }
}
async function read(item: AlertItem) {
  selected.value = item.id;
  if (!controlEnabled || item.read || auth.offline) return;
  try {
    await updateAlert(item.id, "read", "查看详情");
    await refresh();
    window.dispatchEvent(new Event("roamly-alert-count"));
  } catch (e) {
    ElMessage.warning(errorMessage(e));
  }
}
function applyRule(item: Rule) {
  const copy = { ...item };
  ask(
    "保存告警规则",
    item.name +
      " · 阈值 " +
      item.threshold +
      " · 持续 " +
      item.duration +
      " 秒",
    async () => {
      try {
        await saveRule(copy);
      } catch (e) {
        if (mapHttpError(e).status !== 409) throw e;
        dialog.value = false;
        ElMessage.warning("规则已被其他管理员修改，请重新核对最新值。");
        await rules.refresh();
        throw e;
      }
      await rules.refresh();
    },
  );
}
function configure(item: Channel, test = false) {
  const copy = { ...item };
  ask(
    test ? "发送测试通知" : "保存渠道",
    label(copy.type) + " · " + copy.recipient + " · " + label(copy.severity),
    async () => {
      if (test) await testChannel(copy.id);
      else await saveChannel(copy);
      await channels.refresh();
    },
  );
}
function reload() {
  void refresh();
  if (canManage) {
    void rules.refresh();
    void channels.refresh();
  }
}
onMounted(() => window.addEventListener("roamly-alert-updated", refresh));
onBeforeUnmount(() =>
  window.removeEventListener("roamly-alert-updated", refresh),
);
</script>
<template>
  <section class="operations">
    <PageHeader
      eyebrow="系统管理"
      title="告警中心"
      :meta="envName(auth.environment)"
    >
      <template #actions
        ><RouterLink class="op-link" to="/monitor">查看健康</RouterLink
        ><ElButton :loading="busy" @click="reload">刷新</ElButton></template
      >
    </PageHeader>
    <p v-if="cloudDirect" class="op-note">
      当前为微服务直连模式，仅查看告警，记录每 30 秒刷新。
    </p>
    <nav v-if="canManage" class="segmented" aria-label="告警管理">
      <button
        v-for="(name, i) in ['告警记录', '规则与维护', '通知渠道']"
        :key="name"
        :aria-pressed="i === tab"
        @click="tab = i"
      >
        {{ name }}
      </button>
    </nav>
    <p v-if="error" role="alert" class="op-error">{{ error }}</p>
    <section v-if="tab === 0 && !error" class="panel">
      <div class="op-row">
        <h2>
          {{ cloudDirect ? "活跃告警" : "告警记录" }} ·
          {{ items ? filtered.length : "—" }}
        </h2>
        <ElSelect
          v-if="!cloudDirect"
          v-model="filter"
          aria-label="告警筛选"
          style="width: 115px"
          ><ElOption
            v-for="f in ['全部', '未读', '待处理', '已恢复']"
            :key="f"
            :value="f"
            :label="f"
        /></ElSelect>
      </div>
      <button
        v-for="item in filtered"
        :key="item.id"
        class="line-card alert-line"
        @click="read(item)"
      >
        <StatusTag :label="label(item.severity)" :tone="tone(item.severity)" />
        <strong
          ><i v-if="!cloudDirect && !item.read" class="unread" />
          {{ item.title }}</strong
        >
        <span
          >{{ label(item.status) }}
          {{ !cloudDirect && item.ackBy ? "· 已确认" : "" }}</span
        ><time>{{ stamp(item.createdAt) }}</time>
      </button>
      <p v-if="!filtered.length" class="empty">
        {{
          busy
            ? "正在读取…"
            : cloudDirect
              ? "当前没有活跃告警"
              : "暂无匹配的告警"
        }}
      </p>
    </section>
    <template v-if="canManage && tab === 1">
      <div class="op-stack">
        <section class="panel op-stack">
          <h2>阈值规则</h2>
          <p v-if="rules.error.value" role="alert" class="op-error">
            {{ rules.error.value }}
          </p>
          <section v-for="item in ruleItems" :key="item.id" class="rule-line">
            <strong>{{ item.name }} · 版本 {{ item.version ?? "未知" }}</strong>
            <label
              >阈值
              <ElInputNumber
                v-model="item.threshold"
                :aria-label="item.name + '阈值'"
                :min="1"
                :max="100"
                controls-position="right"
            /></label>
            <label
              >持续秒数
              <ElInputNumber
                v-model="item.duration"
                :aria-label="item.name + '持续秒数'"
                :min="0"
                :max="86400"
                controls-position="right"
            /></label>
            <ElSwitch v-model="item.enabled" :aria-label="item.name" /><ElButton
              :disabled="
                !Number.isInteger(item.version) ||
                !Number.isFinite(item.threshold) ||
                !Number.isInteger(item.duration) ||
                !!rules.error.value ||
                rules.busy.value
              "
              @click="applyRule(item)"
              >保存</ElButton
            >
          </section>
          <p v-if="!ruleItems.length" class="op-muted">暂无已登记规则</p>
        </section>
        <section class="panel op-stack">
          <h2>临时维护</h2>
          <p>仅在当前环境暂停外发，保留告警记录。</p>
          <div class="op-actions">
            <ElInputNumber
              v-model="minutes"
              aria-label="维护分钟数"
              :min="1"
              :max="1440"
            />
            分钟
            <ElButton
              @click="
                ask(
                  '开始维护',
                  '维护 ' + minutes + ' 分钟',
                  (why) => maintenance(minutes, why),
                  true,
                )
              "
              >开始维护</ElButton
            >
          </div>
        </section>
      </div>
    </template>
    <section v-if="canManage && tab === 2" class="panel op-stack">
      <h2>通知渠道</h2>
      <p class="op-muted">
        站内消息自动保留。邮件和 Webhook 只使用部署时登记的收件组和端点。
      </p>
      <p v-if="channels.error.value" role="alert" class="op-error">
        {{ channels.error.value }}
      </p>
      <section v-for="item in channelItems" :key="item.id" class="rule-line">
        <div>
          <strong>{{ label(item.type) }}</strong>
          <p>
            {{ item.recipient }} · {{ item.configured ? "已配置" : "尚未配置" }}
          </p>
          <p class="op-muted">
            待投递 {{ item.pendingCount ?? "—" }} · 失败
            {{ item.failedCount ?? "—" }} · 已发送 {{ item.sentCount ?? "—" }}
          </p>
        </div>
        <ElSelect
          v-model="item.severity"
          :aria-label="label(item.type) + '最低级别'"
          ><ElOption
            v-for="v in ['INFO', 'WARNING', 'CRITICAL']"
            :key="v"
            :value="v"
            :label="label(v)"
        /></ElSelect>
        <ElSwitch
          v-model="item.enabled"
          :aria-label="label(item.type) + '启用'"
          :disabled="!item.configured"
        />
        <ElButton :disabled="!item.configured" @click="configure(item)"
          >保存</ElButton
        >
        <ElButton
          :disabled="!item.configured || !item.enabled"
          @click="configure(item, true)"
          >测试</ElButton
        >
      </section>
      <p v-if="!channelItems.length" class="op-muted">暂无外发渠道</p>
    </section>
    <DetailDrawer
      :model-value="!!current && tab === 0"
      title="告警详情"
      @update:model-value="
        (value) => {
          if (!value) selected = '';
        }
      "
    >
      <section v-if="current" class="op-stack operations">
        <h2>{{ current.title }}</h2>
        <p>
          {{ label(current.severity) }} · {{ label(current.status) }} ·
          {{ stamp(current.createdAt) }}
        </p>
        <p>{{ current.detail }}</p>
        <p>
          编号 {{ current.id }}
          <span v-if="!cloudDirect">
            · {{ current.ackBy ? "确认人 " + current.ackBy : "尚未确认" }}</span
          >
        </p>
        <RouterLink
          v-if="auth.hasPermission('admin:diagnostic:read')"
          class="op-link"
          :to="{ path: '/diagnostics', query: { event: current.id } }"
          >关联诊断 →</RouterLink
        >
        <ElButton
          v-if="
            controlEnabled &&
            !auth.offline &&
            auth.hasPermission('admin:alert:ack') &&
            !current.ackBy &&
            current.status !== 'RESOLVED'
          "
          type="primary"
          @click="
            ask(
              '确认告警',
              current.title,
              (why) => updateAlert(selected, 'ack', why),
              true,
            )
          "
          >确认告警</ElButton
        >
      </section>
    </DetailDrawer>
    <CommandDialog
      v-model="dialog"
      :title="task?.title || '确认操作'"
      confirm-text="确认执行"
      :loading="submitting"
      @confirm="submit"
    >
      <p>{{ envName(auth.environment) }} · {{ auth.current?.displayName }}</p>
      <p>{{ task?.detail }}</p>
      <ElInput
        v-if="task?.reason"
        v-model="reason"
        aria-label="操作原因"
        placeholder="填写操作原因"
        maxlength="200"
        type="textarea"
      />
      <p v-if="issue" role="alert" class="op-error">{{ issue }}</p>
    </CommandDialog>
  </section>
</template>
<style scoped>
.alert-line {
  grid-template-columns: auto 1fr 120px 136px;
}
.unread {
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--roamly-primary);
}
.rule-line {
  display: grid;
  grid-template-columns: minmax(130px, 1fr) minmax(120px, 155px) auto auto auto;
  align-items: center;
  gap: 14px;
  padding: 15px 0;
  border-top: 1px solid var(--roamly-border);
}
.rule-line label {
  display: grid;
  gap: 7px;
  font-size: 12px;
}
.rule-line :deep(.el-input-number) {
  width: 130px;
  max-width: 100%;
}
@media (max-width: 1050px) {
  .alert-line,
  .rule-line {
    grid-template-columns: 1fr 1fr;
  }
  .rule-line strong {
    grid-column: 1/-1;
  }
}
</style>
