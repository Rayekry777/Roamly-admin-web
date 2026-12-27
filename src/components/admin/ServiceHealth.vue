<script setup lang="ts">
import { label, tone, stamp } from "@/utils/operations";
import type { Health } from "@/api/monitor";
import StatusTag from "./StatusTag.vue";
defineProps<{ health: Health; diagnostics?: boolean }>();
</script>
<template>
  <section class="panel">
    <div class="op-row">
      <h2>检查结果</h2>
      <span class="op-muted"
        >采集于 {{ stamp(health.checkedAt) }} · 北京时间</span
      >
    </div>
    <div v-for="s in health.services" :key="s.name" class="service-row">
      <strong>{{ s.name }}</strong>
      <StatusTag :label="label(s.status)" :tone="tone(s.status)" />
      <span>{{ s.latencyMs == null ? "暂无耗时" : s.latencyMs + " ms" }}</span>
      <span class="op-muted">{{ s.detail || "—" }}</span>
      <RouterLink
        v-if="diagnostics"
        class="op-link"
        :to="{ path: '/diagnostics', query: { service: s.name } }"
        >诊断 →</RouterLink
      >
    </div>
    <p v-if="!health.services?.length" class="empty">暂无服务采集结果</p>
  </section>
</template>
<style scoped>
.service-row {
  display: grid;
  grid-template-columns: minmax(115px, 1fr) auto 80px minmax(140px, 2fr) auto;
  align-items: center;
  gap: 14px;
  padding: 15px 0;
  border-bottom: 1px solid var(--roamly-border);
}
.service-row:last-child {
  border: 0;
}
@media (max-width: 980px) {
  .service-row {
    grid-template-columns: 1fr auto;
  }
  .service-row .op-muted {
    grid-column: 1/-1;
  }
}
</style>
