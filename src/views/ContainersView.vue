<script setup lang="ts">
import { computed, ref } from "vue";
import {
  ElButton,
  ElTable,
  ElTableColumn,
  ElTag,
  ElInput,
  ElSelect,
  ElOption,
  ElAlert,
} from "element-plus";
import { Search, Refresh } from "@element-plus/icons-vue";
import PageHeader from "@/components/admin/PageHeader.vue";
import {
  readFleet,
  attention,
  retired,
  healthLabels,
  stateLabels,
  group,
  type Host,
} from "@/api/infrastructure";
import { cloudDirect } from "@/api/scope";
import { stamp, useSnapshot } from "@/utils/operations";

const { data, busy, error, refresh } = useSnapshot(readFleet, 15);
const machine = ref(""),
  query = ref(""),
  category = ref(""),
  status = ref("");
const profileKey = (h: Host) => (h.local ? "mono:" : "cloud:") + h.host;
const profileName = (h: Host) => (h.local ? "单体依赖" : "微服务");
const all = computed(
  () =>
    data.value?.flatMap((h) =>
      h.online
        ? h.rows.map((r) => ({
            ...r,
            host: h.host,
            profile: profileKey(h),
            label: profileName(h),
            rowKey: profileKey(h) + ":" + r.id,
            category: group(r),
          }))
        : [],
    ) ?? [],
);
const options = computed(() =>
  Array.from(new Set(all.value.map((r) => r.category))),
);
const issues = computed(() => all.value.filter(attention));
const filtered = computed(() => {
  const term = query.value.toLowerCase().trim();
  return all.value
    .filter(
      (r) =>
        (!machine.value || r.profile === machine.value) &&
        (!category.value || category.value === r.category) &&
        (!status.value ||
          (status.value === "attention"
            ? attention(r)
            : status.value === "none"
              ? r.health === "none"
              : r.state === status.value)) &&
        [
          r.name,
          r.service,
          r.project,
          r.id,
          r.host,
          r.label,
          r.category,
          ...r.ports,
        ].some((s) => s.toLowerCase().includes(term)),
    )
    .sort(
      (a, b) =>
        Number(attention(b)) - Number(attention(a)) ||
        a.name.localeCompare(b.name),
    );
});
function reset() {
  machine.value = "";
  category.value = "";
  query.value = "";
  status.value = "";
}
</script>
<template>
  <section class="operations">
    <PageHeader
      eyebrow="系统管理"
      title="容器监控"
      meta="Roamly 专属 · Docker 清单 · 每 15 秒刷新"
    >
      <template #actions>
        <RouterLink class="op-link" to="/monitor">运行健康</RouterLink>
        <RouterLink v-if="cloudDirect" class="op-link" to="/nacos"
          >Nacos 配置 →</RouterLink
        >
        <ElButton :icon="Refresh" :loading="busy" @click="refresh"
          >刷新</ElButton
        >
      </template>
    </PageHeader>
    <div class="op-stack">
      <ElAlert
        v-if="error"
        :title="error + '。已有采样可能过期。'"
        type="error"
        :closable="false"
      />
      <ElAlert
        v-if="data && !data.length"
        type="info"
        title="本机配置未启用单体采集"
        :closable="false"
      />
      <div class="machines">
        <button
          class="machine total"
          :class="{ chosen: !machine }"
          @click="reset"
        >
          <b>全部环境</b
          ><strong>{{ data ? all.length : "—" }} <small>条记录</small></strong>
          <span
            >{{ data?.filter((h) => h.online).length ?? 0 }} /
            {{ data?.length ?? "—" }} 个环境采集成功</span
          >
        </button>
        <button
          v-for="h in data"
          :key="profileKey(h)"
          class="machine"
          :class="{ chosen: machine === profileKey(h) }"
          @click="machine = machine === profileKey(h) ? '' : profileKey(h)"
        >
          <b
            >{{ h.host }}
            <ElTag size="small" :type="h.online ? 'success' : 'danger'">{{
              profileName(h) + (h.online ? "" : " · 主机失联")
            }}</ElTag></b
          >
          <strong
            >{{
              h.online
                ? h.rows.filter((r) => r.state === "running").length
                : "—"
            }}
            <small
              >/
              {{ h.online ? h.rows.filter((r) => !retired(r)).length : "—" }}
              运行中</small
            ></strong
          >
          <span>{{
            h.online
              ? h.stats
                ? "更新于 " + stamp(h.checkedAt ?? undefined)
                : "资源采样不完整"
              : h.checkedAt
                ? "上次成功 " + stamp(h.checkedAt ?? undefined)
                : "请检查虚拟机、SSH 和 Docker"
          }}</span>
        </button>
      </div>
      <ElAlert v-if="issues.length" type="warning" show-icon :closable="false">
        <template #title
          >{{ issues.length }} 个容器需要留意 ·
          {{
            issues
              .slice(0, 3)
              .map(
                (r) =>
                  r.name +
                  "（" +
                  (r.service === "roamly-quota"
                    ? "退役组件异常"
                    : r.state === "running"
                      ? healthLabels[r.health]
                      : stateLabels[r.state] || r.state) +
                  "）",
              )
              .join("、")
          }}
          <ElButton
            link
            type="primary"
            @click="
              reset();
              status = 'attention';
            "
            >查看列表</ElButton
          >
        </template>
      </ElAlert>
      <div class="panel inventory-panel">
        <div class="filters">
          <ElInput
            v-model="query"
            clearable
            :prefix-icon="Search"
            placeholder="搜索名称、容器 ID、主机或端口"
            aria-label="搜索容器"
          />
          <ElSelect
            v-model="category"
            clearable
            placeholder="全部组件"
            aria-label="组件类别"
          >
            <ElOption v-for="v in options" :key="v" :label="v" :value="v" />
          </ElSelect>
          <ElSelect
            v-model="status"
            clearable
            placeholder="全部状态"
            aria-label="容器状态"
          >
            <ElOption label="需要留意" value="attention" /><ElOption
              label="未配置健康检查"
              value="none"
            />
            <ElOption
              v-for="(v, k) in stateLabels"
              :key="k"
              :label="v"
              :value="k"
            />
          </ElSelect>
          <ElButton text @click="reset">重置</ElButton>
          <span class="count">{{ filtered.length }} / {{ all.length }} 个</span>
        </div>
        <ElTable
          :data="filtered"
          row-key="rowKey"
          :empty-text="
            busy
              ? '正在从 Docker 读取…'
              : !data?.some((h) => h.online)
                ? '主机采集不可用'
                : '没有符合条件的容器'
          "
        >
          <ElTableColumn type="expand" width="42">
            <template #default="{ row }"
              ><div class="detail">
                <span>容器 ID {{ row.id }}</span
                ><span>Compose 项目 {{ row.project || "未标注" }}</span>
                <span>上次启动 {{ stamp(row.started) }}</span>
                <span v-if="row.state === 'exited'"
                  >退出时间 {{ stamp(row.finished) }} · 退出码
                  {{ row.exitCode }}</span
                >
                <span
                  >宿主机端口映射 {{ row.ports.join("，") || "未发布" }}</span
                >
                <span v-if="row.category === '历史组件'"
                  >旧共享配额组件已退出，当前架构不依赖它。</span
                >
              </div></template
            >
          </ElTableColumn>
          <ElTableColumn label="容器 / 主机" min-width="295">
            <template #default="{ row }"
              ><b>{{ row.name }}</b
              ><small class="sub"
                >{{ row.host }} · {{ row.label }} · {{ row.category }}</small
              ></template
            >
          </ElTableColumn>
          <ElTableColumn label="运行状态" width="96"
            ><template #default="{ row }"
              ><ElTag
                :type="
                  row.category === '历史组件'
                    ? 'info'
                    : attention(row)
                      ? 'warning'
                      : 'success'
                "
                size="small"
                >{{
                  row.category === "历史组件"
                    ? "已退役"
                    : stateLabels[row.state] || row.state
                }}</ElTag
              ></template
            ></ElTableColumn
          >
          <ElTableColumn label="健康检查" width="106"
            ><template #default="{ row }"
              ><span :class="{ danger: row.health === 'unhealthy' }">{{
                row.state === "running"
                  ? healthLabels[row.health] || row.health
                  : "—"
              }}</span></template
            ></ElTableColumn
          >
          <ElTableColumn label="CPU" width="92"
            ><template #default="{ row }">{{
              row.cpu ?? "—"
            }}</template></ElTableColumn
          >
          <ElTableColumn label="内存 / 上限" min-width="182"
            ><template #default="{ row }">{{
              row.memory ?? "—"
            }}</template></ElTableColumn
          >
          <ElTableColumn label="重启" prop="restarts" sortable width="88" />
          <ElTableColumn label="入口" width="96"
            ><template #default="{ row }"
              ><RouterLink
                v-if="cloudDirect && row.name === 'roamly-cloud-nacos-1'"
                class="op-link"
                to="/nacos"
                >Nacos →</RouterLink
              ><span v-else>—</span></template
            ></ElTableColumn
          >
        </ElTable>
        <p class="op-muted">
          清单包含缺失和退役记录。已退役的共享配额组件保留退出记录，不计故障。健康检查显示「未配置」时，容器没有定义健康探针。展开行可查端口映射和退出信息。
        </p>
      </div>
    </div>
  </section>
</template>
<style scoped>
.machines {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(245px, 1fr));
  gap: 12px;
}
.machine {
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 14px;
  text-align: left;
  color: inherit;
  padding: 16px 20px;
  display: grid;
  gap: 8px;
  cursor: pointer;
  font: inherit;
}
.machine:hover,
.chosen {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.machine b,
.filters,
.detail {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
}
.machine b {
  justify-content: space-between;
}
.machine strong {
  font-size: 26px;
  font-variant-numeric: tabular-nums;
}
.machine small,
.machine span,
.count,
.sub {
  color: var(--roamly-muted);
  font-size: 13px;
  font-weight: 400;
}
.sub {
  display: block;
  font-size: 12px;
}
.inventory-panel {
  min-width: 0;
}
.filters {
  margin-bottom: 14px;
}
.filters .el-input {
  max-width: 330px;
}
.filters .el-select {
  width: 164px;
}
.detail {
  padding: 8px 24px;
  gap: 12px 24px;
  font-size: 13px;
}
.danger {
  color: var(--el-color-danger);
}
.count {
  margin-left: auto;
}
</style>
