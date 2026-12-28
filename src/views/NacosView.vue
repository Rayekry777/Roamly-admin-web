<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import {
  ElAlert,
  ElButton,
  ElInput,
  ElTable,
  ElTableColumn,
  ElTabs,
  ElTabPane,
  ElTag,
} from "element-plus";
import { Refresh, Search } from "@element-plus/icons-vue";
import PageHeader from "@/components/admin/PageHeader.vue";
import {
  readNacos,
  startConsole,
  closeConsole,
  type ConsoleAccess,
} from "@/api/infrastructure";
import { stamp, useSnapshot } from "@/utils/operations";

const { data, busy, error, refresh } = useSnapshot(readNacos, 30);
const tab = ref("services"),
  query = ref(""),
  opening = ref(""),
  problem = ref("");
const access = ref<ConsoleAccess>();
const consoles = [
  ["nacos", "Nacos"],
  ["grafana", "Grafana"],
  ["xxl-job-admin", "XXL-JOB"],
] as const;
const matches = (...fields: string[]) =>
  fields.join(" ").toLowerCase().includes(query.value.trim().toLowerCase());
const services = computed(
  () => data.value?.services?.filter((r) => matches(r.name, r.groupName)) ?? [],
);
const configs = computed(
  () =>
    data.value?.configs?.filter((r) =>
      matches(r.dataId, r.groupName, r.type),
    ) ?? [],
);
let disposed = false;
let timer: number | undefined;
function release() {
  window.clearTimeout(timer);
  if (access.value || opening.value) void closeConsole().catch(() => {});
  access.value = undefined;
}
async function launch(kind: string) {
  if (opening.value) return;
  opening.value = kind;
  problem.value = "";
  access.value = undefined;
  window.clearTimeout(timer);
  try {
    const ticket = await startConsole(kind);
    if (disposed) {
      void closeConsole().catch(() => {});
      return;
    }
    access.value = ticket;
    timer = window.setTimeout(() => {
      access.value = undefined;
    }, 900000);
  } catch {
    problem.value = "无法建立本机通道，请检查 SSH 转发权限和控制台运行状态。";
  } finally {
    opening.value = "";
  }
}
onBeforeUnmount(() => {
  disposed = true;
  release();
});
</script>

<template>
  <section class="operations">
    <PageHeader
      eyebrow="系统管理"
      title="Nacos 配置"
      :meta="
        data
          ? data.namespace + ' · 更新于 ' + stamp(data.checkedAt)
          : '注册与配置 · 只读'
      "
    >
      <template #actions>
        <RouterLink class="op-link" to="/containers">容器监控</RouterLink>
        <ElButton :icon="Refresh" :loading="busy" @click="refresh"
          >刷新</ElButton
        >
      </template>
    </PageHeader>
    <div class="op-stack">
      <ElAlert
        v-if="error"
        :title="error + '。已有数据可能过期。'"
        type="error"
        :closable="false"
      />
      <div class="panel directory">
        <div class="line">
          <div>
            <strong>组件控制台</strong>
            <p class="op-muted">
              独立登录，通道仅在本机开放 15 分钟。切换控制台或离开本页时关闭。
            </p>
          </div>
          <div>
            <ElButton
              v-for="[key, label] in consoles"
              :key="key"
              :disabled="!!opening"
              :loading="opening === key"
              @click="launch(key)"
              >{{ label }}</ElButton
            >
          </div>
        </div>
        <ElAlert
          v-if="problem"
          type="warning"
          :title="problem"
          :closable="false"
        />
        <div v-if="access" class="line ticket">
          <a
            class="op-link"
            :href="access.url"
            target="_blank"
            rel="noopener noreferrer"
            >打开控制台 ↗</a
          >
          <span>有效至 {{ stamp(access.expiresAt) }}</span
          ><ElButton text @click="release">关闭通道</ElButton>
        </div>
      </div>
      <div class="panel directory">
        <ElInput
          v-model="query"
          clearable
          :prefix-icon="Search"
          placeholder="搜索服务名、分组或 Data ID"
          aria-label="筛选注册与配置"
        />
        <ElTabs v-model="tab">
          <ElTabPane
            name="services"
            :label="'注册服务 · ' + (data?.services?.length ?? '—')"
          >
            <ElAlert
              v-if="data?.services === null"
              type="warning"
              title="服务清单读取失败，请检查 Nacos 权限和网络"
              :closable="false"
            />
            <ElTable
              v-else
              :data="services"
              :empty-text="
                !data
                  ? '尚未取得注册数据'
                  : query
                    ? '没有匹配的服务'
                    : '当前命名空间没有注册服务'
              "
            >
              <ElTableColumn prop="name" label="服务名" min-width="210" />
              <ElTableColumn prop="groupName" label="分组" min-width="130" />
              <ElTableColumn prop="clusterCount" label="集群" width="100" />
              <ElTableColumn label="健康实例 / 总数" width="164">
                <template #default="{ row }"
                  ><ElTag
                    :type="
                      row.ipCount && row.ipCount === row.healthyInstanceCount
                        ? 'success'
                        : 'warning'
                    "
                    >{{ row.healthyInstanceCount }} / {{ row.ipCount }}</ElTag
                  ></template
                >
              </ElTableColumn>
            </ElTable>
          </ElTabPane>
          <ElTabPane
            name="configs"
            :label="'配置列表 · ' + (data?.configs?.length ?? '—')"
          >
            <p class="op-muted">
              只展示元数据。服务参数见 Compose
              环境变量和应用配置文件，智能助手策略见 AI 配置中心。
            </p>
            <ElAlert
              v-if="data?.configs === null"
              type="warning"
              title="配置列表读取失败，请检查 Nacos 权限和网络"
              :closable="false"
            />
            <ElTable
              v-else
              :data="configs"
              :empty-text="
                !data
                  ? '尚未取得配置数据'
                  : query
                    ? '没有匹配的配置'
                    : '当前命名空间暂无配置'
              "
            >
              <ElTableColumn prop="dataId" label="Data ID" min-width="220" />
              <ElTableColumn prop="groupName" label="分组" />
              <ElTableColumn prop="type" label="类型" />
              <ElTableColumn prop="appName" label="应用" />
            </ElTable>
          </ElTabPane>
        </ElTabs>
      </div>
    </div>
  </section>
</template>
<style scoped>
.directory {
  padding: 18px 22px;
}
.line {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.line p {
  margin: 6px 0;
}
.ticket {
  justify-content: flex-start;
  border-top: 1px solid var(--el-border-color-lighter);
  padding-top: 12px;
  margin-top: 12px;
  font-size: 13px;
}
.directory > .el-input {
  max-width: 310px;
  margin-bottom: 10px;
}
</style>
