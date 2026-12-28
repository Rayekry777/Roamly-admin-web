const read = (url) =>
  globalThis.fetch("http://127.0.0.1:" + url, {
    redirect: "error",
    signal: globalThis.AbortSignal.timeout(2200),
  });
export async function localPing() {
  const start = Date.now();
  let ok = false;
  try {
    const r = await read("8081/v1/cities");
    ok = r.ok && (await r.json()).code === "OK";
  } catch {
    ok = false;
  }
  return {
    name: "单体业务",
    status: ok ? "UP" : "DOWN",
    detail: "城市接口",
    latencyMs: Date.now() - start,
    checkedAt: new Date().toISOString(),
  };
}
export async function localSample() {
  const [health, prom] = await Promise.all([
    read("9091/actuator/health"),
    read("9091/actuator/prometheus"),
  ]);
  const status = (await health.json()).status === "UP" ? "UP" : "DOWN";
  const checkedAt = new Date().toISOString();
  const rows = prom.ok ? (await prom.text()).split("\n") : [];
  const metrics = [];
  function sample(name, pattern, unit = "", scale = 1) {
    const values = rows
      .filter((row) => pattern.test(row))
      .map((row) => Number(row.split("} ")[1]))
      .filter(Number.isFinite);
    if (values.length)
      metrics.push({
        name,
        value: values.reduce((a, b) => a + b, 0) * scale,
        unit,
        checkedAt,
      });
  }
  sample("cpu", /^process_cpu_usage\{/, "%", 100);
  sample("heap", /^jvm_memory_used_bytes\{.*area="heap"/, "B");
  sample("dbActive", /^hikaricp_connections_active\{/);
  sample("dbPending", /^hikaricp_connections_pending\{/);
  sample("model", /^roamly_voice_model_status\{/);
  sample("version", /^roamly_voice_config_revision\{/);
  sample("diskFree", /^disk_free_bytes\{/, "B");
  return {
    status,
    checkedAt,
    metrics,
    services: [
      {
        name: "单体依赖",
        detail: "Actuator 综合健康检查",
        status,
        latencyMs: null,
        checkedAt,
      },
      {
        name: "Micrometer",
        detail: "本机 JVM 采样",
        status: metrics.length ? "UP" : "UNKNOWN",
        latencyMs: null,
        checkedAt,
      },
    ],
  };
}
