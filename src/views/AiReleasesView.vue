<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, computed } from "vue";
import { ElButton, ElPagination } from "element-plus";
import { useRoute } from "vue-router";
import { useAuthStore } from "@/stores/auth";
import {
  snapshotModel,
  readConfig,
  readRevision,
  readRelease,
  lookupSubmission,
  releaseKey,
  releaseStatus,
  revisions,
  differences,
  type AiState,
  type Revision,
  type Release,
} from "@/api/ai";
import { errorMessage } from "@/api/client";
import { envName, currentScope } from "@/api/scope";
import { label, stamp, tone } from "@/utils/operations";
import PageHeader from "@/components/admin/PageHeader.vue";
import DetailDrawer from "@/components/admin/DetailDrawer.vue";
import StatusTag from "@/components/admin/StatusTag.vue";
import ReleaseAction from "@/components/admin/ReleaseAction.vue";
const auth = useAuthStore(),
  route = useRoute(),
  scope = currentScope();
const state = ref<AiState>(),
  items = ref<Revision[]>([]),
  total = ref(0),
  page = ref(1);
const open = ref(false),
  selected = ref<Revision>(),
  release = ref<Release>();
const loading = ref(false),
  loadingDetail = ref(false),
  error = ref(""),
  detailIssue = ref(""),
  unresolved = ref("");
const retiredModel = computed(
  () =>
    selected.value &&
    (selected.value.config.main.model !== snapshotModel ||
      selected.value.config.light.model !== snapshotModel),
);
const differencesFromCurrent = computed(() =>
  state.value && selected.value
    ? differences(state.value.config, selected.value.config)
    : [],
);
let timer: number | undefined,
  seq = 0;
function stop() {
  seq++;
  window.clearTimeout(timer);
}
onBeforeUnmount(stop);
async function show(id: string) {
  if (!/^\d+$/.test(id)) return;
  stop();
  const request = seq;
  open.value = true;
  selected.value = undefined;
  release.value = undefined;
  loadingDetail.value = true;
  detailIssue.value = "";
  try {
    const record = await readRevision(id);
    if (request !== seq) return;
    selected.value = record;
    if (record.kind !== "DRAFT") await refreshReceipt(id, request);
  } catch (e) {
    if (request === seq) detailIssue.value = errorMessage(e);
  } finally {
    if (request === seq) loadingDetail.value = false;
  }
}
async function refreshReceipt(id: string, request: number) {
  if (request !== seq || scope.signal.aborted || !open.value) return;
  try {
    const result = await readRelease(id);
    if (request !== seq) return;
    release.value = result;
    detailIssue.value = "";
    if (["PENDING", "PARTIAL"].includes(result.status))
      timer = window.setTimeout(() => refreshReceipt(id, request), 5000);
    else if (state.value) {
      const key = releaseKey(state.value.envCode, auth.current!.id);
      if (sessionStorage.getItem(key) === id) sessionStorage.removeItem(key);
    }
  } catch (e) {
    if (request === seq) detailIssue.value = errorMessage(e);
  }
}
async function load(initial = false) {
  if (loading.value) return;
  loading.value = true;
  error.value = "";
  try {
    const [current, history] = await Promise.all([
      readConfig(),
      revisions(page.value),
    ]);
    if (auth.environment && auth.environment !== current.envCode) {
      error.value = "版本环境校验失败";
      return;
    }
    state.value = current;
    items.value = history.items;
    total.value = history.total;
    const key = releaseKey(current.envCode, auth.current!.id);
    const pending = sessionStorage.getItem(key);
    if (pending && !/^\d+$/.test(pending)) {
      unresolved.value = pending;
      try {
        const result = await lookupSubmission(pending);
        if (!scope.signal.aborted) {
          sessionStorage.setItem(key, result.id);
          unresolved.value = "";
          await show(result.id);
        }
      } catch {
        error.value = "原请求结果尚未确认，请稍后重新查询。请勿重复发布。";
      }
    } else if (initial && typeof route.query.id === "string")
      await show(route.query.id);
    else if (initial && pending) await show(pending);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}
onMounted(() => load(true));
</script>
<template>
  <section class="operations">
    <PageHeader
      eyebrow="AI 助手"
      title="版本与回滚"
      :meta="
        state
          ? envName(state.envCode) + ' · 当前目标 ' + state.activeRevision
          : undefined
      "
    >
      <template #actions
        ><RouterLink to="/ai/config" class="op-link">编辑配置</RouterLink
        ><ElButton :loading="loading" @click="load()"
          >刷新记录</ElButton
        ></template
      >
    </PageHeader>
    <div v-if="error" class="op-error" role="alert">
      {{ error }} <span v-if="unresolved">请求编号 {{ unresolved }}</span>
    </div>
    <section class="panel">
      <div class="op-row">
        <h2>发布历史</h2>
        <span class="op-muted">共 {{ total }} 条 · 北京时间</span>
      </div>
      <p class="op-muted">
        选择一条记录查看实例回执和差异。目标版本代表已发布，实际状态由各实例回报。
      </p>
      <button
        v-for="entry in items"
        :key="entry.id"
        class="revision line-card"
        @click="show(entry.id)"
      >
        <b
          >#{{ entry.id }}
          <small>{{
            entry.id === state?.activeRevision ? "当前目标" : label(entry.kind)
          }}</small></b
        >
        <span>{{ entry.reason || "未填写说明" }}</span
        ><span>操作人 {{ entry.operatorId }}</span
        ><time>{{ stamp(entry.createdAt) }}</time
        ><b>查看 →</b>
      </button>
      <div v-if="!items.length" class="empty">
        {{ loading ? "正在读取…" : "暂无版本记录" }}
      </div>
      <ElPagination
        v-if="total > 20"
        v-model:current-page="page"
        :total="total"
        :page-size="20"
        layout="prev,pager,next"
        @current-change="load()"
      />
    </section>
    <DetailDrawer
      :model-value="open"
      :title="selected ? '版本 #' + selected.id : '版本详情'"
      :loading="loadingDetail"
      size="620px"
      @update:model-value="
        (value) => {
          open = value;
          if (!value) stop();
        }
      "
    >
      <p v-if="detailIssue" role="alert" class="op-error">{{ detailIssue }}</p>
      <template v-if="selected && state">
        <div class="op-stack operations">
          <div class="op-row">
            <StatusTag :label="label(selected.kind)" />
            <small
              >{{ envName(state.envCode) }} ·
              {{ stamp(selected.createdAt) }}</small
            >
          </div>
          <p>
            操作人 {{ selected.operatorId }} · {{ selected.reason || "无说明" }}
          </p>
          <p>
            基于 {{ selected.baseRevision }}
            {{
              selected.sourceRevision
                ? " · 回滚自 " + selected.sourceRevision
                : ""
            }}
          </p>
          <section v-if="release" class="op-diff">
            <div class="op-row">
              <h3>实例回执</h3>
              <StatusTag
                :label="
                  releaseStatus(release) +
                  ' · ' +
                  release.applied +
                  '/' +
                  release.expected
                "
                :tone="tone(release.status)"
              />
            </div>
            <div
              v-for="i in release.instances"
              :key="i.instanceId"
              class="op-item"
            >
              <b>{{ i.instanceId }}</b> · 实际版本
              {{ i.revision || "未上报" }} · {{ label(i.status) }}
              <p>{{ i.code }} {{ stamp(i.updatedAt) }}</p>
            </div>
            <p v-if="!release.instances.length">暂未收到实例回执</p>
          </section>
          <div class="op-row">
            <h3>该次变更</h3>
            <ElButton size="small" @click="show(selected.id)"
              >重新读取</ElButton
            >
          </div>
          <p v-for="(entry, i) in selected.diff" :key="i">{{ entry }}</p>
          <h3>相对当前目标的差异</h3>
          <div v-for="c in differencesFromCurrent" :key="c.key" class="op-diff">
            <strong>{{ c.title }}</strong>
            <p>当前 · {{ c.before }}</p>
            <p>此版 · {{ c.after }}</p>
          </div>
          <p v-if="!differencesFromCurrent.length">没有差异</p>
          <p v-if="retiredModel" class="op-error">
            此版本使用已停用的模型，仅供查看。请在当前模型上重新配置所需参数。
          </p>
        </div>
      </template>
      <template #footer
        ><ReleaseAction
          v-if="
            state &&
            selected &&
            !retiredModel &&
            selected.kind !== 'DRAFT' &&
            selected.id !== state.activeRevision
          "
          :state="state"
          :source="selected.id"
          :target-daily-limit="selected.config.quota.dailyLimit"
          :disabled="!!unresolved"
      /></template>
    </DetailDrawer>
  </section>
</template>
<style scoped>
.revision {
  grid-template-columns: 1fr 2fr 1fr 1fr auto;
}
.revision small {
  display: block;
  font-weight: 400;
  color: var(--roamly-muted);
}
.revision b:last-child {
  color: #695dcc;
}
@media (max-width: 1024px) {
  .revision {
    grid-template-columns: 1fr 1fr;
  }
}
</style>
