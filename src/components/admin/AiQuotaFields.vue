<script setup lang="ts">
import { ElSwitch } from "element-plus";
import type { AiConfig, Usage } from "@/api/ai";
const quota = defineModel<AiConfig["quota"]>({ required: true });
const props = defineProps<{
  editable: boolean;
  target: number;
  usage?: Usage;
}>();
function toggle(enabled: boolean | string | number) {
  if (props.editable)
    quota.value = { dailyLimit: enabled ? -1 : 0, reserveTokens: 0 };
}
</script>
<template>
  <section class="usage">
    <h3>文本模型调用</h3>
    <ElSwitch
      :model-value="quota.dailyLimit !== 0"
      :disabled="!editable"
      active-text="开启"
      inactive-text="停用"
      @change="toggle"
    />
    <p>
      免费额度由百炼控制。发布前请在百炼确认已开启免费额度用完即停。此处仅统计当前环境，不推算剩余额度。
    </p>
    <p v-if="!usage || usage.source !== 'LOCAL'" role="status">
      本地统计暂不可用
    </p>
    <template v-else>
      <div class="totals">
        <article>
          今日调用 · 北京时间<strong>{{ usage.todayRequests }} 次</strong
          >{{ usage.todayTokens ?? "未知" }} Token
        </article>
        <article>
          累计调用<strong>{{ usage.requests }} 次</strong
          >{{ usage.tokens ?? "未知" }} Token
        </article>
        <article>
          失败 / 取消<strong
            >{{ usage.failures }} / {{ usage.cancelled }}</strong
          >{{ usage.missing }} 次未返回用量
        </article>
      </div>
      <p v-if="!usage.complete" role="status">
        统计不完整，可能存在待同步事件、离线实例或未返回用量的调用。
      </p>
      <p v-for="row in usage.items" :key="row.role">
        {{ row.role === "PLUS" ? "主模型" : "轻模型" }} · {{ row.model }} ·
        {{ row.requests }} 次 · {{ row.tokens ?? "未知" }} Token · 平均
        {{ row.avgMs }} ms
      </p>
      <p v-for="node in usage.instances" :key="node.instanceId">
        {{ node.instanceId }} · {{ node.reason || "无心跳" }} · 免费资格截止
        {{ node.validUntil || "未知" }} · 待同步 {{ node.pending ?? "未知" }} ·
        丢弃 {{ node.lost ?? "未知" }}
      </p>
    </template>
  </section>
</template>
<style scoped>
.usage {
  line-height: 1.65;
  overflow-wrap: anywhere;
}
.totals {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 12px;
}
article {
  border: 1px solid var(--el-border-color);
  border-radius: 12px;
  padding: 16px;
}
strong {
  display: block;
  font-size: 22px;
}
</style>
