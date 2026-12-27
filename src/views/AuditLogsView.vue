<script setup lang="ts">
import ListToolbar from "@/components/admin/ListToolbar.vue";
import { Refresh } from "@element-plus/icons-vue";
import {
  ElButton,
  ElMessage,
  ElPagination,
  ElTable,
  ElTableColumn,
  ElTag,
} from "element-plus";
import { onMounted, ref } from "vue";
import { exportAdminResource, listAdminAuditLogs } from "@/api/operations";
import { errorMessage } from "@/api/client";
import { saveBlob } from "@/utils/download";
import type { AdminAuditLog } from "@/types/operations";
import PageHeader from "@/components/admin/PageHeader.vue";
import DataTableFrame from "@/components/admin/DataTableFrame.vue";
const rows = ref<AdminAuditLog[]>([]);
const total = ref(0);
const page = ref(1);
const size = ref(20);
const loading = ref(false);
async function load(): Promise<void> {
  loading.value = true;
  try {
    const result = await listAdminAuditLogs(page.value, size.value);
    rows.value = result.items;
    total.value = result.total;
  } catch (error) {
    ElMessage.error(errorMessage(error));
  } finally {
    loading.value = false;
  }
}
function tag(value: string) {
  return value === "SUCCEEDED" ? "success" : "danger";
}
function label(value: string) {
  return value === "SUCCEEDED" ? "成功" : value === "FAILED" ? "失败" : value;
}
onMounted(load);
async function exportRows(): Promise<void> {
  try {
    saveBlob(await exportAdminResource("audits"), "roamly-audits.xlsx");
  } catch (error) {
    ElMessage.error(errorMessage(error));
  }
}
const compactColumns = ref(window.innerWidth <= 768);
</script>
<template>
  <section class="governance-page">
    <PageHeader eyebrow="安全与合规" title="操作审计" :meta="`共 ${total} 条`">
      <template #actions>
        <ElButton type="primary" plain @click="exportRows">导出 XLSX</ElButton>
      </template>
    </PageHeader>
    <DataTableFrame :loading="loading">
      <ListToolbar
        v-model:compact="compactColumns"
        :loading="loading"
        :rows="rows"
        title="操作记录"
        hint="按操作人与追踪编号核对变更"
        @refresh="load"
      />
      <ElTable
        v-loading="loading"
        highlight-current-row
        :data="rows"
        row-key="id"
        empty-text="暂无审计记录"
        ><ElTableColumn label="审计记录" min-width="170"
          ><template #default="scope"
            ><div class="governance-row-main">
              <strong>#{{ scope.row.id }}</strong
              ><small
                >{{ scope.row.actorType }} ·
                {{ scope.row.actorId || "系统" }}</small
              >
            </div></template
          ></ElTableColumn
        ><ElTableColumn
          prop="action"
          label="操作"
          min-width="220" /><ElTableColumn
          v-if="!compactColumns"
          label="对象"
          min-width="170"
          ><template #default="scope"
            >{{ scope.row.objectType }} #{{
              scope.row.objectId || "-"
            }}</template
          ></ElTableColumn
        ><ElTableColumn label="结果" width="100"
          ><template #default="scope"
            ><ElTag :type="tag(scope.row.result)">{{
              label(scope.row.result)
            }}</ElTag></template
          ></ElTableColumn
        ><ElTableColumn
          v-if="!compactColumns"
          prop="reason"
          label="说明"
          min-width="220"
          show-overflow-tooltip /><ElTableColumn
          v-if="!compactColumns"
          prop="createTime"
          label="时间"
          min-width="180"
      /></ElTable>
      <template #pagination>
        <ElPagination
          v-model:current-page="page"
          v-model:page-size="size"
          :total="total"
          layout="total, sizes, prev, pager, next"
          @current-change="load"
          @size-change="load"
        />
      </template>
    </DataTableFrame>
    <ElButton
      class="floating-refresh"
      :icon="Refresh"
      title="刷新"
      @click="load"
    />
  </section>
</template>
