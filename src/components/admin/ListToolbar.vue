<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ElButton, ElOption, ElSelect } from "element-plus";
import { Refresh, Document } from "@element-plus/icons-vue";
import DetailDrawer from "./DetailDrawer.vue";
import { label } from "@/utils/operations";
import { useRoute } from "vue-router";

const props = defineProps<{
  rows: object[];
  loading: boolean;
  title: string;
  hint: string;
}>();
defineEmits<{ refresh: [] }>();
const compact = defineModel<boolean>("compact", { required: true });
const selected = ref(0),
  open = ref(false);
const route = useRoute();
const statusNames: Record<string, string> = {
  PENDING_PAYMENT: "待支付",
  PAID: "已支付",
  CANCELED: "已取消",
  COMPLETED: "已完成",
  REFUNDING: "退款中",
  REFUNDED: "已退款",
  PENDING: "待处理",
  APPROVED: "已通过",
  REJECTED: "已驳回",
  NOT_STARTED: "未开始",
  WAITING_EXECUTION: "等待执行",
  PROCESSING: "处理中",
  RETRY_WAITING: "等待重试",
  SUCCESS: "成功",
  PARTIAL_SUCCESS: "部分退款",
  FAILED: "失败",
  MANUAL_REQUIRED: "人工处理",
  REQUESTED: "已申请",
  SUCCEEDED: "成功",
  REVERSED: "已撤销",
  ACTIVE: "启用",
  DISABLED: "停用",
};
const columns: Record<string, string> = {
  id: "编号",
  orderNo: "订单号",
  refundNo: "退款单号",
  username: "用户名",
  displayName: "显示名",
  roleLabel: "角色",
  title: "名称",
  productTitle: "套餐",
  shopName: "门店",
  shopId: "门店编号",
  name: "门店名",
  shopTypeName: "类目",
  cityName: "城市",
  tenantName: "租户",
  contactName: "联系人",
  contactPhoneMasked: "联系电话",
  tenantPhoneMasked: "租户电话",
  activeAccountCount: "启用账号",
  accountTotal: "总账号",
  productTypeLabel: "券型",
  saleStatusLabel: "销售状态",
  reviewStatusLabel: "审核状态",
  statusLabel: "当前状态",
  status: "状态",
  decisionStatus: "审核状态",
  executionStatus: "执行状态",
  orderId: "订单编号",
  voucherId: "券编号",
  quantity: "数量",
  useCount: "使用次数",
  remainingUseCount: "剩余次数",
  priceAmount: "售价",
  marketAmount: "原价",
  totalAmount: "总金额",
  payAmount: "实付",
  amount: "金额",
  entryType: "业务事件",
  accountSide: "借贷方向",
  settlementDate: "结算日",
  operatorId: "操作人",
  actorType: "操作人类型",
  actorId: "操作人编号",
  action: "动作",
  objectType: "对象类型",
  objectId: "对象编号",
  result: "结果",
  reason: "原因",
  reversalReason: "撤销原因",
  failureReason: "失败原因",
  rejectReason: "驳回原因",
  traceId: "追踪编号",
};
const dates: Record<string, string> = {
  createdTime: "下单",
  paidTime: "支付",
  cancelledTime: "取消",
  submittedAt: "提交",
  reviewedAt: "审核",
  activatedAt: "启用",
  requestedTime: "申请",
  executionStartedTime: "开始执行",
  processedTime: "处理",
  redeemedTime: "核销",
  reversedTime: "撤销",
  lastLoginTime: "最近登录",
  occurredTime: "发生时间",
  createTime: "记录时间",
};
const rows = computed(() => props.rows as Record<string, unknown>[]);
watch(
  () => props.rows,
  () => {
    selected.value = 0;
    open.value = false;
  },
);
const row = computed(() => rows.value[selected.value]);
function entries(names: Record<string, string>) {
  const data = row.value;
  if (!data) return [];
  return Object.entries(names).flatMap(([key, name]) => {
    const raw = data[key];
    if (raw == null || raw === "" || (key === "status" && data.statusLabel))
      return [];
    const value =
      /amount$/i.test(key) && typeof raw === "number"
        ? yuan(raw)
        : key === "accountSide"
          ? raw === "CREDIT"
            ? "贷方"
            : raw === "DEBIT"
              ? "借方"
              : String(raw)
          : String(raw);
    const isStatus = /status$/i.test(key) || key === "result";
    return [
      {
        name,
        value: isStatus
          ? Object.hasOwn(statusNames, value)
            ? (statusNames[value] ?? value)
            : label(value)
          : value,
      },
    ];
  });
}
function yuan(n: number) {
  return (
    (n / 100).toLocaleString("zh-CN", { style: "currency", currency: "CNY" }) +
    "（" +
    n +
    " 分）"
  );
}
</script>
<template>
  <div class="list-tools">
    <div>
      <b>{{ title }}</b
      ><small>{{ hint }}</small>
    </div>
    <div class="op-actions">
      <button
        class="op-link"
        :aria-pressed="compact"
        @click="compact = !compact"
      >
        {{ compact ? "展开列" : "精简列" }}
      </button>
      <ElButton
        :icon="Document"
        size="small"
        :disabled="!rows.length"
        @click="open = true"
        >逐条浏览</ElButton
      >
      <ElButton
        size="small"
        :icon="Refresh"
        :loading="loading"
        @click="$emit('refresh')"
        >更新列表</ElButton
      >
    </div>
  </div>
  <DetailDrawer
    v-model="open"
    :title="title"
    :subtitle="'当前页 · 第 ' + (selected + 1) + ' / ' + rows.length + ' 条'"
  >
    <section v-if="row" class="operations op-stack">
      <ElSelect v-model="selected" aria-label="切换记录">
        <ElOption
          v-for="(entry, i) in rows"
          :key="i"
          :value="i"
          :label="
            '#' +
            entry.id +
            ' ' +
            (entry.shopName ||
              entry.title ||
              entry.name ||
              entry.displayName ||
              entry.action ||
              entry.productTitle ||
              '')
          "
        />
      </ElSelect>
      <dl class="record-data">
        <div v-for="entry in entries(columns)" :key="entry.name">
          <dt>{{ entry.name }}</dt>
          <dd>{{ entry.value }}</dd>
        </div>
      </dl>
      <RouterLink
        v-if="
          route.name === 'audit-logs' &&
          String(row.objectType).includes('AI') &&
          /^\d+$/.test(String(row.objectId))
        "
        class="op-link"
        :to="{ path: '/ai/releases', query: { id: String(row.objectId) } }"
        >查看关联版本 →</RouterLink
      >
      <ul v-if="entries(dates).length" class="record-time">
        <li v-for="item in entries(dates)" :key="item.name">
          <strong>{{ item.name }}</strong
          ><span>{{ item.value.replace("T", " ") }}</span>
        </li>
      </ul>
    </section>
    <template #footer
      ><ElButton :disabled="!selected" @click="selected--">上一条</ElButton
      ><ElButton :disabled="selected >= rows.length - 1" @click="selected++"
        >下一条</ElButton
      ></template
    >
  </DetailDrawer>
</template>
<style scoped>
.list-tools {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 4px;
}
.list-tools small {
  display: block;
  color: #716e80;
  margin-top: 4px;
  font-size: 12px;
}
.record-data {
  margin: 0;
}
.record-data div {
  display: grid;
  grid-template-columns: minmax(78px, 25%) 1fr;
  gap: 10px;
  padding: 11px 0;
  border-bottom: 1px solid var(--roamly-border);
}
.record-data dt,
.record-time span {
  color: #706d7c;
}
.record-data dd {
  margin: 0;
}
.record-time {
  list-style: none;
  padding: 0 0 0 14px;
  border-left: 2px solid #d9d5fd;
  margin: 4px 0;
}
.record-time li {
  display: grid;
  gap: 5px;
  padding: 7px 0;
  position: relative;
}
.record-time li:before {
  content: "";
  position: absolute;
  top: 13px;
  left: -19px;
  width: 8px;
  height: 8px;
  background: #8275ff;
  border-radius: 8px;
}
</style>
