#!/usr/bin/env python3
"""Run the real bridge and client against synthetic HTTP and keychain responses in a test DATA_DIR."""
import os
from pathlib import Path
import runpy
import sys
from urllib.parse import urlsplit

root = Path(os.environ["DATA_DIR"])
target = Path(sys.argv[1]).resolve()
app = Path.cwd()
sys.path.insert(0, str(app / "tools/canvas"))
import canvas as client

users = {"fixture-account-one": 42, "fixture-account-two": 85}
operations = []

def record(operation):
    operations.append(operation)
    with (root / "calls").open("a") as out:
        print(operation, file=out)

def request(url, token):
    client.validate_url(url)
    path = urlsplit(url).path
    record(path)
    if token not in users:
        raise RuntimeError("Canvas HTTP 401：令牌无效或已过期。")
    account = users[token]
    if path.endswith("/profile"):
        return {"id":account}, ""
    if path.endswith("/courses"):
        if (root / "forbidden").exists():
            raise RuntimeError("Canvas HTTP 403：此令牌无权读取课程。")
        return [{"id":account, "name":"测试课程 "+str(account), "term":{"id":1,"name":"2026-2027 Fall",
                 "start_at":"2020-01-01", "end_at":"2035-01-01"}}], ""
    if path.endswith(("/files", "/assignments")):
        return [], ""
    raise AssertionError("Unknown fixture endpoint")

def keychain(action, value=None):
    slot = os.environ["HYPERKNOW_CANVAS_SLOT"]
    assert slot
    item = root / (slot + ".mock-item")
    record(action)
    if action == "save":
        assert operations == ["/api/v1/users/self/profile", "/api/v1/courses", "save"]
        item.write_text(str(users[value.decode()]))
    elif action == "delete":
        item.unlink(missing_ok=True)
    elif action == "read":
        return next(key for key, uid in users.items() if str(uid) == item.read_text()).encode()
    else:
        raise AssertionError("Unknown fixture keychain operation")
    return b""

client.request, client.app_keychain = request, keychain
sys.executable = str(Path(__file__).resolve())
sys.argv = sys.argv[1:]
if target == app / "tools/canvas/canvas.py":
    client.main()
else:
    assert target == app / "canvas/source.py"
    sys.path.insert(0, str(target.parent))
    runpy.run_path(str(target), run_name="__main__")
