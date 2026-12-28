// @vitest-environment node
import { expect, it, vi } from "vitest";
// @ts-expect-error The collector runs only in the local Node process.
import { reconcile, openConsole, fleet } from "../scripts/infrastructure.mjs";

const { cloud, mono } = vi.hoisted(() => ({
  cloud: { host: "192.168.10.8", environment: "dev" },
  mono: { host: "192.168.10.8", environment: "" },
}));
vi.mock("../scripts/targets.mjs", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  cloud,
  mono,
  profiles: [cloud, mono],
}));

it("以预期清单补齐缺失服务，退役实例不替代任何服务", () => {
  const rows = reconcile([
    { name: "roamly-cloud-identity-1", service: "identity", state: "running" },
    {
      name: "roamly-cloud-roamly-quota-1",
      service: "roamly-quota",
      state: "exited",
    },
  ]);
  expect(rows).toHaveLength(26);
  expect(rows).toContainEqual(
    expect.objectContaining({
      service: "gateway",
      state: "missing",
      group: "apps",
    }),
  );
  expect(rows).toContainEqual(
    expect.objectContaining({
      service: "identity",
      state: "running",
      group: "apps",
    }),
  );
  expect(reconcile([], true)).toHaveLength(2);
});
it("主机失联时不把全套服务标为缺失", async () => {
  const hosts = await fleet(false, new Map());
  expect(hosts.length).toBeGreaterThan(0);
  for (const host of hosts)
    expect(host).toMatchObject({ online: false, rows: [] });
});
it("拒绝浏览器指定控制台目标", () => {
  expect(() => openConsole("localhost:3306")).toThrow();
});
it("相同 IP 的单体和微服务拥有独立清单和最近成功时间", async () => {
  const sources = new Map([
    [cloud, async () => ({ rows: [], checkedAt: "2026-12-28T12:01:00Z" })],
    [mono, async () => ({ rows: [], checkedAt: "2026-12-28T12:02:00Z" })],
  ]);
  const [a, b] = await fleet(false, sources);
  expect(a.rows).toHaveLength(25);
  expect(b.rows).toHaveLength(2);
  expect(await fleet(true, sources)).toEqual([b]);
  const [offlineCloud, offlineMono] = await fleet(false, new Map());
  expect(offlineCloud.checkedAt).toBe("2026-12-28T12:01:00Z");
  expect(offlineMono.checkedAt).toBe("2026-12-28T12:02:00Z");
});
