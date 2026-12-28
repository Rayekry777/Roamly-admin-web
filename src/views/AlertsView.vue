<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from "vue";
import { useRoute } from "vue-router";
import { ElButton, ElSelect, ElOption, ElInput, ElMessage } from "element-plus";
import PageHeader from "@/components/admin/PageHeader.vue";
import StatusTag from "@/components/admin/StatusTag.vue";
import DetailDrawer from "@/components/admin/DetailDrawer.vue";
import CommandDialog from "@/components/admin/CommandDialog.vue";
import { cloudDirect, multiEnv, envName } from "@/api/scope";
import { errorMessage } from "@/api/client";
import { useAuthStore } from "@/stores/auth";
import { label, stamp, tone, useSnapshot } from "@/utils/operations";
import { getAlerts, updateAlert, type AlertItem } from "@/api/monitor";
const route = useRoute(),
  auth = useAuthStore();
const filter = ref("全部"),
  selected = ref(
    typeof route.query.event === "string" ? route.query.event : "",
  );
const { data: items, busy, error, refresh } = useSnapshot(getAlerts, 30);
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
  dialog = ref(false);
const target = ref<AlertItem>();
function confirmAlert(item: AlertItem) {
  if (submitting.value) return;
  target.value = item;
  reason.value = "";
  issue.value = "";
  dialog.value = true;
}
async function submit() {
  if (!target.value || submitting.value) return;
  if (!reason.value.trim()) {
    issue.value = "请填写原因";
    return;
  }
  submitting.value = true;
  issue.value = "";
  try {
    await updateAlert(target.value.id, "ack", reason.value.trim());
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
  if (!multiEnv || item.read || auth.offline) return;
  try {
    await updateAlert(item.id, "read", "查看详情");
    await refresh();
    window.dispatchEvent(new Event("roamly-alert-count"));
  } catch (e) {
    ElMessage.warning(errorMessage(e));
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
        ><ElButton :loading="busy" @click="refresh()">刷新</ElButton></template
      >
    </PageHeader>
    <p v-if="cloudDirect && !multiEnv" class="op-note">
      当前为微服务直连模式，仅查看告警，记录每 30 秒刷新。
    </p>
    <p v-if="error" role="alert" class="op-error">{{ error }}</p>
    <section v-if="!error" class="panel">
      <div class="op-row">
        <h2>
          {{ cloudDirect && !multiEnv ? "活跃告警" : "告警记录" }} ·
          {{ items ? filtered.length : "—" }}
        </h2>
        <ElSelect
          v-if="!cloudDirect || multiEnv"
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
          ><i v-if="(!cloudDirect || multiEnv) && !item.read" class="unread" />
          {{ item.title }}</strong
        >
        <span
          >{{ label(item.status) }}
          {{ (!cloudDirect || multiEnv) && item.ackBy ? "· 已确认" : "" }}</span
        ><time>{{ stamp(item.createdAt) }}</time>
      </button>
      <p v-if="!filtered.length" class="empty">
        {{
          busy
            ? "正在读取…"
            : cloudDirect && !multiEnv
              ? "当前没有活跃告警"
              : "暂无匹配的告警"
        }}
      </p>
    </section>
    <DetailDrawer
      :model-value="!!current"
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
          <span v-if="!cloudDirect || multiEnv">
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
            !auth.offline &&
            auth.hasPermission('admin:alert:ack') &&
            !current.ackBy &&
            current.status !== 'RESOLVED'
          "
          type="primary"
          @click="confirmAlert(current)"
          >确认告警</ElButton
        >
      </section>
    </DetailDrawer>
    <CommandDialog
      v-model="dialog"
      title="确认告警"
      confirm-text="确认执行"
      :loading="submitting"
      @confirm="submit"
    >
      <p>{{ envName(auth.environment) }} · {{ auth.current?.displayName }}</p>
      <p>{{ target?.title }}</p>
      <ElInput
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
@media (max-width: 1050px) {
  .alert-line {
    grid-template-columns: 1fr 1fr;
  }
}
</style>
