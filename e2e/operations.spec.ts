import { expect, test, type Page } from "@playwright/test";
const auth = {
  id: "1",
  username: "admin",
  displayName: "测试值班",
  role: "PLATFORM_ADMIN",
  roleLabel: "平台管理员",
  status: "ACTIVE",
  statusLabel: "可用",
  forcePasswordChange: false,
  permissions: [
    "dashboard:read",
    "user:manage",
    "audit:read",
    "customer-service:read",
    "commission:manage",
    "settlement:manage",
    "trade:read",
    "refund:manage",
    "voucher:review",
  ].map((p) => "admin:" + p),
};
const now = "2026-12-27T10:08:00";
const order = {
  id: "19",
  orderNo: "SHOP-19",
  shopId: "3",
  productId: "4",
  productTitle: "双人羊肉泡馍",
  quantity: 1,
  unitAmount: 9600,
  totalAmount: 9600,
  payAmount: 9600,
  status: "PAID",
  userId: "8",
  createdTime: now,
};
const refund = {
  id: "22",
  orderId: "19",
  voucherId: "42",
  amount: 9600,
  status: "PENDING",
  reason: "核对退款金额",
  decisionStatus: "PENDING_REVIEW",
  executionStatus: "PENDING",
  requestedTime: now,
  items: [],
};
const ticket = {
  id: "24",
  ticketNo: "T-24",
  applicantId: "8",
  applicantType: "CONSUMER",
  status: "OPEN",
  priority: "NORMAL",
  subject: "商品说明咨询",
  type: "GENERAL",
  tags: [],
  unreadCount: 0,
};
const voucher = {
  id: "4",
  shopId: "3",
  shopName: "西安钟楼店",
  productType: "PACKAGE",
  productTypeLabel: "套餐券",
  title: "双人羊肉泡馍",
  priceAmount: 9600,
  marketAmount: 12000,
  reviewStatus: "PENDING",
  reviewStatusLabel: "待审核",
  version: 1,
  detailMedia: [],
  usageRules: [],
  excludedDates: [],
  packageItems: [],
  totalStock: 12,
  availableStock: 8,
  submittedAt: now,
};
const records: Record<string, object> = {
  "/audit-logs": {
    id: "2",
    actorId: "1",
    actorType: "ADMIN",
    action: "AI_CONFIG_PUBLISH",
    objectId: "3",
    objectType: "AI_CONFIG",
    result: "SUCCEEDED",
    reason: "版本调整",
    traceId: "T2026",
    createTime: now,
  },
  "/settlements": {
    id: "23",
    shopId: "3",
    settlementDate: "2026-12-26",
    status: "SUCCEEDED",
    totalAmount: 5500,
    processedTime: now,
  },
  "/ledger-entries": {
    id: "7",
    shopId: "3",
    orderId: "19",
    entryType: "PAY",
    accountSide: "CREDIT",
    amount: 9600,
    occurredTime: now,
  },
  "/redemptions": {
    id: "15",
    shopId: "3",
    voucherId: "42",
    operatorId: "6",
    useCount: 1,
    status: "REDEEMED",
    redeemedTime: now,
  },
  "/voucher-reviews": voucher,
  "/orders": order,
  "/refunds": refund,
  "/customer-service/tickets": ticket,
};
async function fixture(page: Page) {
  const calls: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() =>
    localStorage.setItem("roamly.admin.token", "local-test"),
  );
  await page.route("**/api/v1/admin/**", async (route) => {
    const req = route.request(),
      p = new URL(req.url()).pathname.replace("/api/v1/admin", "");
    const response = (data: unknown) =>
      route.fulfill({ json: { code: "OK", message: "成功", data } });
    calls.push(req.method() + " " + p);
    if (p === "/auth/me") return response(auth);
    if (p === "/event-tickets") return response({ ticket: "local-test" });
    if (p === "/events")
      return route.fulfill({
        contentType: "text/event-stream",
        body: "event: connected\ndata: {}\n\n",
      });
    if (p.endsWith("/export"))
      return route.fulfill({
        contentType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        body: "fixture",
      });
    if (p === "/finance/summary")
      return response({
        netAmount: 9600,
        frozenAmount: 1500,
        refundedAmount: 0,
        commissionAmount: 1200,
        settledAmount: 2000,
        pendingSettlementAmount: 4000,
      });
    if (p === "/customer-service/tickets/24") return response(ticket);
    if (p === "/customer-service/tickets/24/messages")
      return response({ items: [], hasMore: false });
    if (p.startsWith("/customer-service/") && p !== "/customer-service/tickets")
      return response([]);
    if (p === "/orders/19") return response({ order });
    if (p === "/voucher-reviews/4")
      return response({
        product: voucher,
        shop: { id: "3", name: voucher.shopName, address: "西安", score: 4.5 },
      });
    if (p === "/refunds/22") return response(refund);
    if (p === "/refunds/22/timeline")
      return response([
        {
          id: "1",
          title: "已接收退款申请",
          status: "PENDING",
          occurredAt: now,
        },
      ]);
    if (records[p])
      return response({ items: [records[p]], page: 1, size: 20, total: 1 });
    return route.fulfill({
      status: 404,
      json: { code: "UNEXPECTED", message: "未登记接口" },
    });
  });
  return { calls, errors };
}
test("资金与履约按业务页浏览、导出及审计查验", async ({ page }) => {
  test.setTimeout(60000);
  const { calls, errors } = await fixture(page);
  for (const [path, needle] of [
    ["/finance", "96.00"],
    ["/settlements", "55.00"],
    ["/redemptions", "核销"],
    ["/audit-logs", "T2026"],
  ]) {
    await page.goto(path);
    await page.getByRole("button", { name: "逐条浏览" }).click();
    const drawer = page.locator(".admin-detail-drawer");
    await expect(drawer).toContainText(needle);
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "导出 XLSX" }).click();
    expect((await download).suggestedFilename()).toMatch(/\.xlsx$/);
  }
  expect(calls.filter((c) => c.endsWith("/export"))).toHaveLength(4);
  expect(errors).toEqual([]);
});
test("订单、退款与团购券分别打开业务详情，查看时间线不创建审核", async ({
  page,
}) => {
  test.setTimeout(60000);
  const { calls, errors } = await fixture(page);
  for (const [path, needle] of [
    ["/orders", "SHOP-19"],
    ["/refunds", "退款时间线"],
    ["/voucher-reviews", "双人羊肉泡馍"],
  ]) {
    await page.goto(path);
    await page
      .getByRole("button", { name: "查看", exact: true })
      .first()
      .click();
    await expect(page.getByRole("dialog")).toContainText(needle);
  }
  expect(calls.some((c) => /approval|rejection/.test(c))).toBe(false);
  expect(errors).toEqual([]);
});
test("客服检索保留队列与会话边界", async ({ page }) => {
  const { errors } = await fixture(page);
  await page.goto("/customer-service");
  await expect(page.locator(".service-conversation")).toContainText(
    ticket.subject,
  );
  await page.getByLabel("筛选本页工单").fill("未找到");
  await expect(page.getByText("本页没有匹配的工单")).toBeVisible();
  await page.getByLabel("筛选本页工单").fill("T-24");
  await expect(page.locator(".service-ticket-list")).toContainText(
    ticket.subject,
  );
  expect(errors).toEqual([]);
});
