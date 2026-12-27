<script setup lang="ts">
import { ElTag } from "element-plus";

withDefaults(
  defineProps<{
    label: string;
    tone?: "success" | "warning" | "danger" | "info" | "neutral";
  }>(),
  { tone: "neutral" },
);
</script>

<template>
  <ElTag :type="tone === 'neutral' ? undefined : tone" effect="light">
    <span class="status-dot" aria-hidden="true" />{{ label }}
  </ElTag>
</template>
<style scoped>
.status-dot {
  display: inline-block;
  vertical-align: middle;
  width: 6px;
  height: 6px;
  background: currentColor;
  border-radius: 50%;
  margin-right: 6px;
}
</style>
