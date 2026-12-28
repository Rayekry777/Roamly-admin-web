import { chromium } from "@playwright/test";
import process from "node:process";
import console from "node:console";
import { URL } from "node:url";
import assert from "node:assert/strict";
(async () => {
  const feedback = process.env.ROAMLY_FEEDBACK;
  assert.match(feedback || "", /^[0-9a-f]{8}-[0-9a-f]{4}$/);
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({
    baseURL: "http://127.0.0.1:5174",
    viewport: { width: 1440, height: 960 },
  });
  page.setDefaultTimeout(18000);
  let stage = "登录环境";
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.name));
  try {
    await page.goto("/login");
    await page
      .getByText(/微服务/)
      .first()
      .waitFor();
    const field = (text) => page.getByPlaceholder(text);
    await field("请输入用户名").fill(process.env.ROAMLY_TEST_ADMIN);
    await field("请输入密码").fill(process.env.ROAMLY_TEST_PASSWORD);
    await page.locator(".login-submit").click();
    await page.waitForURL("**/dashboard");
    stage = "访问调试工作台";
    await page.goto("/ai/workbench");
    await page
      .getByText(/生效版本/)
      .first()
      .waitFor();
    stage = "诊断响应";
    const response = page.waitForResponse((r) =>
      r.url().includes("/v1/admin/ai/diagnostics"),
    );
    const button = (name) => page.getByRole("button", { name, exact: true });
    await button("读取诊断").click();
    assert.equal((await response).status(), 200);
    await page
      .getByText(/发布阻断/)
      .first()
      .waitFor();
    stage = "定位反馈编号";
    await page.getByLabel("筛选执行记录").fill(feedback);
    await page
      .locator(".trace-list summary")
      .filter({ hasText: feedback })
      .click();
    await button("回放本次会话").click();
    stage = "回放追问和预览";
    const replay = page.locator(".replay");
    await replay
      .getByText(/追问数量/)
      .first()
      .waitFor();
    await replay
      .getByText(/待点击确认/)
      .first()
      .waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "Chrome live OK: login → workbench → diagnostics 200 → blocked → quantity → preview",
    );
  } catch (e) {
    console.error(
      "failed",
      stage,
      e.name,
      new URL(page.url()).pathname,
      errors,
    );
    process.exitCode = 1;
  } finally {
    if (await page.locator(".admin-user-menu__avatar").first().isVisible()) {
      await page
        .locator(".admin-user-menu__avatar")
        .first()
        .click({ timeout: 3000 })
        .then(() =>
          page
            .getByText("退出登录", { exact: true })
            .last()
            .click({ timeout: 3000 }),
        )
        .then(() => page.waitForURL("**/login", { timeout: 4000 }))
        .catch(() => console.warn("logout not verified"));
    }
    await browser.close();
  }
})();
