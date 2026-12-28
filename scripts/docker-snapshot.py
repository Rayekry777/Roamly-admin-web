"""远端只读采样。仅在 SSH 标准输入执行，不输出容器环境、启动参数或挂载路径。"""
import json
import re
import subprocess
from datetime import datetime, timezone


def docker(*args, timeout=2):
    return subprocess.check_output(["docker", *args], text=True, timeout=timeout,
                                   stderr=subprocess.DEVNULL).splitlines()


def snapshot():
    filters = (["--filter","name=^/roamly-sql-dev$","--filter","name=^/roamly-redis-dev$"] if MONO
               else ["--filter","label=com.docker.compose.project=roamly-cloud"])
    if ENVIRONMENT:
        filters += ["--filter","label=io.roamly.environment="+ENVIRONMENT]
    ids = docker("ps", "-aq", "--no-trunc", *filters)
    if not all(re.fullmatch("[0-9a-f]{64}", i) for i in ids):
        raise ValueError("invalid Docker id")
    if not ids:
        return {"rows": [], "stats": True}
    # 保留已退出、暂停、重启中的容器。独立检查运行态与 Docker 健康检查。
    fields = [
        ".Id", ".Name", ".State.Status", 'if (index .State "Health")}}{{.State.Health.Status}}{{else}}none{{end',
        ".State.ExitCode", ".RestartCount", ".State.StartedAt", ".State.FinishedAt",
        "index .Config.Labels \"com.docker.compose.service\"",
        "index .Config.Labels \"com.docker.compose.project\"",
        "json .NetworkSettings.Ports",
    ]
    fmt = "\t".join("{{"+field+"}}" for field in fields)
    rows = []
    for line in docker("inspect", "--type=container", "--format", fmt, *ids):
        key, name, state, health, exit_code, restarts, started, finished, service, project, ports = line.split("\t")
        if (MONO and name not in ("/roamly-sql-dev","/roamly-redis-dev")) or (not MONO and project!="roamly-cloud"):
            continue
        bindings = sorted({p["HostPort"] + " → " + target for target, links in
                           (json.loads(ports) or {}).items() for p in links or []})
        rows.append(dict(id=key[:12], name=name.lstrip("/"), state=state, health=health,
                         exitCode=int(exit_code) if state=="exited" else None, restarts=int(restarts),
                         started=started if not started.startswith("0001") else None,
                         finished=finished if not finished.startswith("0001") else None,
                         service="" if service=="<no value>" else service,
                         project="" if project=="<no value>" else project, ports=bindings, cpu=None, memory=None))
    stats = {}
    try:
        running = [row["id"] for row in rows if row["state"]=="running"]
        for line in (docker("stats","--no-stream","--no-trunc","--format",
                           "{{.ID}}\t{{.CPUPerc}}\t{{.MemUsage}}",*running,timeout=4) if running else []):
            key, cpu, memory = line.split("\t")
            stats[key[:12]] = (cpu, memory)
    except (ValueError,subprocess.SubprocessError):
        pass
    for row in rows:
        if row["state"]=="running" and row["id"] in stats:
            row["cpu"], row["memory"] = stats[row["id"]]
    return {"rows": sorted(rows,key=lambda r:r["name"]),
            "stats": all(r["cpu"] is not None for r in rows if r["state"]=="running")}


result = snapshot()
result["checkedAt"] = datetime.now(timezone.utc).isoformat()
print(json.dumps(result))
