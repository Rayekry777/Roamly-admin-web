<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from "vue";
import {
  ElButton,
  ElMessageBox,
  ElMessage,
  ElTable,
  ElTableColumn,
  ElAlert,
  ElTabs,
  ElTabPane,
} from "element-plus";
import { http, errorMessage } from "@/api/client";
import { envName } from "@/api/scope";
import { useAuthStore } from "@/stores/auth";

type Inventory = {
  total: number;
  volume: number;
  verified: number;
  pending: number;
  findings: number;
  lastCheck: string | null;
};
type Row = {
  ref: string;
  category: string;
  bytes: number;
  status: string;
  verdict: string;
  businessId?: string;
  checkedAt?: string;
  state?: string;
};
const root = "/v1/admin/storage/";
const auth = useAuthStore();
const tabs = [
  "存储概览",
  "文件管理",
  "数据巡检",
  "异常复核",
  "清理与复查",
  "操作审计",
];
const labels: Record<string, string> = {
  PROBE_RETRY: "探针清理待复核",
  PROTECTED: "受保护",
  RETRY: "等待回收",
  REVIEW: "需人工复核",
  CLOSED: "已关闭",
  OK: "已核验",
  UNCHECKED: "未核验",
  INVALID: "路径异常",
  UNVERIFIED: "读取未确认",
  MISMATCH: "类型或大小不符",
  BOUND: "已绑定",
  TEMPORARY: "临时",
  DELETED: "已标记删除",
};
const summary = ref<Inventory>();
type Bucket = {
  scanned: number;
  truncated: boolean;
  protectedCount: number;
  unmatched: number;
  samples: string[];
};
const bucket = ref<Bucket>();
const probeResult = ref("");
async function inspectObjects() {
  const current = generation;
  busy.value = true;
  bucket.value = undefined;
  error.value = "";
  try {
    const result: Bucket = await http.get(root + "inventory");
    if (current === generation) bucket.value = result;
  } catch (e) {
    if (current === generation) error.value = errorMessage(e);
  } finally {
    if (current === generation) busy.value = false;
  }
}
async function probe() {
  const current = generation;
  try {
    await ElMessageBox.confirm(
      envName() +
        " · 在探针专用目录创建随机文件，校验回读内容后仅删除本次探针。不会更改业务文件。",
      "确认测试存储读写",
      { confirmButtonText: "开始检查", cancelButtonText: "返回" },
    );
    if (current !== generation) return;
    busy.value = true;
    probeResult.value = "";
    const id: string = await http.post(root + "actions/preview", {
      ref: "ISOLATED_PROBE",
      reason: "管理员发起隔离读写核验",
    });
    if (current !== generation) return;
    const result: string = await http.post(root + "actions/confirm", { id });
    if (current === generation)
      probeResult.value =
        result === "OK" ? "写入、回读与清理成功" : labels[result] || result;
  } catch (e) {
    if (current === generation && e !== "cancel" && e !== "close")
      error.value = errorMessage(e);
  } finally {
    if (current === generation) busy.value = false;
  }
}
const active = ref("存储概览");
const rows = ref<Row[]>([]);
const attachments = ref<Row[]>([]);
const supportError = ref(false);
const hasMore = ref(false);
const error = ref("");
const busy = ref(false);
let generation = 0;
async function refresh(more = false) {
  const current = ++generation;
  busy.value = true;
  error.value = "";
  if (!more) {
    rows.value = [];
    attachments.value = [];
    supportError.value = false;
    hasMore.value = false;
  }
  const tab = active.value;
  try {
    const overview: Inventory = await http.get(root + "summary");
    if (current !== generation) return;
    summary.value = overview;
    if (tab === tabs[4] || tab === tabs[0]) {
      try {
        const records: Row[] = await http.get(root + "attachments");
        if (current !== generation) return;
        attachments.value = records;
      } catch {
        if (current !== generation) return;
        supportError.value = true;
      }
    }
    if (tab === tabs[0] || tab === tabs[5]) return;
    const endpoint =
      tab === tabs[4] ? "jobs" : tab === tabs[1] ? "files" : "findings";
    const data: Row[] = await http.get(root + endpoint, {
      params: { cursor: more ? rows.value.at(-1)?.ref : "" },
    });
    if (current === generation) {
      rows.value = more ? [...rows.value, ...data] : data;
      hasMore.value = data.length === 50;
    }
  } catch (e) {
    if (current === generation) error.value = errorMessage(e);
  } finally {
    if (current === generation) busy.value = false;
  }
}
async function scan() {
  busy.value = true;
  try {
    const count: number = await http.post(root + "scans", {});
    ElMessage.success("本次核验 " + count + " 项");
    await refresh();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
async function review(row: Row) {
  const current = generation;
  try {
    const { value } = await ElMessageBox.prompt(
      "复查 " + row.ref + " 的原因",
      "核对文件",
      { inputPattern: /^.{1,150}$/, inputErrorMessage: "请输入 1 至 150 字" },
    );
    if (current !== generation) return;
    const id: string = await http.post(root + "actions/preview", {
      ref: row.ref,
      reason: value,
    });
    if (current !== generation) return;
    await ElMessageBox.confirm(
      envName() +
        " · " +
        row.ref +
        "。重新读取文件并更新核验结果，保留原文件。凭证 5 分钟有效。",
      "确认复查",
    );
    if (current !== generation) return;
    const verdict: string = await http.post(root + "actions/confirm", { id });
    if (current !== generation) return;
    ElMessage.info(labels[verdict] || verdict);
    await refresh();
  } catch (e) {
    if (current === generation && e !== "cancel" && e !== "close")
      error.value = errorMessage(e);
  }
}
onMounted(() => refresh());
onBeforeUnmount(() => {
  generation++;
});
</script>
<template>
  <section class="inventory">
    <header>
      <div>
        <small>{{ envName() }} / 资源管理</small>
        <h2>存储中心</h2>
      </div>
      <el-button :loading="busy" @click="refresh()">刷新</el-button>
    </header>
    <el-tabs v-model="active" @tab-change="refresh()"
      ><el-tab-pane v-for="tab in tabs" :key="tab" :label="tab" :name="tab"
    /></el-tabs>
    <el-alert v-if="error" type="error" :title="error" :closable="false" />
    <template v-else-if="summary">
      <div class="metrics">
        <article
          v-for="[key, value] in [
            ['在册文件', summary.total],
            ['登记容量', (summary.volume / 1048576).toFixed(2) + ' MB'],
            ['已核验', summary.verified],
            ['未核验', summary.pending],
            ['待复核', summary.findings],
          ]"
          :key="String(key)"
        >
          <small>{{ key }}</small
          ><strong>{{ value }}</strong>
        </article>
      </div>
      <p>最近核验 {{ summary.lastCheck || "尚未巡检" }}</p>
      <article
        v-if="active === tabs[2] && auth.hasPermission('admin:storage:manage')"
        class="diagnose"
      >
        <h3>存储诊断</h3>
        <p>
          清点只核对当前存储与本服务台账。未匹配对象可能是共享图片或其他服务的文件，禁止直接删除。
        </p>
        <el-button :disabled="busy" @click="inspectObjects"
          >清点存储对象</el-button
        >
        <el-button :disabled="busy" @click="probe">检查隔离读写</el-button>
        <p v-if="probeResult">{{ probeResult }}</p>
        <template v-if="bucket">
          <p>
            已清点 {{ bucket.scanned }} 个 · 分区保护
            {{ bucket.protectedCount }} 个 · 未匹配 {{ bucket.unmatched }} 个{{
              bucket.truncated ? " · 已达到单次清点上限" : ""
            }}
          </p>
          <details v-if="bucket.samples.length">
            <summary>查看未匹配对象指纹（最多 20 个）</summary>
            <p>{{ bucket.samples.join(" · ") }}</p>
          </details>
        </template>
      </article>
      <el-alert
        v-if="supportError"
        type="warning"
        :closable="false"
        title="客服台账暂时无法读取，回收状态未知"
      />
      <section v-if="active === tabs[4]">
        <h3>客服附件回收</h3>
        <p>
          列出最近 50
          条记录，待回收项优先。只回收未绑定的到期或已撤销上传，连续失败 5
          次后转人工复核。
        </p>
        <el-table
          v-if="!supportError"
          :data="attachments"
          empty-text="没有客服附件"
        >
          <el-table-column prop="ref" label="附件编号" />
          <el-table-column prop="businessId" label="工单编号" />
          <el-table-column label="回收状态"
            ><template #default="{ row }">{{
              labels[row.state]
            }}</template></el-table-column
          >
          <el-table-column prop="attempts" label="已尝试" />
          <el-table-column prop="retryAt" label="调度时间" min-width="165" />
        </el-table>
        <h3>手动复查记录</h3>
      </section>
      <p v-if="active === tabs[0]">
        统计当前环境的媒体台账。微服务客服附件由工单服务单独管理。单个文件未能读取时，请在异常复核中重新检查。<router-link
          to="/monitor"
          >查看运行健康</router-link
        >
      </p>
      <router-link v-else-if="active === tabs[5]" to="/audit-logs"
        >查看平台操作审计（STORAGE_RECHECK）</router-link
      >
      <template v-else>
        <p v-if="active === tabs[2]">
          自动巡检按上次核验时间轮转，每批最多 10 项。<el-button
            v-if="auth.hasPermission('admin:storage:manage')"
            :disabled="busy"
            @click="scan"
            >立即巡检下一批</el-button
          >
        </p>
        <el-table
          :data="rows"
          :empty-text="
            busy ? '正在读取' : summary.lastCheck ? '暂无记录' : '尚未巡检'
          "
        >
          <el-table-column prop="ref" label="文件编号" />
          <template v-if="active !== tabs[4]"
            ><el-table-column prop="category" label="用途" /><el-table-column
              prop="businessId"
              label="业务编号"
            />
            <el-table-column label="状态"
              ><template #default="{ row }">{{
                labels[row.status] || row.status
              }}</template></el-table-column
            >
            <el-table-column prop="bytes" label="字节数" />
            <el-table-column
              prop="checkedAt"
              label="最近检查"
              min-width="155"
            />
          </template>
          <template v-else
            ><el-table-column
              prop="id"
              label="任务编号"
              min-width="190" /><el-table-column
              prop="finishedAt"
              label="完成时间"
          /></template>
          <el-table-column label="核验结果"
            ><template #default="{ row }">{{
              labels[row.verdict || row.state]
            }}</template></el-table-column
          >
          <el-table-column
            v-if="
              active !== tabs[4] && auth.hasPermission('admin:storage:manage')
            "
            label="操作"
            ><template #default="{ row }"
              ><el-button
                v-if="row.status !== 'DELETED'"
                link
                type="primary"
                @click="review(row)"
                >复查</el-button
              ></template
            ></el-table-column
          >
        </el-table>
        <el-button
          v-if="active !== tabs[4] && hasMore"
          :disabled="busy"
          @click="refresh(true)"
          >加载更多</el-button
        >
      </template>
    </template>
  </section>
</template>
<style scoped>
.diagnose {
  background: var(--el-bg-color);
  padding: 16px;
  margin-bottom: 14px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 12px;
  overflow-wrap: anywhere;
}
.diagnose summary {
  cursor: pointer;
  color: var(--el-color-primary);
}
.inventory {
  padding: 20px;
  background: white;
  border-radius: 14px;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
h2 {
  margin: 6px 0 12px;
}
.metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: 12px;
}
article {
  background: #f5f7fc;
  border-radius: 10px;
  padding: 18px;
}
small,
p {
  color: #606b83;
  line-height: 2;
}
strong {
  display: block;
  font-size: 22px;
  font-variant-numeric: tabular-nums;
}
</style>
