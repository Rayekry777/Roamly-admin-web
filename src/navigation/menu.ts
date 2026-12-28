import {
  DataAnalysis,
  DocumentChecked,
  Files,
  Shop,
  User,
  Money,
  Tickets,
  Refresh,
  Collection,
  Document,
  ChatDotRound,
  MagicStick,
  Clock,
  Monitor,
  Bell,
  FirstAidKit,
  Box,
  SetUp,
} from "@element-plus/icons-vue";
import { cloudDirect, monitoringEnabled } from "@/api/scope";
import type { Component } from "vue";

export interface MenuItem {
  path: string;
  label: string;
  permission: string;
  icon: Component;
  controlOnly?: boolean;
}

export const adminMenu: MenuItem[] = [
  {
    path: "/dashboard",
    label: "运营摘要",
    permission: "admin:dashboard:read",
    icon: DataAnalysis,
  },
  {
    path: "/admin-users",
    label: "管理员账号",
    permission: "admin:user:manage",
    icon: User,
  },
  {
    path: "/merchant-applications",
    label: "商户申请",
    permission: "admin:merchant-application:review",
    icon: DocumentChecked,
  },
  {
    path: "/shops",
    label: "门店治理",
    permission: "admin:shop:govern",
    icon: Shop,
  },
  {
    path: "/voucher-reviews",
    label: "团购券审核",
    permission: "admin:voucher:review",
    icon: Files,
  },
  {
    path: "/finance",
    label: "资金账本",
    permission: "admin:commission:manage",
    icon: Money,
  },
  {
    path: "/orders",
    label: "订单查询",
    permission: "admin:trade:read",
    icon: Tickets,
  },
  {
    path: "/refunds",
    label: "退款处理",
    permission: "admin:refund:manage",
    icon: Refresh,
  },
  {
    path: "/customer-service",
    label: "客服工单",
    permission: "admin:customer-service:read",
    icon: ChatDotRound,
  },
  {
    path: "/redemptions",
    label: "核销审计",
    permission: "admin:trade:read",
    icon: Collection,
  },
  {
    path: "/settlements",
    label: "结算批次",
    permission: "admin:settlement:manage",
    icon: Money,
  },
  {
    path: "/audit-logs",
    label: "操作审计",
    permission: "admin:audit:read",
    icon: Document,
  },
  {
    path: "/ai/config",
    label: "AI 配置",
    permission: "admin:ai:read",
    icon: MagicStick,
  },
  {
    path: "/ai/workbench",
    label: "Agent 调试",
    permission: "admin:ai:read",
    icon: DataAnalysis,
  },
  {
    path: "/ai/releases",
    label: "版本与回滚",
    permission: "admin:ai:read",
    icon: Clock,
  },
  {
    path: "/subscriptions",
    label: "微信订阅",
    permission: "admin:subscription:manage",
    icon: Bell,
  },
  {
    path: "/storage",
    label: "存储中心",
    permission: "admin:storage:read",
    icon: Document,
  },
  {
    path: "/monitor",
    label: "运行健康",
    permission: "admin:monitor:read",
    icon: Monitor,
    controlOnly: true,
  },
  {
    path: "/containers",
    label: "容器监控",
    permission: "admin:monitor:read",
    icon: Box,
    controlOnly: true,
  },
  {
    path: "/nacos",
    label: "Nacos 配置",
    permission: "admin:monitor:read",
    icon: SetUp,
    controlOnly: true,
  },
  {
    path: "/alerts",
    label: "告警中心",
    permission: "admin:monitor:read",
    icon: Bell,
    controlOnly: true,
  },
  {
    path: "/diagnostics",
    label: "在线诊断",
    permission: "admin:diagnostic:read",
    icon: FirstAidKit,
    controlOnly: true,
  },
];
export const groups = [
  { label: "运营", paths: ["/dashboard", "/customer-service"] },
  {
    label: "商户与商品",
    paths: ["/merchant-applications", "/shops", "/voucher-reviews"],
  },
  {
    label: "交易与财务",
    paths: ["/orders", "/refunds", "/redemptions", "/finance", "/settlements"],
  },
  { label: "AI 助手", paths: ["/ai/config", "/ai/workbench", "/ai/releases"] },
  {
    label: "系统管理",
    paths: [
      "/subscriptions",
      "/storage",
      "/monitor",
      "/containers",
      "/nacos",
      "/alerts",
      "/diagnostics",
      "/admin-users",
      "/audit-logs",
    ],
  },
];
export function menuMeta(path: string) {
  const item = adminMenu.find((item) => item.path === path);
  if (!item) throw new Error("未注册的菜单路由 " + path);
  return {
    title: item.label,
    permission: item.permission,
    controlOnly: item.controlOnly,
  };
}

export function visibleMenu(permissions: readonly string[]): MenuItem[] {
  const allowed = new Set(permissions);
  return adminMenu.filter(
    (item) =>
      allowed.has(item.permission) &&
      (item.path !== "/nacos" || cloudDirect) &&
      (!item.controlOnly || monitoringEnabled),
  );
}
