import console from "node:console";
import { execFile, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  cloud,
  mono,
  inventory,
  options,
  profiles,
  login,
  scope,
} from "./targets.mjs";
import { createServer, isIPv4 } from "node:net";
import { URL } from "node:url";

const docker = readFileSync(
  new URL("./docker-snapshot.py", import.meta.url),
  "utf8",
);
const nacos = readFileSync(
  new URL("./nacos-snapshot.py", import.meta.url),
  "utf8",
);
const fail = () =>
  Object.assign(new Error("采集失败，请检查 SSH、容器和读取权限"), {
    status: 503,
    code: "COLLECT_FAILED",
  });

function read(host, program) {
  return new Promise((resolve, reject) => {
    const proc = execFile(
      "ssh",
      [...options(host), login(host), "python3", "-IB", "-"],
      {
        windowsHide: true,
        timeout: 8000,
        killSignal: "SIGKILL",
        maxBuffer: 1024 * 1024,
      },
      (err, out) => {
        if (err) return reject(fail());
        try {
          resolve(JSON.parse(out));
        } catch {
          reject(fail());
        }
      },
    );
    proc.stdin.on("error", () => reject(fail()));
    proc.stdin.end(scope(host) + program);
  });
}

export function sampler(fetchSample, ttl = 10000) {
  let pending,
    last,
    expires = 0;
  return async () => {
    if (last && Date.now() < expires) return last;
    pending ??= fetchSample()
      .then((result) => {
        last = result;
        expires = Date.now() + ttl;
        return last;
      })
      .finally(() => {
        pending = undefined;
      });
    return pending;
  };
}
const collectors = new Map(
  profiles.map((target) => [target, sampler(() => read(target, docker))]),
);
const lastSeen = new Map();
export function reconcile(rows, local = false) {
  const expected = local ? { core: ["mysql", "redis"] } : inventory;
  const groups = Object.fromEntries(
    Object.entries(expected).flatMap(([key, list]) =>
      list.map((s) => [s, key]),
    ),
  );
  const result = rows.map((row) => {
    const service = local
      ? row.name === "roamly-sql-dev"
        ? "mysql"
        : "redis"
      : row.service;
    return { ...row, service, group: groups[service] };
  });
  for (const service of Object.keys(groups)) {
    if (result.some((r) => r.service === service)) continue;
    const name = local
      ? service === "mysql"
        ? "roamly-sql-dev"
        : "roamly-redis-dev"
      : "roamly-cloud-" + service + "-1";
    result.push({
      id: "missing-" + name,
      name,
      service,
      group: groups[service],
      project: local ? "" : "roamly-cloud",
      state: "missing",
      health: "none",
      ports: [],
      restarts: null,
      started: null,
      finished: null,
      cpu: null,
      memory: null,
      exitCode: null,
    });
  }
  return result;
}
export async function fleet(localOnly = false, sources = collectors) {
  return Promise.all(
    profiles
      .filter((t) => !localOnly || t === mono)
      .map(async (target) => {
        const { host } = target,
          local = target === mono;
        try {
          const snapshot = await sources.get(target)();
          if (!Array.isArray(snapshot.rows)) throw fail();
          const rows = reconcile(snapshot.rows, local);
          lastSeen.set(target, snapshot.checkedAt);
          return { host, local, online: true, ...snapshot, rows };
        } catch {
          return {
            host,
            local,
            online: false,
            rows: [],
            stats: false,
            checkedAt: lastSeen.get(target) ?? null,
          };
        }
      }),
  );
}
const fetchNacos = sampler(() => read(cloud, nacos), 15000);
export async function nacosInfo() {
  const { namespace, services, configs, checkedAt } = await fetchNacos();
  return { namespace, services, configs, checkedAt };
}

// 控制台自带独立登录。仅向本机回环地址转发经 Docker 核实的 Nacos 控制台，不代理管理凭据。
let tunnel,
  opening,
  generation = 0;
const consoles = {
  nacos: [8080, "/"],
  grafana: [3000, "/"],
  "xxl-job-admin": [8080, "/xxl-job-admin/"],
};
const audit = (action, kind, actor) =>
  console.info(
    JSON.stringify({
      action,
      kind,
      actor,
      host: cloud.host,
      time: new Date().toISOString(),
    }),
  );
export function closeConsole() {
  generation++;
  if (tunnel) {
    audit("console-close", tunnel.kind, tunnel.actor);
    globalThis.clearTimeout(tunnel.timer);
    tunnel.child.kill();
    tunnel = undefined;
  }
}
function freePort() {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once("error", () => reject(fail()));
    s.listen(0, "127.0.0.1", () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
  });
}
async function createTunnel(kind, actor) {
  closeConsole();
  const ticket = generation;
  const [destination, path] = consoles[kind];
  const { address } = await read(
    cloud,
    `
import subprocess,json,socket
ip=subprocess.check_output(["docker","inspect","--type=container","-f",'{{(index .NetworkSettings.Networks "roamly-cloud_default").IPAddress}}',scoped_id("${kind}")],text=True,timeout=2).strip()
with socket.create_connection((ip,${destination}),timeout=2):
    print(json.dumps(dict(address=ip)))
`,
  );
  if (
    !isIPv4(address) ||
    !/^172\.(1[6-9]|2\d|3[01])\./.test(address) ||
    ticket !== generation
  )
    throw fail();
  const port = await freePort();
  return new Promise((resolve, reject) => {
    const child = spawn(
      "ssh",
      [
        ...options(cloud),
        "-T",
        "-o",
        "ExitOnForwardFailure=yes",
        "-L",
        "127.0.0.1:" + port + ":" + address + ":" + destination,
        login(cloud),
        "echo READY; sleep 900",
      ],
      { stdio: ["ignore", "pipe", "ignore"], windowsHide: true },
    );
    const timeout = globalThis.setTimeout(() => {
      child.kill();
      reject(fail());
    }, 5000);
    function ended() {
      globalThis.clearTimeout(timeout);
      if (tunnel?.child === child) {
        globalThis.clearTimeout(tunnel.timer);
        audit("console-exit", kind, actor);
        tunnel = undefined;
      }
      reject(fail());
    }
    child.once("error", ended);
    child.once("exit", ended);
    child.stdout.once("data", (data) => {
      if (ticket !== generation || data.toString().trim() !== "READY") {
        child.kill();
        return ended();
      }
      globalThis.clearTimeout(timeout);
      const expires = Date.now() + 900000;
      const info = {
        url: "http://127.0.0.1:" + port + path,
        expiresAt: new Date(expires).toISOString(),
      };
      const timer = globalThis.setTimeout(closeConsole, 900000);
      timer.unref();
      tunnel = { address, child, expires, info, timer, actor, kind };
      audit("console-open", kind, actor);
      resolve(info);
    });
  });
}
export function openConsole(kind = "nacos", actor = "local") {
  if (!Object.hasOwn(consoles, kind) || opening) throw fail();
  opening = createTunnel(kind, actor).finally(() => {
    opening = undefined;
  });
  return opening;
}
