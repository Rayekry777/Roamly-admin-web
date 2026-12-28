<script setup lang="ts">
import { cloudDirect } from "@/api/scope";
import { computed, ref } from "vue";
import { ElButton, ElInput, ElSelect, ElOption } from "element-plus";
import { useRoute } from "vue-router";
import PageHeader from "@/components/admin/PageHeader.vue";
import ServiceHealth from "@/components/admin/ServiceHealth.vue";
import { diagnose, getHealth, getLogs } from "@/api/monitor";
import { label, stamp, useSnapshot } from "@/utils/operations";
const route = useRoute();
const previous = useSnapshot(getHealth);
const {
  data: findings,
  busy,
  error,
  refresh: check,
} = useSnapshot(diagnose, 0, false);
const health = computed(() => findings.value || previous.data.value);
const service = ref(
  typeof route.query.service === "string"
    ? route.query.service === "业务入口"
      ? "roamly-gateway"
      : route.query.service
    : "",
);
const traceId = ref(""),
  minutes = ref(10);
const valid = computed(
  () => !traceId.value || /^[A-Za-z0-9._:-]{1,128}$/.test(traceId.value),
);
const {
  data: logs,
  busy: reading,
  error: logError,
  refresh: search,
} = useSnapshot(
  () =>
    getLogs({
      service: service.value || undefined,
      traceId: traceId.value || undefined,
      minutes: minutes.value,
      limit: 100,
    }),
  0,
  false,
);
</script>
<template>
  <section class="operations">
    <PageHeader eyebrow="系统管理" title="在线诊断" meta="只读检查">
      <template #actions
        ><RouterLink to="/monitor" class="op-link">运行健康</RouterLink>
        <ElButton type="primary" :loading="busy" @click="check"
          >一键检查</ElButton
        ></template
      ></PageHeader
    >
    <div class="op-stack">
      <RouterLink
        v-if="route.query.event"
        :to="{ path: '/alerts', query: { event: route.query.event } }"
        class="op-link"
        >← 返回告警 #{{ route.query.event }}</RouterLink
      >
      <p class="op-note">
        仅检查已登记的服务与最近采样，不重启服务、不触发模型请求。日志按北京时间显示。
      </p>
      <p v-if="error || previous.error.value" role="alert" class="op-error">
        {{ error || previous.error.value }}
      </p>
      <div v-if="health" class="op-row">
        <strong
          >{{ findings ? "本次检查" : "最近采样" }} ·
          {{ label(health.status) }}</strong
        ><small>{{ stamp(health.checkedAt) }}</small>
      </div>
      <ServiceHealth v-if="health" :health="health" />
      <section v-if="cloudDirect" class="panel op-stack">
        <h2>日志检索</h2>
        <div class="log-filter">
          <ElSelect
            v-model="service"
            placeholder="选择服务"
            clearable
            aria-label="筛选服务"
            ><ElOption
              v-for="s in health?.services.filter(
                (item) => item.name !== '业务入口',
              )"
              :key="s.name"
              :value="s.name"
              :label="s.name"
          /></ElSelect>
          <ElInput
            v-model.trim="traceId"
            placeholder="Trace ID（可选）"
            maxlength="128"
            aria-label="追踪编号"
          />
          <ElSelect v-model="minutes" aria-label="查询范围"
            ><ElOption
              v-for="n in [5, 10, 30, 60]"
              :key="n"
              :value="n"
              :label="'近 ' + n + ' 分钟'"
          /></ElSelect>
          <ElButton
            :loading="reading"
            :disabled="!valid || !service"
            @click="search"
            >查询日志</ElButton
          >
        </div>
        <p v-if="!valid" class="op-error">追踪编号格式不正确。</p>
        <p v-if="logError" role="alert" class="op-error">{{ logError }}</p>
        <div v-else-if="logs?.length" class="log-lines">
          <article v-for="(line, i) in logs" :key="i">
            <time>{{ stamp(line.time) }}</time> <b>{{ line.service }}</b>
            {{ line.message }}
          </article>
        </div>
        <div v-else class="empty">
          {{
            logs ? "没有匹配的记录" : "选择服务后可查询最近 100 条脱敏日志。"
          }}
        </div>
      </section>
      <p v-else class="op-note">
        单体使用轻量监控。日志保留在运行单体的主机上。
      </p>
    </div>
  </section>
</template>
<style scoped>
.log-filter {
  display: grid;
  grid-template-columns: 1fr 1.3fr 130px auto;
  gap: 10px;
}
.log-lines {
  background: #292635;
  color: white;
  max-height: 480px;
  overflow: auto;
  padding: 16px;
  font: 13px/1.7 monospace;
  border-radius: 8px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.log-lines time {
  color: #b8b3de;
}
.log-lines b {
  color: #b9e8d2;
}
.log-lines article {
  padding: 5px 0;
  border-bottom: 1px solid #ffffff18;
}
@media (max-width: 1024px) {
  .log-filter {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
