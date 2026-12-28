import type { Pinia } from "pinia";
import {
  createMemoryHistory,
  createRouter,
  createWebHistory,
  type RouteRecordRaw,
} from "vue-router";

import { cloudDirect, multiEnv, monitoringEnabled } from "@/api/scope";
import { menuMeta } from "@/navigation/menu";
import { useAuthStore } from "@/stores/auth";

declare module "vue-router" {
  interface RouteMeta {
    public?: boolean;
    controlOnly?: boolean;
    permission?: string;
    title?: string;
  }
}

export const routes: RouteRecordRaw[] = [
  {
    path: "/login",
    name: "login",
    component: () => import("@/views/LoginView.vue"),
    meta: { public: true, title: "登录" },
  },
  {
    path: "/force-password",
    name: "force-password",
    component: () => import("@/views/ForcePasswordView.vue"),
    meta: { title: "修改密码" },
  },
  {
    path: "/",
    component: () => import("@/layouts/AdminLayout.vue"),
    children: [
      { path: "", redirect: "/dashboard" },
      {
        path: "dashboard",
        name: "dashboard",
        component: () => import("@/views/DashboardView.vue"),
        meta: menuMeta("/dashboard"),
      },
      {
        path: "admin-users",
        name: "admin-users",
        component: () => import("@/views/AdminUsersView.vue"),
        meta: menuMeta("/admin-users"),
      },
      {
        path: "merchant-applications",
        name: "merchant-applications",
        component: () => import("@/views/MerchantApplicationsView.vue"),
        meta: menuMeta("/merchant-applications"),
      },
      {
        path: "shops",
        name: "shops",
        component: () => import("@/views/ShopsView.vue"),
        meta: menuMeta("/shops"),
      },
      {
        path: "voucher-reviews",
        name: "voucher-reviews",
        component: () => import("@/views/VoucherReviewsView.vue"),
        meta: menuMeta("/voucher-reviews"),
      },
      {
        path: "finance",
        name: "finance",
        component: () => import("@/views/FinanceView.vue"),
        meta: menuMeta("/finance"),
      },
      {
        path: "orders",
        name: "orders",
        component: () => import("@/views/OrdersView.vue"),
        meta: menuMeta("/orders"),
      },
      {
        path: "refunds",
        name: "refunds",
        component: () => import("@/views/RefundsView.vue"),
        meta: menuMeta("/refunds"),
      },
      {
        path: "customer-service",
        name: "customer-service",
        component: () => import("@/views/CustomerServiceView.vue"),
        meta: menuMeta("/customer-service"),
      },
      {
        path: "redemptions",
        name: "redemptions",
        component: () => import("@/views/RedemptionsView.vue"),
        meta: menuMeta("/redemptions"),
      },
      {
        path: "settlements",
        name: "settlements",
        component: () => import("@/views/SettlementsView.vue"),
        meta: menuMeta("/settlements"),
      },
      {
        path: "audit-logs",
        name: "audit-logs",
        component: () => import("@/views/AuditLogsView.vue"),
        meta: menuMeta("/audit-logs"),
      },
      {
        path: "ai/config",
        name: "ai-config",
        component: () => import("@/views/AiConfigView.vue"),
        meta: menuMeta("/ai/config"),
      },
      {
        path: "ai/workbench",
        name: "ai-workbench",
        component: () => import("@/views/AiWorkbenchView.vue"),
        meta: menuMeta("/ai/workbench"),
      },
      {
        path: "ai/releases",
        name: "ai-releases",
        component: () => import("@/views/AiReleasesView.vue"),
        meta: menuMeta("/ai/releases"),
      },
      {
        path: "subscriptions",
        name: "subscriptions",
        component: () => import("@/views/SubscriptionsView.vue"),
        meta: menuMeta("/subscriptions"),
      },
      {
        path: "storage",
        name: "storage",
        component: () => import("@/views/StorageView.vue"),
        meta: menuMeta("/storage"),
      },
      {
        path: "monitor",
        name: "monitor",
        component: () => import("@/views/MonitorView.vue"),
        meta: menuMeta("/monitor"),
      },
      {
        path: "containers",
        name: "containers",
        component: () => import("@/views/ContainersView.vue"),
        meta: menuMeta("/containers"),
      },
      {
        path: "nacos",
        name: "nacos",
        component: () => import("@/views/NacosView.vue"),
        meta: menuMeta("/nacos"),
      },
      {
        path: "alerts",
        name: "alerts",
        component: () => import("@/views/AlertsView.vue"),
        meta: menuMeta("/alerts"),
      },
      {
        path: "diagnostics",
        name: "diagnostics",
        component: () => import("@/views/DiagnosticsView.vue"),
        meta: menuMeta("/diagnostics"),
      },
      {
        path: "forbidden",
        name: "forbidden",
        component: () => import("@/views/ForbiddenView.vue"),
        meta: { title: "无权访问" },
      },
    ],
  },
  { path: "/:pathMatch(.*)*", redirect: "/dashboard" },
];

export function createAppRouter(pinia: Pinia) {
  const history =
    import.meta.env.MODE === "test"
      ? createMemoryHistory()
      : createWebHistory();
  const router = createRouter({ history, routes });
  router.beforeEach(async (to) => {
    const auth = useAuthStore(pinia);
    if (multiEnv && !auth.initialized) await auth.initialize();
    if (to.meta.public) {
      if (!auth.isAuthenticated) return true;
      try {
        await auth.loadCurrent();
        return auth.forcePasswordChange ? "/force-password" : "/dashboard";
      } catch {
        auth.clearSession();
        return true;
      }
    }
    if (!auth.isAuthenticated)
      return { path: "/login", query: { redirect: to.fullPath } };
    try {
      await auth.loadCurrent();
    } catch {
      auth.clearSession();
      return { path: "/login", query: { redirect: to.fullPath } };
    }
    if (auth.forcePasswordChange && to.name !== "force-password")
      return "/force-password";
    if (!auth.forcePasswordChange && to.name === "force-password")
      return "/dashboard";
    if (to.name === "nacos" && !cloudDirect) return "/forbidden";
    if (to.meta.controlOnly && !monitoringEnabled) return "/forbidden";
    if (!auth.hasPermission(to.meta.permission)) return "/forbidden";
    return true;
  });
  router.afterEach((to) => {
    document.title = `${to.meta.title ?? "运营工作台"} | Roamly`;
  });
  return router;
}
