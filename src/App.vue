<script setup lang="ts">
import { transitioning } from "@/api/scope";
</script>
<template>
  <RouterView v-if="!transitioning" />
  <main v-else class="loading-session" role="status">正在核对环境和权限…</main>
</template>
<style scoped>
.loading-session {
  min-height: 100vh;
  display: grid;
  place-items: center;
  color: #595472;
  font-size: 15px;
}
</style>
