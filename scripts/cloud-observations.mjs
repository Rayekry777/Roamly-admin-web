import { execFile } from "node:child_process";
import {
  cloud,
  login,
  options,
  filters,
  inventory,
  scope,
} from "./targets.mjs";
const jobs = [
  "roamly-gateway",
  "roamly-identity",
  "roamly-merchant",
  "roamly-platform",
  "roamly-trade",
  "roamly-content",
  "roamly-product",
  "roamly-finance",
  "roamly-support",
  "roamly-discovery",
  "roamly-voice",
  "seata-server",
  "alertmanager",
];

const units = {
  cpu: "%",
  memory: "%",
  disk: "%",
  networkRx: "B/s",
  networkTx: "B/s",
  containers: "",
  containerMemory: "B",
  containerRestarts: "",
  containerAbnormal: "",
  heap: "B",
  dbActive: "",
  dbPending: "",
  rate5xx: "%",
  p95: "ms",
  model: "",
  modelErrors: "",
  modelLatency: "ms",
  modelSuccessRate: "%",
  tokens: "Token",
  version: "",
  configErrors: "",
  releasePending: "",
};

// Server-side only. The command, destination and all PromQL selectors are fixed.
// Python reads from stdin in isolated, no-bytecode mode. No remote file is created.
const program =
  scope(cloud) +
  String.raw`
import concurrent.futures, http.client, ipaddress, json, math, os, re, subprocess, time

jobs = ${JSON.stringify(jobs)}
def command(*args, timeout):
    return subprocess.check_output(args, text=True, timeout=timeout,
                                   stderr=subprocess.DEVNULL, env={**os.environ, "LC_ALL":"C"})

def counters():
    with open("/proc/stat") as f:
        cpu = list(map(int, f.readline().split()[1:9]))
    # Count the host's routed uplinks once, not bridges and both ends of Docker veth pairs.
    with open("/proc/net/route") as routes:
        uplinks = {r[0] for line in routes if len(r := line.split()) > 7 and r[1] == r[7] == "00000000"}
    traffic = {}
    with open("/proc/net/dev") as devices:
        for line in devices:
            name, _, values = line.partition(":")
            if name.strip() in uplinks:
                fields = values.split()
                traffic[name.strip()] = (int(fields[0]), int(fields[8]))
    return time.monotonic(), sum(cpu), cpu[3] + cpu[4], traffic

def host():
    result = {}
    with open("/proc/meminfo") as f:
        mem = {a[0]:int(a[1]) for line in f if (a := line.split())[0] in ("MemTotal:", "MemAvailable:")}
    if mem.get("MemTotal:") and "MemAvailable:" in mem:
        result["memory"] = 100 * (1 - mem["MemAvailable:"]/mem["MemTotal:"])
    start, total, idle, net = counters()
    time.sleep(.65)
    end, total2, idle2, net2 = counters()
    if total2 > total and 0 <= idle2-idle <= total2-total:
        result["cpu"] = 100 * (1 - (idle2-idle)/(total2-total))
    if net and net.keys() == net2.keys():
        for index, key in enumerate(("networkRx","networkTx")):
            deltas = [net2[n][index]-net[n][index] for n in net]
            if min(deltas) >= 0:
                result[key] = sum(deltas)/(end-start)
    return result

def disk():
    used, avail = map(int, command("df","-B1","--output=used,avail","/",timeout=1.5).splitlines()[-1].split())
    return {"disk": 100*used/(used+avail)}

def inventory():
    ids = command("docker","ps","-aq","--no-trunc","--filter","label=com.docker.compose.project=roamly-cloud",*${JSON.stringify(filters)},timeout=1.6).split()
    expected=set(${JSON.stringify(Object.values(inventory).flat())})
    if not ids:
        return {"containers":0, "containerAbnormal":len(expected), "containerRestarts":0, "_running":[]}
    if not all(re.fullmatch("[a-f0-9]{64}", i) for i in ids):
        return {}
    fmt = '{{.Id}} {{.State.Status}} {{if (index .State "Health")}}{{.State.Health.Status}}{{else}}none{{end}} {{.RestartCount}} {{.Name}} {{index .Config.Labels "com.docker.compose.service"}}'
    rows = [line.split() for line in command("docker","inspect","--type=container","--format",fmt,*ids,timeout=2).splitlines()]
    if len(rows) != len(ids):
        return {}
    missing=len(expected-{row[-1] for row in rows})
    rows = [(i,state,health,count,service) for i,state,health,count,name,service in rows
            if not (state=="exited" and service=="roamly-quota")]
    running = [i[:12] for i, state, health, count, service in rows if state == "running"]
    return {"containers": len(running), "_running": running,
            "containerRestarts":sum(int(count) for i, state, health, count, service in rows),
            "containerAbnormal":missing+sum(service=="roamly-quota" or state!="running" or health in ("unhealthy","starting")
                                            for i,state,health,count,service in rows)}

def stats():
    ids = command("docker","ps","-q","--filter","label=com.docker.compose.project=roamly-cloud",*${JSON.stringify(filters)},timeout=1.6).split()
    if not ids or not all(re.fullmatch("[a-f0-9]{12}", i) for i in ids):
        return {}
    rows = command("docker","stats","--no-stream","--format","{{.ID}} {{.MemUsage}}",*ids,timeout=4.5)
    values = {}
    for line in rows.splitlines():
        ident, usage = line.split(" / ",1)[0].split()
        parsed = re.fullmatch(r"([0-9]+(?:\.[0-9]+)?)([kmgtpe]?)(i?)b",usage.lower())
        if not parsed:
            return {}
        amount, scale, binary = parsed.groups()
        values[ident[:12]] = float(amount)*(1024 if binary else 1000)**" kmgtpe".index(scale or " ")
    return {"_memory": values}

def prometheus():
    fmt = "{{range .NetworkSettings.Networks}}{{println .IPAddress}}{{end}}"
    ips = command("docker","inspect","--format",fmt,scoped_id("prometheus"),timeout=1.5).split()
    ip = ipaddress.IPv4Address(ips[0])
    if not ip.is_private or ip.is_loopback or ip.is_link_local:
        return {}
    # A missing timer or empty denominator is not a measured zero. For the error
    # ratio only, classify every observed HTTP status as an error or non-error.
    q = {
      "heap": 'sum(jvm_memory_used_bytes{area="heap"})',
      "dbActive": 'sum(hikaricp_connections_active)',
      "dbPending": 'sum(hikaricp_connections_pending)',
      "rate5xx": '100*sum(rate(http_server_requests_seconds_count{status=~"5.."}[5m]) or 0*rate(http_server_requests_seconds_count{status=~"[1-46-9].."}[5m]))/sum(rate(http_server_requests_seconds_count{status=~"[1-9].."}[5m]))',
      "p95": '1000*histogram_quantile(0.95,sum by(le)(rate(http_server_requests_seconds_bucket[5m])))',
      "model": 'min(roamly_voice_model_status>=0)',
      "modelErrors": 'sum(increase(roamly_voice_requests_total{result="failed"}[5m]))',
      "modelLatency": '1000*sum(rate(roamly_voice_request_duration_seconds_sum[5m]))/sum(rate(roamly_voice_request_duration_seconds_count[5m]))',
      "modelSuccessRate": '100*sum(increase(roamly_voice_requests_total{result="ok"}[5m]))/sum(increase(roamly_voice_requests_total[5m]))',
      "tokens": 'sum(increase(roamly_voice_tokens_total[1h]))',
      "version": 'min(roamly_voice_policy_revision)',
      "configErrors": 'sum(increase(roamly_voice_policy_ack_errors_total[5m]))',
      "releasePending": 'max(roamly_voice_release_unconfirmed>=0)',
      "up": 'min by(job)(up and (time()-timestamp(up)<60))',
      "scrapeMs": '1000*max by(job)(scrape_duration_seconds)',
    }
    from urllib.parse import urlencode
    query = " or ".join('label_replace(('+expr+'),"observation","'+name+'","job",".*")' for name,expr in q.items())
    conn = http.client.HTTPConnection(str(ip),9090,timeout=2.2)
    try:
        conn.request("POST","/api/v1/query",urlencode({"query":query,"timeout":"2s"}),
                     {"Content-Type":"application/x-www-form-urlencoded"})
        response = conn.getresponse()
        if response.status != 200:
            return {}
        data = json.loads(response.read(131072))
    finally:
        conn.close()
    if data.get("status") != "success":
        return {}
    targets = {}
    result = {"_targets":targets}
    for row in data["data"]["result"]:
        labels = row["metric"]
        name = labels.get("observation")
        job = labels.get("job")
        value = float(row["value"][1])
        if name not in q or not math.isfinite(value) or value < 0:
            continue
        if name in ("up","scrapeMs"):
            if job in jobs:
                targets.setdefault(job,{})[name] = value
        else:
            result[name] = value
    return result

result = {}
with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
    tasks = [pool.submit(fn) for fn in (host,disk,inventory,stats,prometheus)]
    for task in tasks:
        try:
            result.update(task.result())
        except Exception:
            # Keep independent measurements on partial source failure.
            pass
running = result.pop("_running",None)
memory = result.pop("_memory",None)
if running and memory and set(running) == memory.keys():
    result["containerMemory"] = round(sum(memory.values()))
print(json.dumps(result,allow_nan=False))
`;

function collect() {
  return new Promise((resolve) => {
    const proc = execFile(
      "ssh",
      [...options(cloud), login(cloud), "python3", "-IB", "-"],
      {
        timeout: 7500,
        killSignal: "SIGKILL",
        windowsHide: true,
        maxBuffer: 64 * 1024,
      },
      (error, stdout) => {
        if (error) return resolve({});
        try {
          const data = JSON.parse(stdout);
          resolve(data && typeof data === "object" ? data : {});
        } catch {
          resolve({});
        }
      },
    );
    proc.stdin?.on("error", () => resolve({}));
    proc.stdin?.end(program);
  });
}

export async function sample() {
  const values = await collect();
  const checkedAt = new Date().toISOString();
  const metrics = Object.entries(units)
    .filter(([name]) => Number.isFinite(values[name]) && values[name] >= 0)
    .map(([name, unit]) => ({ name, value: values[name], unit, checkedAt }));
  const services = jobs.map((name) => {
    const target = values._targets?.[name];
    const status =
      target?.up === 1 ? "UP" : target?.up === 0 ? "DOWN" : "UNKNOWN";
    const latencyMs =
      status !== "UNKNOWN" && Number.isFinite(target?.scrapeMs)
        ? Math.round(target.scrapeMs)
        : null;
    const detail =
      status === "UNKNOWN"
        ? "暂无新鲜的 Prometheus 采集结果"
        : status === "UP"
          ? "Prometheus 抓取正常，延迟为采集耗时"
          : "Prometheus 抓取失败";
    return { name, status, latencyMs, detail, checkedAt };
  });
  const degraded =
    services.some((s) => s.status === "DOWN") ||
    values.containerAbnormal > 0 ||
    values.releasePending > 0 ||
    values.model === 0;
  const incomplete =
    services.some((s) => s.status === "UNKNOWN") ||
    ["cpu", "disk", "memory", "containers", "containerMemory"].some(
      (key) => !Number.isFinite(values[key]),
    );
  return {
    status: degraded ? "DEGRADED" : incomplete ? "UNKNOWN" : "UP",
    checkedAt,
    services,
    metrics,
  };
}
