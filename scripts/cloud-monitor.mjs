import {
  fleet,
  nacosInfo,
  openConsole,
  closeConsole,
} from "./infrastructure.mjs";
import { localSample, localPing } from "./mono-monitor.mjs";
import { execFile } from "node:child_process";
import { cloud, login, options, gateway, scope } from "./targets.mjs";
import { Buffer } from "node:buffer";
import { URL, URLSearchParams } from "node:url";
import { performance } from "node:perf_hooks";
import { sample } from "./cloud-observations.mjs";

const origin = "http://127.0.0.1:5174";

const paths = new Map([
  ["/api/health/summary", "GET"],
  ["/api/containers", "GET"],
  ["/api/nacos", "GET"],
  ["/api/nacos/console", "POST"],
  ["/api/grafana/console", "POST"],
  ["/api/xxl-job-admin/console", "POST"],
  ["/api/close/console", "POST"],
  ["/api/metrics", "GET"],
  ["/api/diagnostics", "POST"],
  ["/api/logs", "GET"],
  ["/api/alerts", "GET"],
]);
const error = (status, code, message) =>
  Object.assign(new Error(message), { status, code });
const forbidden = () =>
  error(403, "FORBIDDEN", "仅允许本机已登录的平台管理员访问运行监控");
const unavailable = () =>
  error(
    503,
    "MONITOR_UNAVAILABLE",
    "微服务监控暂不可用，请检查 SSH 与采集服务",
  );
const invalid = () =>
  error(400, "INVALID_QUERY", "请核对目标服务、追踪编号与查询范围");

// 本地联调用已登录的云端会话。每次向 identity 核对账号，令牌不进入 SSH 或日志。
export async function authorize(
  auth,
  send = globalThis.fetch,
  mono = false,
  diagnostic = false,
) {
  if (typeof auth !== "string" || !/^Bearer [^\s]{1,2048}$/.test(auth))
    throw error(401, "LOGIN_REQUIRED", "请登录当前环境管理端");
  const r = await send(
    (mono ? "http://127.0.0.1:8081" : gateway + "/api") + "/v1/admin/auth/me",
    {
      headers: { Authorization: auth },
      redirect: "error",
      signal: globalThis.AbortSignal.timeout(2200),
    },
  );
  if (r.status === 401) throw error(401, "LOGIN_REQUIRED", "管理员会话已过期");
  if (r.status === 403) throw forbidden();
  if (!r.ok) throw unavailable();
  const { code, data } = await r.json();
  if (
    code !== "OK" ||
    data?.role !== "PLATFORM_ADMIN" ||
    data.status !== "ACTIVE" ||
    data.forcePasswordChange !== false ||
    !Array.isArray(data.permissions) ||
    !data.permissions.includes(
      mono
        ? diagnostic
          ? "admin:diagnostic:read"
          : "admin:monitor:read"
        : diagnostic
          ? "DIAGNOSTIC_READ"
          : "MONITOR_READ",
    )
  )
    throw forbidden();
  return String(data.id ?? data.username ?? "local");
}

export function logQuery(params) {
  const service = (params.get("service") || "").replace(/^roamly-/, "");
  const trace = params.get("traceId") || "";
  const minutes = Number(params.get("minutes") || 10);
  const limit = Number(params.get("limit") || 100);
  if (
    !/^(gateway|identity|merchant|platform|trade|content|product|finance|support|discovery|voice|seata-server|alertmanager)$/.test(
      service,
    ) ||
    !/^[a-zA-Z0-9._:-]{0,128}$/.test(trace) ||
    !Number.isInteger(minutes) ||
    minutes < 1 ||
    minutes > 60 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 500
  )
    throw invalid();
  const query =
    '{service="' + service + '"}' + (trace ? ' |= "' + trace + '"' : "");
  return new URLSearchParams({
    query,
    limit: String(limit),
    since: minutes + "m",
    direction: "backward",
  }).toString();
}

// 只取活动事件的白名单字段。日志在业务机完成脱敏再经 SSH 返回，浏览器不能指定主机、端口、命令或 LogQL。
const remoteReader = String.raw`
import json,subprocess,urllib.request,ipaddress,re,datetime,base64
params=base64.b64decode('QUERY_B64').decode()
is_log=bool(params)
name='loki' if is_log else 'alertmanager'
address=subprocess.check_output(['docker','inspect',scoped_id(name),'--format','{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}'],text=True,timeout=2).strip()
addr=ipaddress.IPv4Address(address)
if not addr.is_private or addr.is_loopback: raise ValueError('network')
suffix=':3100/loki/api/v1/query_range?'+params if is_log else ':9093/api/v2/alerts?active=true&silenced=false&inhibited=false&unprocessed=false'
with urllib.request.build_opener(urllib.request.ProxyHandler({})).open('http://'+address+suffix,timeout=3) as response:
 data=json.loads(response.read(2_000_000))
def clean(raw):
 if re.search(r'(?i)authorization|bearer |passwd|password|cookie|secret|api[ _-]?key|token|session|prompt|messages?|access[ _-]?key|credentials|sk-[a-z0-9_-]+|eyJ[a-z0-9_-]+\.|密码|密钥|对话|用户输入|语音内容|手机号|用户地址|身份证|requestBody|responseBody|[?&]ticket=',raw):
  return '[含敏感字段，已隐藏]'
 raw=re.sub(r'\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+','[邮箱]',raw)
 raw=re.sub(r'(?:\+?86)?1[3-9]\d{9}|\d{15,18}[xX]?','[已隐藏]',raw)
 raw=re.sub(r'[\r\n\t]+',' ',raw)
 return raw[:500]
out=[]
if is_log:
 if data.get('status')!='success':raise ValueError('invalid response')
 for stream in data['data']['result']:
  svc=stream['stream']['service']
  if not re.fullmatch(r'[\w.-]{1,80}',svc):continue
  for ns,line in stream['values']:
   out.append(dict(time=datetime.datetime.fromtimestamp(int(ns)/1e9,datetime.timezone.utc).isoformat(timespec='milliseconds'),service=svc,message=clean(line)))
 out.sort(key=lambda item:item['time'],reverse=True)
else:
 for event in data:
  labels=event.get('labels',{})
  severity=labels.get('severity','warning').upper()
  source=labels.get('job') or labels.get('service') or labels.get('instance') or 'Alertmanager'
  out.append(dict(id=event['fingerprint'],title=clean(labels.get('alertname','Alertmanager')),detail=clean(source+' · '+event.get('annotations',{}).get('summary','')),status='FIRING',severity=severity,createdAt=event['startsAt'],ackBy=None))
print(json.dumps(out,ensure_ascii=False))
`;
function readRemote(query = "") {
  const input = remoteReader.replace(
    "QUERY_B64",
    Buffer.from(query).toString("base64"),
  );
  return new Promise((resolve, reject) => {
    const proc = execFile(
      "ssh",
      [...options(cloud), login(cloud), "python3 -"],
      { windowsHide: true, timeout: 7100, maxBuffer: 1500000 },
      (err, output) => {
        if (err) return reject(unavailable());
        try {
          resolve(JSON.parse(output));
        } catch {
          reject(unavailable());
        }
      },
    );
    proc.stdin.on("error", () => reject(unavailable()));
    proc.stdin.end(scope(cloud) + input);
  });
}

async function probe() {
  const t = performance.now();
  try {
    const r = await globalThis.fetch(gateway + "/api/v1/cities", {
      redirect: "error",
      signal: globalThis.AbortSignal.timeout(2500),
    });
    const body = await r.json();
    return {
      name: "业务入口",
      status: r.ok && body.code === "OK" ? "UP" : "DOWN",
      detail: "城市查询 HTTP " + r.status,
      latencyMs: Math.round(performance.now() - t),
      checkedAt: new Date().toISOString(),
    };
  } catch {
    return {
      name: "业务入口",
      status: "DOWN",
      detail: "网关城市查询不可用",
      latencyMs: null,
      checkedAt: new Date().toISOString(),
    };
  }
}

export function monitorData(collect = sample, ping = probe) {
  let current,
    pending,
    points = [];
  return async (route, params) => {
    if (collect === localSample && route === "/api/logs")
      throw error(
        404,
        "LOCAL_LOGS",
        "单体按轻量模式运行，日志请查看本机控制台",
      );
    if (collect !== localSample && route === "/api/alerts") return readRemote();
    if (route === "/api/logs") return readRemote(logQuery(params));
    if (
      route === "/api/diagnostics" ||
      !current ||
      Date.now() - Date.parse(current.checkedAt) >= 12000
    ) {
      pending ??= Promise.all([
        collect().catch(() => ({
          status: "UNKNOWN",
          checkedAt: new Date().toISOString(),
          metrics: [],
          services: [
            {
              name: "监控采集",
              status: "UNKNOWN",
              latencyMs: null,
              detail: "采集不可用，业务连通性单独探测",
              checkedAt: new Date().toISOString(),
            },
          ],
        })),
        ping(),
      ])
        .then(([health, entry]) => {
          if (entry.latencyMs !== null)
            health.metrics.push({
              name: "api",
              value: entry.latencyMs,
              unit: "ms",
              checkedAt: entry.checkedAt,
            });
          if (entry.status === "DOWN") health.status = "DOWN";
          health.services.push(entry);
          current = health;
          const valid = new Set(health.metrics.map((m) => m.name));
          // 新快照缺少的指标不能继续显示之前的正常值。
          points = points
            .filter(
              (m) =>
                valid.has(m.name) &&
                Date.parse(m.checkedAt) > Date.now() - 3600000,
            )
            .concat(health.metrics);
        })
        .finally(() => {
          pending = undefined;
        });
      await pending;
    }
    if (route === "/api/alerts")
      return current.services
        .filter((s) => s.status !== "UP")
        .map((s) => ({
          id: "mono-" + s.name,
          title: s.name + "异常",
          detail: s.detail,
          severity: s.status === "DOWN" ? "CRITICAL" : "WARNING",
          status: "FIRING",
          createdAt: s.checkedAt,
          read: false,
        }));
    return route === "/api/metrics" ? points : current;
  };
}

export function cloudPlugin() {
  const lookup = monitorData();
  return {
    name: "roamly-private-cloud-dev",
    enforce: "pre",
    configureServer(server) {
      server.httpServer?.once("close", closeConsole);
      server.middlewares.use(async (req, res, next) => {
        const send = (status, body) => {
          res.writeHead(status, {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
          });
          res.end(JSON.stringify(body));
        };
        if (
          req.headers.host !== "127.0.0.1:5174" ||
          (req.headers.origin && req.headers.origin !== origin) ||
          req.headers["sec-fetch-site"] === "cross-site"
        )
          return send(403, {
            code: "LOCAL_ONLY",
            message: "请从本机开发入口访问",
          });
        const mono = req.url?.startsWith("/mono/");
        if (!mono && !req.url?.startsWith("/api/")) return next();
        try {
          const { pathname, searchParams } = new URL(
            mono ? "/api/" + req.url.slice(6) : req.url,
            origin,
          );
          if (pathname.startsWith("/api/v1/")) return next();
          if (paths.get(pathname) !== req.method)
            return send(404, {
              code: "NOT_FOUND",
              message: "不支持的监控操作",
            });
          const actor = await authorize(
            req.headers.authorization,
            globalThis.fetch,
            mono,
            ["/api/diagnostics", "/api/logs"].includes(pathname),
          );
          if (
            ["/api/containers", "/api/nacos"].includes(pathname) ||
            pathname.endsWith("/console")
          ) {
            if (searchParams.size) throw invalid();
            if (mono && pathname !== "/api/containers") throw forbidden();
            if (pathname.endsWith("/console") && req.headers.origin !== origin)
              throw forbidden();
            const data =
              pathname === "/api/containers"
                ? await fleet(mono)
                : pathname === "/api/nacos"
                  ? await nacosInfo()
                  : pathname === "/api/close/console"
                    ? (closeConsole(), true)
                    : await openConsole(pathname.split("/")[2], actor);
            return send(200, { code: "OK", message: "查询成功", data });
          }
          const data = mono
            ? await localLookup(pathname, searchParams)
            : await lookup(pathname, searchParams);
          return send(200, { code: "OK", message: "查询成功", data });
        } catch (e) {
          const problem = e.status ? e : unavailable();
          send(problem.status, {
            code: problem.code,
            message: problem.message,
          });
        }
      });
    },
  };
}

const localLookup = monitorData(localSample, localPing);
