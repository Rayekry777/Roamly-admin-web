import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { isIPv4 } from "node:net";
import { URL } from "node:url";

const local = new URL("../.roamly-local.json", import.meta.url);
const legacy = {
  sshKey: join(homedir(), ".ssh", "streamora_vm"),
  sshUser: "ub001",
  environment: "",
};
const settings = existsSync(local)
  ? JSON.parse(readFileSync(local, "utf8"))
  : {
      cloud: { ...legacy, host: "192.168.126.129", gatewayPort: 18080 },
      mono: { ...legacy, host: "192.168.126.200" },
      inventory: JSON.parse(
        readFileSync(new URL("./inventory.json", import.meta.url), "utf8"),
      ),
    };
export const { cloud, mono, inventory } = settings;
export const profiles = [cloud, mono].filter(Boolean);
for (const target of profiles) {
  if (
    !isIPv4(target.host) ||
    !/^[a-z_][a-z0-9_-]*$/.test(target.sshUser) ||
    !/^[a-z0-9-]{0,40}$/.test(target.environment)
  )
    throw new Error("无效的本机部署目标");
}
if (
  !Number.isInteger(cloud.gatewayPort) ||
  cloud.gatewayPort < 1024 ||
  cloud.gatewayPort > 65535
)
  throw new Error("无效网关端口");
export const gateway = "http://" + cloud.host + ":" + cloud.gatewayPort;
export const login = (target) => target.sshUser + "@" + target.host;
export const options = (target) => [
  "-o",
  "BatchMode=yes",
  "-o",
  "StrictHostKeyChecking=yes",
  "-o",
  "ConnectTimeout=4",
  ...(target.sshKey ? ["-o", "IdentitiesOnly=yes", "-i", target.sshKey] : []),
];
export const scope = (target) =>
  "ENVIRONMENT=" +
  JSON.stringify(target.environment) +
  "\nMONO=" +
  (target === mono ? "True" : "False") +
  String.raw`
def scoped_id(name):
    import subprocess
    filters=["--filter","label=com.docker.compose.project=roamly-cloud","--filter","label=com.docker.compose.service="+name]
    if ENVIRONMENT:
        filters+=["--filter","label=io.roamly.environment="+ENVIRONMENT]
    ids=subprocess.check_output(["docker","ps","-q","--no-trunc",*filters],text=True,timeout=2).split()
    if len(ids)!=1:raise ValueError("missing service")
    return ids[0]
`;
export const filters = cloud.environment
  ? ["--filter", "label=io.roamly.environment=" + cloud.environment]
  : [];
