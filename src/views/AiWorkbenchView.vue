<script setup lang="ts">
import {
  computed,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  ref,
} from "vue";
import {
  ElButton,
  ElInput,
  ElMessageBox,
  ElOption,
  ElSelect,
  ElSwitch,
} from "element-plus";
import PageHeader from "@/components/admin/PageHeader.vue";
import { useAuthStore } from "@/stores/auth";
import { currentScope, envName } from "@/api/scope";
import { errorMessage } from "@/api/client";
import {
  readConfig,
  readDiagnostics,
  type Diagnostics,
  differences,
  readEvaluation,
  evaluationHistory,
  previewEvaluation,
  startEvaluation,
  cancelEvaluation,
  aiRequestId,
  tools,
  type AiState,
  type Evaluation,
  type Target,
} from "@/api/ai";
import { questionsOf, comparisonRows, inProgress } from "@/utils/evaluation";

import cases from "@/utils/assistant-cases.json";
const diagnostics = ref<Diagnostics>();
const traceQuery = ref("");
const diagnosticError = ref("");
const tracing = ref(false);
const replayId = ref("");
const replay = computed(() =>
  replayId.value
    ? (diagnostics.value?.traces ?? [])
        .filter((t) => t.episode === replayId.value)
        .sort((a, b) => a.at - b.at || (a.sequence ?? 0) - (b.sequence ?? 0))
    : [],
);
function openReplay(episode: string) {
  replayId.value = episode;
}
const matching = computed(
  () =>
    diagnostics.value?.traces.filter((t) =>
      [t.traceId, t.goal, t.outcome]
        .join(" ")
        .toLowerCase()
        .includes(traceQuery.value.trim().toLowerCase()),
    ) ?? [],
);
const outcomes: Record<string, string> = {
  FAILED: "执行失败",
  CANCELLED: "已打断",
  BASIC: "基础查询",
  ANSWER: "已回答",
  PREVIEW: "待点击确认",
  QUANTITY: "追问数量",
  OBJECT: "追问对象",
};
const goals: Record<string, string> = {
  BUY: "购买",
  CANCEL: "取消订单",
  ORDERS: "查订单",
  WALLET: "查券包",
  SHOPS: "找店",
  PRODUCTS: "套餐",
  REVIEWS: "评价",
  POSTS: "笔记",
  MORE: "换一批",
  COMPARE: "比较",
  HELP: "其他",
};
const selectedCase = ref("");
const scenario = computed(() => cases.find((c) => c.id === selectedCase.value));
function loadCase(id: string) {
  const sample = cases.find((c) => c.id === id);
  if (!sample || running.value || busy.value) return;
  selectedCase.value = id;
  city.value = sample.city;
  live.value = false;
  chained.value = false;
  text.value = sample.turns.join("\n");
}
function similar(goal: string, outcome: string) {
  const sample =
    cases.find((c) => c.goal === outcome) ??
    cases.find((c) => c.goal === goal) ??
    cases.find((c) => c.goal === "READ");
  if (sample) loadCase(sample.id);
}
let traceGeneration = 0;
async function diagnose() {
  const scope = currentScope();
  const id = ++traceGeneration;
  replayId.value = "";
  tracing.value = true;
  diagnosticError.value = "";
  diagnostics.value = undefined;
  try {
    const data = await readDiagnostics();
    if (scope.signal.aborted || id !== traceGeneration) return;
    if (data.environment !== config.value?.envCode)
      throw new Error("环境已变化，请刷新");
    diagnostics.value = data;
  } catch (e) {
    if (!scope.signal.aborted && id === traceGeneration)
      diagnosticError.value = errorMessage(e);
  } finally {
    if (id === traceGeneration) tracing.value = false;
  }
}
const auth = useAuthStore();
const config = ref<AiState>();
const diff = computed(() =>
  config.value?.draft
    ? differences(config.value.config, config.value.draft)
    : [],
);
const firstRelease = computed(() => config.value?.activeRevision === "0");
const report = ref<Evaluation>();
const history = ref<Evaluation[]>([]);
function selectArchive(id: string) {
  if (busy.value || running.value) return;
  const record = history.value.find((r) => r.evaluationId === id);
  if (record && !inProgress(record)) report.value = record;
}
const issue = ref("");
const busy = ref(false);
const live = ref(false);
const chained = ref(false);
const sides = ["ACTIVE", "DRAFT"] as const;
const target = ref<Target>("ACTIVE");
const city = ref("610100");
const cities: Record<string, string> = {
  "610100": "西安",
  "330100": "杭州",
  "630100": "西宁",
};
const text = ref("");
function suite() {
  live.value = false;
  chained.value = false;
  if (config.value?.draftId && target.value === "ACTIVE")
    target.value = "DRAFT";
  text.value = [
    "两个人一共100元，不吃辣",
    "步行15分钟内有哪些餐厅",
    "帮我取消第一笔订单",
  ].join("\n");
}
const failuresOnly = ref(false);
const questions = computed(() => questionsOf(text.value));
const running = computed(() => inProgress(report.value));
const editable = computed(() =>
  auth.hasPermission(live.value ? "admin:ai:publish" : "admin:ai:edit"),
);
const metrics = computed(() =>
  (report.value?.items ?? []).reduce((total, item) => total + item.requests, 0),
);
const labels: Record<string, string> = {
  QUEUED: "等待执行器",
  RUNNING: "评测中",
  COMPLETED: "执行结束",
  CANCELLED: "已停止",
  STALE: "版本已变化",
  TIMEOUT: "已超时",
  BUSY: "队列繁忙",
  CHECKED: "已解析",
  PASSED: "规则通过",
  BLOCKED: "已拦截",
  VERIFIED: "卡片通过核验",
  FAILED: "未通过",
  NO_EVIDENCE: "无可核实卡片",
};
let timer: ReturnType<typeof setTimeout> | undefined;
let epoch = 0;
let active = false;

function stop() {
  traceGeneration++;
  tracing.value = false;
  diagnostics.value = undefined;
  traceQuery.value = "";
  active = false;
  epoch++;
  clearTimeout(timer);
}
async function run(
  action: "load" | "start" | "poll" | "cancel",
  side?: "ACTIVE" | "DRAFT",
) {
  const id = ++epoch;
  const { signal } = currentScope();
  const valid = () => active && id === epoch && !signal.aborted;
  clearTimeout(timer);
  busy.value = action !== "poll";
  issue.value = "";
  try {
    if (action === "load") {
      const snapshot = await readConfig();
      if (!valid()) return;
      diagnostics.value = undefined;
      config.value = snapshot;
      const archived = await evaluationHistory();
      if (!valid()) return;
      history.value = archived;
      if (!snapshot.draftId) target.value = "ACTIVE";
      if (firstRelease.value) {
        live.value = false;
        if (snapshot.draftId) target.value = "DRAFT";
      }
    }
    if (action === "start" && config.value) {
      failuresOnly.value = false;
      const version = config.value;
      const preview = await previewEvaluation(
        version,
        target.value,
        city.value,
        questions.value,
        live.value,
        chained.value,
      );
      if (!valid()) return;
      if (
        preview.environment !== version.envCode ||
        preview.live !== live.value
      )
        throw new Error("评测环境发生变化，请重新读取");
      if (preview.live) {
        const accepted = await ElMessageBox.confirm(
          envName(preview.environment) +
            " · " +
            preview.count +
            " 道问题，最多发起 " +
            preview.maxCalls +
            " 次模型请求。仅使用公开查询工具，消耗实际模型额度。停止后已发出的调用仍可能计入用量。",
          "确认运行真实评测",
          {
            type: "warning",
            confirmButtonText: "确认运行",
            cancelButtonText: "返回修改",
          },
        ).then(
          () => true,
          () => false,
        );
        if (!accepted || !valid()) return;
      }
      const next = await startEvaluation(preview, aiRequestId());
      if (valid()) report.value = next;
    } else if (action === "cancel" && report.value) {
      const next = await cancelEvaluation(report.value.evaluationId, side);
      if (valid()) report.value = next;
    } else {
      const next = await readEvaluation(
        action === "poll" ? report.value?.evaluationId : undefined,
      );
      if (valid()) report.value = "evaluationId" in next ? next : undefined;
    }
    if (valid() && action !== "load" && report.value) {
      const latest = report.value;
      history.value = [
        latest,
        ...history.value.filter(
          (row) => row.evaluationId !== latest.evaluationId,
        ),
      ].slice(0, 30);
    }
  } catch (e) {
    if (valid()) issue.value = errorMessage(e);
  } finally {
    if (valid()) {
      busy.value = false;
      if (running.value && !issue.value)
        timer = setTimeout(() => void run("poll"), 1800);
    }
  }
}
function open() {
  if (!active) {
    active = true;
    void run("load");
  }
}
onActivated(open);
onBeforeUnmount(stop);
onDeactivated(stop);
open();
</script>
<template>
  <section class="operations">
    <PageHeader
      eyebrow="AI 助手"
      title="Agent 调试"
      :meta="
        config
          ? envName(config.envCode) + ' · 生效版本 ' + config.activeRevision
          : undefined
      "
    >
      <template #actions>
        <ElButton :disabled="busy" @click="run('load')">刷新状态</ElButton>
        <RouterLink class="op-link" to="/ai/config">编辑配置 →</RouterLink>
      </template>
    </PageHeader>
    <div v-if="issue" class="op-error" role="alert">
      {{ issue }}。可刷新状态找回最近的任务。
    </div>
    <section
      v-if="auth.hasPermission('admin:ai:publish')"
      class="panel diagnostic"
    >
      <div class="bar">
        <h2>执行诊断与发布验收</h2>
        <ElButton :loading="tracing" :disabled="!config" @click="diagnose"
          >读取诊断</ElButton
        >
      </div>
      <p v-if="diagnosticError" role="alert">{{ diagnosticError }}</p>
      <small v-else-if="!diagnostics"
        >读取操作将记入审计。可查看近 24 小时的匿名工具轨迹，最多 100
        条。</small
      >
      <template v-else>
        <div class="steps">
          <span>离线规则 · {{ diagnostics.smoke ? "通过" : "未通过" }}</span>
          <span :class="{ warning: !diagnostics.quality.passed }"
            >{{ diagnostics.suite }} ·
            {{ diagnostics.quality.passed ? "验收通过" : "发布阻断" }}</span
          >
        </div>
        <p
          v-for="reason in diagnostics.quality.reasons"
          :key="reason"
          class="warning"
        >
          {{ reason }}
        </p>
        <small v-if="diagnostics.quality.binding"
          >验收绑定值 {{ diagnostics.quality.binding }}</small
        >
        <ElInput
          v-model="traceQuery"
          clearable
          placeholder="按小程序反馈编号或执行状态筛选"
          aria-label="筛选执行记录"
        />
        <section v-if="replay.length" class="replay" aria-label="会话回放">
          <div class="bar">
            <h2>会话回放 · {{ replay.length }} 轮</h2>
            <ElButton text @click="replayId = ''">关闭回放</ElButton>
          </div>
          <small
            >按时间排列，仅展示保留期内的匿名步骤。不会请求模型或重新执行交易。</small
          >
          <ol>
            <li v-for="(turn, n) in replay" :key="turn.traceId">
              <strong
                >第 {{ n + 1 }} 轮 · {{ goals[turn.goal] || turn.goal }} →
                {{ outcomes[turn.outcome] || turn.outcome }}</strong
              >
              <p>
                {{ new Date(turn.at).toLocaleTimeString() }} ·
                {{ turn.elapsed }} ms · {{ turn.cards ?? 0 }} 张卡片 · #{{
                  turn.traceId
                }}
              </p>
              <div class="steps">
                <span
                  v-for="(step, i) in turn.steps"
                  :key="i"
                  :class="{ warning: !step.ok }"
                  >{{ step.name }} · {{ step.ms }} ms ·
                  {{ step.ok ? "完成" : "未通过" }}</span
                >
              </div>
            </li>
          </ol>
        </section>
        <div class="trace-list">
          <p v-if="!matching.length">没有匹配的执行记录</p>
          <details v-for="trace in matching" :key="trace.traceId">
            <summary>
              {{ new Date(trace.at).toLocaleTimeString() }} ·
              {{ goals[trace.goal] || trace.goal }} ·
              {{ outcomes[trace.outcome] || trace.outcome }} ·
              {{ trace.elapsed }} ms · #{{ trace.traceId }}
            </summary>
            <p>配置 v{{ trace.revision }} · 仅回放事件，未调用模型或业务接口</p>
            <ol>
              <li v-for="(step, n) in trace.steps" :key="n">
                {{ step.name }} · {{ step.ok ? "成功" : "未通过" }} ·
                {{ step.ms }} ms
              </li>
            </ol>
            <p v-if="!trace.steps.length">没有工具调用记录</p>
            <ElButton v-if="trace.episode" @click="openReplay(trace.episode)"
              >回放本次会话</ElButton
            >
            <ElButton
              :disabled="busy || running"
              @click="similar(trace.goal, trace.outcome)"
              >载入同类匿名案例</ElButton
            >
          </details>
        </div>
      </template>
    </section>
    <div class="bench">
      <aside class="panel form">
        <label
          >场景库 · {{ cases.length }} 组
          <ElSelect
            filterable
            :model-value="selectedCase"
            :disabled="busy || running"
            placeholder="搜索编号或问题"
            @change="loadCase"
          >
            <ElOption
              v-for="sample in cases"
              :key="sample.id"
              :value="sample.id"
              :label="sample.id + ' ' + sample.turns.join(' → ')"
            /> </ElSelect
        ></label>
        <small v-if="scenario"
          >{{ scenario.fixture }} ·
          {{
            scenario.expected
          }}。仅载入问题，故障与交易断言须在隔离环境验证。</small
        >
        <div class="bar">
          <h2>新建评测</h2>
          <ElButton
            :disabled="busy || running || !!text"
            text
            type="primary"
            @click="suite"
            >载入回归集</ElButton
          >
        </div>
        <small
          >启用文本推理的草稿发布前，请选择草稿或双版本，载入回归集并通过离线检查。</small
        >
        <label
          >版本
          <ElSelect
            v-model="target"
            :disabled="busy || running"
            aria-label="版本"
          >
            <ElOption
              value="ACTIVE"
              :disabled="firstRelease"
              label="当前生效版"
            />
            <ElOption
              value="DRAFT"
              :disabled="!config?.draftId"
              label="已保存草稿"
            />
            <ElOption
              value="BOTH"
              :disabled="firstRelease || !config?.draftId"
              label="双版本对比"
            /> </ElSelect
        ></label>
        <small v-if="firstRelease"
          >首发请保存草稿并运行离线检查。核实免费资格后可单独评测候选。</small
        >
        <small v-else-if="!config?.draftId"
          >保存配置草稿后可对比两个版本。</small
        >
        <details v-else-if="config?.draft">
          <summary>草稿 {{ config.draftId }} · 配置差异</summary>
          <small>{{
            diff.map((v) => v.title).join("、") || "与生效版本相同"
          }}</small>
        </details>
        <label
          >查询城市<ElSelect
            v-model="city"
            :disabled="busy || running"
            aria-label="查询城市"
          >
            <ElOption
              v-for="(name, code) in cities"
              :key="code"
              :value="code"
              :label="name"
            /> </ElSelect
        ></label>
        <label
          >测试问题
          <ElInput
            v-model="text"
            :disabled="busy || running"
            type="textarea"
            :rows="6"
            :placeholder="
              live && chained
                ? '推荐两家餐厅\n第二家的评价如何？'
                : '每行一个独立场景，例如\n两人吃饭，人均 60 元以内，不吃辣\n帮我对比适合聚餐的套餐'
            "
          />
        </label>
        <small
          >每次 1 至 3 题，每题不超过 300 字。请勿输入个人信息或凭据。</small
        >
        <div class="bar">
          <b>真实推理</b
          ><ElSwitch
            v-model="live"
            aria-label="真实推理"
            :disabled="
              (firstRelease && !config?.draftId) ||
              busy ||
              running ||
              !auth.hasPermission('admin:ai:publish')
            "
          />
        </div>
        <div v-if="live" class="bar">
          <b>按行连续追问</b>
          <ElSwitch
            v-model="chained"
            :disabled="busy || running"
            aria-label="按行连续追问"
          />
        </div>
        <small v-if="live && chained"
          >每行是一轮。各版本独立保留上一轮的推荐顺序，失败后清空该列上下文。</small
        >
        <small>{{
          live
            ? "运行 AgentScope，核对公开数据和卡片约束。不会创建订单或写入用户记忆。"
            : "仅解析意图和筛选条件。不请求模型，不验证业务结果。"
        }}</small>
        <ElButton
          type="primary"
          :loading="busy"
          :disabled="
            !editable ||
            !config ||
            (firstRelease && !config.draftId) ||
            !questions.length ||
            running
          "
          @click="run('start')"
          >{{ live ? "预览调用预算" : "运行离线检查" }}</ElButton
        >
        <small v-if="!editable">当前账号没有此模式的运行权限。</small>
      </aside>
      <section class="results" aria-live="polite">
        <div v-if="history.length" class="panel">
          <div class="bar">
            <b>我的历史报告</b><small>最近 30 次 · 保留 30 天</small>
          </div>
          <ElSelect
            :disabled="busy || running"
            :model-value="report?.evaluationId"
            placeholder="查看历史报告"
            aria-label="选择历史评测"
            @change="selectArchive"
          >
            <ElOption
              v-for="row in history"
              :key="row.evaluationId"
              :value="row.evaluationId"
              :disabled="inProgress(row)"
              :label="
                new Date(row.startedAt).toLocaleString() +
                ' · ' +
                (row.live ? '真实' : '离线') +
                ' · ' +
                (labels[row.status] || row.status)
              "
            />
          </ElSelect>
        </div>
        <div v-if="!report" class="panel empty">
          <h2>{{ busy ? "正在读取任务" : "暂无评测结果" }}</h2>
          <p>
            运行后会按问题展示工具调用、证据卡片和耗时。历史报告保留 30 天。
          </p>
        </div>
        <template v-else>
          <header class="panel">
            <div class="bar">
              <h2>
                {{ report.live ? "真实评测" : "离线检查" }} ·
                {{ labels[report.status] || report.status }}
              </h2>
              <ElButton v-if="running" :disabled="busy" @click="run('cancel')"
                >停止评测</ElButton
              >
            </div>
            <p
              v-if="report.mandatory"
              :class="{
                warning:
                  !report.gatePassed || report.lock !== config?.lockVersion,
              }"
            >
              离线规则检查 ·
              {{
                report.lock !== config?.lockVersion
                  ? "配置已变更，请重新检查"
                  : report.gatePassed
                    ? "本次通过"
                    : running
                      ? "检查中"
                      : "未通过，请核对失败项"
              }}
            </p>
            <p>
              {{ cities[report.city] }} ·
              {{ report.chained ? "连续追问" : "独立场景" }} ·
              {{ new Date(report.startedAt).toLocaleString() }} · 已返回
              {{ report.items?.length ?? 0 }} /
              {{ report.count * (report.target === "BOTH" ? 2 : 1) }} 项 ·
              已报告 {{ metrics }} 次模型调用
            </p>
            <div v-if="running && report.target === 'BOTH'" class="steps">
              <ElButton
                v-for="lane in sides"
                :key="lane"
                size="small"
                :disabled="busy || report.stoppedSides?.includes(lane)"
                @click="run('cancel', lane)"
                >{{ report.stoppedSides?.includes(lane) ? "已停止" : "停止"
                }}{{ lane === "ACTIVE" ? "生效版" : "草稿" }}</ElButton
              >
            </div>
            <div class="bar">
              <small>任务 {{ report.evaluationId }}</small>
              <ElSwitch v-model="failuresOnly" active-text="只看异常组" />
            </div>
            <small
              v-if="
                report.status === 'COMPLETED' &&
                failuresOnly &&
                !(report.items || []).some((v) =>
                  ['FAILED', 'NO_EVIDENCE'].includes(v.status),
                )
              "
              >没有异常组。未配置断言的问题只显示解析结果。</small
            >
          </header>
          <div
            v-for="(row, index) in comparisonRows(report)"
            v-show="
              !failuresOnly ||
              row.some(
                (cell) =>
                  cell.item &&
                  ['FAILED', 'NO_EVIDENCE'].includes(cell.item.status),
              )
            "
            :key="index"
            class="pair"
          >
            <article v-for="{ side, item } in row" :key="side" class="panel">
              <div class="bar">
                <b
                  >问题 {{ index + 1 }} ·
                  {{ side === "ACTIVE" ? "生效版" : "草稿" }}
                  {{ item?.revision }}</b
                >
                <span v-if="item" :class="['status', item.status]">{{
                  labels[item.status] || item.status
                }}</span>
              </div>
              <template v-if="item">
                <small
                  >{{
                    item.engine === "RULES"
                      ? "规则检查"
                      : item.engine + " · " + item.model
                  }}
                  · {{ item.checksum }}</small
                >
                <p v-if="item.reference">引用 {{ item.reference }}</p>
                <p>{{ item.caption }}</p>
                <div v-if="item.checks" class="steps">
                  <span
                    v-for="(ok, name) in item.checks"
                    :key="name"
                    :class="ok ? 'VERIFIED' : 'FAILED'"
                    >{{ ok ? "通过" : "失败" }} · {{ name }}</span
                  >
                </div>
                <details v-if="item.allowed?.length || item.trace?.length">
                  <summary>工具明细 · {{ item.trace?.length || 0 }} 次</summary>
                  <small
                    >允许查询
                    {{
                      item.allowed
                        ?.map((name) => tools[name] || name)
                        .join("、")
                    }}</small
                  >
                  <div class="steps">
                    <span v-for="(tool, i) in item.trace" :key="i"
                      >{{ i + 1 }} · {{ tools[tool.name] || tool.name }} ·
                      {{ tool.elapsedMs }} ms ·
                      {{ tool.ok ? "返回" : "异常" }}</span
                    >
                  </div>
                </details>
                <p v-if="item.warnings?.length" class="warning">
                  {{ item.warnings.join(" · ") }}
                </p>
                <small v-if="item.evidence?.length"
                  >依据 {{ item.evidence.join(" · ") }}</small
                >
                <div v-for="(card, i) in item.cards" :key="i" class="evidence">
                  <b>{{ card.title }}</b
                  ><small>{{ card.detail }}</small>
                </div>
                <footer>
                  {{ item.elapsedMs }} ms 总耗时
                  <template v-if="item.firstMs != null">
                    · {{ item.firstMs }} ms 首段</template
                  >
                  · {{ item.requests }} 次调用 ·
                  {{ item.tokens ?? "未知" }} tokens
                </footer>
              </template>
              <p v-else>
                {{
                  report.stoppedSides?.includes(side)
                    ? "此列已停止"
                    : running
                      ? "等待结果…"
                      : "未返回结果"
                }}
              </p>
            </article>
          </div>
        </template>
      </section>
    </div>
  </section>
</template>
<style scoped>
.diagnostic {
  display: grid;
  gap: 12px;
}
.replay {
  border: 1px solid var(--el-border-color);
  border-radius: 12px;
  padding: 16px;
}
.replay ol {
  max-height: 310px;
  overflow: auto;
  padding-left: 18px;
  list-style: none;
}
.replay li {
  border-left: 2px solid var(--el-color-primary-light-5);
  padding: 4px 14px 12px;
}
.replay p {
  margin: 6px 0;
  font-size: 13px;
}
.trace-list {
  max-height: 320px;
  overflow: auto;
}
.trace-list summary {
  cursor: pointer;
  padding: 10px 0;
  font-variant-numeric: tabular-nums;
}
.trace-list details {
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.bench {
  display: grid;
  grid-template-columns: minmax(250px, 310px) minmax(0, 1fr);
  align-items: start;
  gap: 18px;
}
.panel {
  padding: 20px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.form,
.results,
label,
.evidence {
  display: grid;
  gap: 12px;
  min-width: 0;
}
label {
  gap: 6px;
  font-weight: 500;
}
h2 {
  font-size: 16px;
  margin: 0;
}
.bar,
.steps {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.bar {
  justify-content: space-between;
}
.pair {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(280px, 100%), 1fr));
  gap: 12px;
}
small,
footer,
.empty p,
header p {
  color: var(--el-text-color-secondary);
  line-height: 1.6;
  font-size: 13px;
}
.empty {
  text-align: center;
  padding: 76px 20px;
}
.steps span,
.status,
.evidence {
  border-radius: 8px;
  background: var(--el-fill-color-light);
  padding: 5px 9px;
  font-size: 12px;
}
.evidence {
  padding: 12px;
  margin-top: 10px;
  gap: 4px;
  font-size: 14px;
}
details {
  margin-top: 10px;
  line-height: 1.7;
}
summary {
  cursor: pointer;
  color: var(--el-color-primary);
}
.warning {
  color: var(--el-color-warning-dark-2);
}
.PASSED,
.VERIFIED,
.CHECKED {
  color: var(--el-color-success-dark-2);
  background: var(--el-color-success-light-9);
}
.FAILED,
.BLOCKED,
.NO_EVIDENCE {
  color: var(--el-color-danger-dark-2);
  background: var(--el-color-danger-light-9);
}
footer {
  margin-top: 18px;
}
@media (max-width: 840px) {
  .bench {
    grid-template-columns: 1fr;
  }
}
</style>
