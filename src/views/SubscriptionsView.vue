<script setup lang="ts">
import { ref, onMounted, computed } from "vue";
import {
  ElButton,
  ElMessageBox,
  ElMessage,
  ElTable,
  ElTableColumn,
  ElTag,
  ElAlert,
} from "element-plus";
import { http, errorMessage } from "@/api/client";
import { envName } from "@/api/scope";

type Channel = {
  topic: string;
  title: string;
  fields: string;
  template: string;
  enabled: boolean;
  synced: string;
  waiting: number;
  sent: number;
  errors: number;
};
type RecordItem = {
  time: string;
  topic: string;
  outcome: string;
  code: number | null;
  actor: string;
};
type Board = {
  environment: string;
  channels: Channel[];
  records: RecordItem[];
};
const board = ref<Board>(),
  busy = ref(""),
  error = ref(""),
  checks = ref<Record<string, boolean>>({});
const api = "/v1/admin/subscriptions";
const labels: Record<string, string> = {
  PAY: "待支付",
  ORDER: "订单状态",
  REFUND: "退款进度",
  VOUCHER: "券到期",
  SUPPORT: "客服回复",
  ALL: "全部主题",
};
const events: Record<string, string> = {
  SYNC: "模板已同步",
  SYNC_FAILED: "模板同步失败",
  CHECK: "业务查询通过",
  CHECK_FAILED: "业务查询异常",
  ENABLE: "已启用",
  DISABLE: "已停用",
  WAITING: "等待触发",
  REJECT: "用户拒绝",
  BAN: "权限关闭",
  FILTER: "微信过滤",
  REVOKED: "已撤销",
  SENDING: "发送中",
  SENT: "微信已受理",
  UNKNOWN: "结果未知，禁止重发",
  FAILED: "微信拒绝发送",
  POLL_FAILED: "业务轮询异常",
};
const versions: Record<string, string> = {
  developer: "开发版",
  trial: "体验版",
  formal: "正式版",
  disabled: "未配置",
};
const rows = computed(() => board.value?.channels ?? []);
const total = (field: "waiting" | "sent" | "errors") =>
  rows.value.reduce((s, c) => s + c[field], 0);
async function run(action: string, c?: Channel) {
  if (busy.value) return;
  busy.value = action;
  error.value = "";
  try {
    if (action === "sync" || c) {
      await ElMessageBox.confirm(
        c
          ? c.enabled
            ? "停用后将撤销本主题所有待发送提醒。重新启用需要用户再次订阅。"
            : "启用后，用户主动订阅且发生对应业务事件时，将发送一次微信通知。"
          : "仅同步账号已选模板。模板被移除或字段变化时，会停用对应主题并撤销待发送提醒。",
        envName() +
          " · " +
          (c ? (c.enabled ? "停用" : "启用") + c.title : "同步微信模板"),
        {
          confirmButtonText: "确认",
          cancelButtonText: "返回",
          type: "warning",
        },
      );
    }
    if (action === "check") {
      checks.value = await http.post(api + "/check", {});
      if (Object.values(checks.value).includes(false))
        error.value = "部分业务服务查询失败，请查看下表。";
      else ElMessage.success("五类业务查询通过，未发送微信消息");
    }
    board.value = c
      ? await http.put(api, {
          topic: c.topic,
          template: c.template,
          enabled: !c.enabled,
        })
      : action === "sync"
        ? await http.post(api + "/sync", {})
        : await http.get(api);
    if (c || action === "sync") ElMessage.success("配置已更新");
  } catch (e) {
    if (e !== "cancel" && e !== "close") error.value = errorMessage(e);
  } finally {
    busy.value = "";
  }
}
onMounted(() => void run("load"));
</script>
<template>
  <section class="subscriptions">
    <header>
      <div>
        <small
          >{{ envName() }} ·
          {{ versions[board?.environment || "disabled"] }}</small
        >
        <h2>微信订阅</h2>
      </div>
      <div class="actions">
        <el-button :disabled="!!busy" @click="run('load')">刷新</el-button>
        <el-button
          :disabled="!!busy"
          :loading="busy === 'check'"
          @click="run('check')"
          >检查业务链路</el-button
        >
        <el-button
          type="primary"
          :disabled="!!busy"
          :loading="busy === 'sync'"
          @click="run('sync')"
          >同步微信模板</el-button
        >
      </div>
    </header>
    <el-alert
      v-if="error"
      type="error"
      :title="error"
      :closable="false"
      show-icon
    />
    <div class="numbers">
      <article>
        已启用主题<strong
          >{{ rows.filter((r) => r.enabled).length }} / 5</strong
        >
      </article>
      <article>
        等待触发<strong>{{ total("waiting") }}</strong>
      </article>
      <article>
        微信已受理<strong>{{ total("sent") }}</strong>
      </article>
      <article>
        异常或待确认<strong>{{ total("errors") }}</strong>
      </article>
    </div>
    <article>
      <h3>一次性订阅</h3>
      <p>
        每次授权仅用于一条提醒。链路检查只读查询业务服务，微信受理不代表用户已读。
      </p>
      <el-table :data="rows" empty-text="尚无配置，请先同步微信模板">
        <el-table-column label="提醒场景" min-width="165"
          ><template #default="{ row }"
            ><b>{{ labels[row.topic] }}</b
            ><small>{{ row.title }}</small></template
          ></el-table-column
        >
        <el-table-column label="模板字段 · 上次同步" min-width="245"
          ><template #default="{ row }"
            ><span>{{ row.fields.split(",").join(" · ") }}</span
            ><small>{{ row.synced }}</small></template
          ></el-table-column
        >
        <el-table-column label="业务查询" width="112"
          ><template #default="{ row }"
            ><el-tag
              :type="
                checks[row.topic] === undefined
                  ? 'info'
                  : checks[row.topic]
                    ? 'success'
                    : 'danger'
              "
              >{{
                checks[row.topic] === undefined
                  ? "待检查"
                  : checks[row.topic]
                    ? "通过"
                    : "异常"
              }}</el-tag
            ></template
          ></el-table-column
        >
        <el-table-column prop="waiting" label="待发" width="72" />
        <el-table-column prop="sent" label="受理" width="72" />
        <el-table-column prop="errors" label="待查" width="72" />
        <el-table-column label="状态" width="100"
          ><template #default="{ row }">{{
            row.enabled ? "已启用" : row.template ? "已停用" : "模板缺失"
          }}</template></el-table-column
        >
        <el-table-column label="操作" fixed="right" width="76"
          ><template #default="{ row }"
            ><el-button
              link
              :type="row.enabled ? 'danger' : 'primary'"
              :disabled="!!busy || !row.template"
              @click="run('change', row)"
              >{{ row.enabled ? "停用" : "启用" }}</el-button
            ></template
          ></el-table-column
        >
      </el-table>
    </article>
    <article>
      <h3>最近记录</h3>
      <p>仅显示最近 50 条配置、授权与发送结果。未知结果不会自动重发。</p>
      <el-table :data="board?.records ?? []" empty-text="暂无记录">
        <el-table-column label="时间" prop="time" min-width="172" />
        <el-table-column label="主题"
          ><template #default="{ row }">{{
            labels[row.topic]
          }}</template></el-table-column
        >
        <el-table-column label="操作或结果" min-width="166"
          ><template #default="{ row }">{{
            events[row.outcome] || row.outcome
          }}</template></el-table-column
        >
        <el-table-column label="微信返回码"
          ><template #default="{ row }">{{
            row.code === -999 ? "未收到响应" : (row.code ?? "—")
          }}</template></el-table-column
        >
        <el-table-column label="管理员 ID" min-width="170"
          ><template #default="{ row }">{{
            row.actor || "—"
          }}</template></el-table-column
        >
      </el-table>
    </article>
  </section>
</template>
<style scoped>
.subscriptions {
  display: grid;
  gap: 16px;
  grid-template-columns: minmax(0, 1fr);
}
header,
.actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
  row-gap: 10px;
}
h2,
h3 {
  margin: 4px 0;
}
h3 {
  font-size: 16px;
}
p,
small {
  display: block;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  margin: 4px 0 12px;
}
small {
  margin: 4px 0;
}
article {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 14px;
  padding: 18px;
  background: var(--el-bg-color);
  min-width: 0;
}
.numbers {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
strong {
  display: block;
  font-size: 26px;
  color: var(--el-text-color-primary);
  margin-top: 8px;
  font-variant-numeric: tabular-nums;
}
@media (max-width: 800px) {
  .numbers {
    grid-template-columns: repeat(2, 1fr);
  }
}
</style>
