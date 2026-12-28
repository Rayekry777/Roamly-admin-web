<script setup lang="ts">
import { computed } from "vue";
import { ElButton } from "element-plus";
import PageHeader from "@/components/admin/PageHeader.vue";
import StatusTag from "@/components/admin/StatusTag.vue";
import ServiceHealth from "@/components/admin/ServiceHealth.vue";
import {
  getHealth,
  getMetrics,
  getAlerts,
  groupMetrics,
  metricDisplay,
  metricName,
  type Metric,
} from "@/api/monitor";
import { cloudDirect, envName } from "@/api/scope";
import { label, stamp, tone, useSnapshot } from "@/utils/operations";
import { useAuthStore } from "@/stores/auth";
const auth = useAuthStore();

const { data: health, busy, error, refresh } = useSnapshot(getHealth, 15);
const { data: alerts, refresh: reloadAlerts } = useSnapshot(getAlerts, 30);
const {
  data: measurements,
  error: metricsError,
  refresh: reloadMetrics,
} = useSnapshot(getMetrics, auth.offline ? 0 : 15, !auth.offline);
const grouped = computed(() =>
  groupMetrics(
    measurements.value?.length
      ? measurements.value
      : health.value?.metrics || [],
  ),
);
const metrics = computed(() =>
  grouped.value.latest.map((m) => ({ ...m, formatted: metricDisplay(m) })),
);
const ongoing = computed(
  () => alerts.value?.filter((a) => a.status !== "RESOLVED") || [],
);
function series(m: Metric) {
  const values = grouped.value.history.get(m.name) || [];
  if (values.length < 2) return "";
  const min = Math.min(...values),
    max = Math.max(...values);
  return values
    .map((v, i) =>
      [
        Math.round((i * 160) / (values.length - 1)),
        max === min ? 19 : 36 - Math.round((32 * (v - min)) / (max - min)),
      ].join(","),
    )
    .join(" ");
}
function reload() {
  void refresh();
  void reloadAlerts();
  if (!auth.offline) void reloadMetrics();
}
</script>
<template>
  <section class="operations">
    <PageHeader
      eyebrow="系统管理"
      title="运行健康"
      :meta="envName(auth.environment) + ' · 每 15 秒刷新'"
    >
      <template #actions
        ><RouterLink class="op-link" to="/containers">容器监控</RouterLink
        ><RouterLink v-if="cloudDirect" class="op-link" to="/nacos"
          >Nacos 配置</RouterLink
        >
        <ElButton :loading="busy" @click="reload">刷新数据</ElButton
        ><RouterLink
          v-if="auth.hasPermission('admin:diagnostic:read')"
          class="op-link"
          to="/diagnostics"
          >在线诊断 →</RouterLink
        ></template
      ></PageHeader
    >
    <p v-if="error || metricsError" role="alert" class="op-error">
      {{ error || metricsError }}。已有采样可能过期。
    </p>
    <div class="op-stack">
      <div class="panel op-row">
        <div class="op-actions">
          <h2>环境状态</h2>
          <StatusTag
            :label="error ? '未更新' : label(health?.status)"
            :tone="error ? 'warning' : tone(health?.status)"
          />
          <small>{{ busy ? "读取中…" : stamp(health?.checkedAt) }}</small>
        </div>
        <RouterLink to="/alerts" class="op-link"
          >未恢复告警 {{ alerts ? ongoing.length : "—" }} →</RouterLink
        >
      </div>
      <section class="op-tiles">
        <article v-for="m in metrics" :key="m.name" class="panel metric-tile">
          <strong :title="m.name">{{ metricName(m.name) }}</strong>
          <h2>
            {{ m.formatted.text }}
            <small>{{ m.formatted.unit }}</small>
          </h2>
          <svg
            v-if="series(m)"
            viewBox="0 0 160 40"
            role="img"
            :aria-label="metricName(m.name) + ' 近一小时趋势'"
          >
            <polyline
              :points="series(m)"
              fill="none"
              stroke="#7465db"
              stroke-width="2.5"
              stroke-linejoin="round"
            />
          </svg>
          <small>{{ stamp(m.checkedAt || health?.checkedAt) }}</small>
        </article>
      </section>
      <p v-if="!metrics.length && !busy" class="op-note">
        暂无指标采样。请检查采集器及环境连接。
      </p>
      <div class="panel op-row">
        <p class="op-muted">
          下方为应用探测与指标采集目标。Roamly
          容器的运行状态、资源和端口请查看容器监控。
        </p>
        <RouterLink class="op-link" to="/containers">查看容器 →</RouterLink>
      </div>
      <ServiceHealth
        v-if="health"
        :health="health"
        :diagnostics="auth.hasPermission('admin:diagnostic:read')"
      />
      <div class="panel">
        <h2>近期未恢复告警</h2>
        <RouterLink
          v-for="a in ongoing.slice(0, 5)"
          :key="a.id"
          class="line-card incident"
          :to="{ path: '/alerts', query: { event: a.id } }"
          ><StatusTag
            :label="label(a.severity)"
            :tone="tone(a.severity)"
          /><b>{{ a.title }}</b
          ><time>{{ stamp(a.createdAt) }}</time></RouterLink
        >
        <p v-if="!ongoing.length" class="empty">
          {{ alerts ? "暂无未恢复告警" : "暂未获取告警" }}
        </p>
      </div>
    </div>
  </section>
</template>
<style scoped>
.metric-tile {
  display: grid;
  gap: 12px;
}
.metric-tile svg {
  max-height: 40px;
  width: 100%;
}
.metric-tile h2 {
  font-size: 25px;
}
.incident {
  grid-template-columns: auto 1fr auto;
}
</style>
