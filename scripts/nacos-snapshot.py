"""仅读取 roamly-dev。认证和内容过滤均留在目标主机，不返回正文或令牌。"""
import ipaddress
import json
import subprocess
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


ip = subprocess.check_output(["docker", "inspect", "-f",
    '{{(index .NetworkSettings.Networks "roamly-cloud_default").IPAddress}}',
    scoped_id("nacos")], text=True, timeout=2).strip()
assert ipaddress.IPv4Address(ip).is_private
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
namespace = "roamly-dev"


def api(path, token=None, form=None):
    req = urllib.request.Request("http://"+ip+":8848/nacos/v3/"+path,
        data=urllib.parse.urlencode(form).encode() if form else None,
        headers={"Authorization":"Bearer "+token} if token else {})
    with opener.open(req, timeout=2) as res:
        result = json.load(res)
    if result.get("code",0) != 0:
        raise ValueError("Nacos query failed")
    return result


def pages(path, fields):
    rows = []
    for page in range(1, 51):
        query = urllib.parse.urlencode(dict(namespaceId=namespace,pageNo=page,pageSize=100))
        data = api(path+"?"+query, access)["data"]
        for item in data["pageItems"]:
            rows.append({key:item.get(key) for key in fields})
        if len(rows) >= data["totalCount"]:
            return rows
        if not data["pageItems"]:
            break
    raise ValueError("incomplete inventory")


access = api("auth/user/login", form={"username":"roamly-discovery",
    "password":(Path.home()/"roamly-cloud/credentials/nacos-client").read_text().strip()})["accessToken"]
result = {"namespace":namespace}
for key, path, fields in [
    ("services","admin/ns/service/list",["name","groupName","ipCount","healthyInstanceCount","clusterCount"]),
    ("configs","admin/cs/config/list",["dataId","groupName","type","appName"])]:
    try:
        result[key] = pages(path, fields)
    except (OSError, ValueError, KeyError):
        result[key] = None
result["checkedAt"] = datetime.now(timezone.utc).isoformat()
print(json.dumps(result))
