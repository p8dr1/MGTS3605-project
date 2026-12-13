#!/usr/bin/env python3
"""Personal, read-only SJTU Canvas client. No secrets or responses are cached."""
import argparse
import getpass
import json
import pathlib
import os
import re
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request

BASE = "https://oc.sjtu.edu.cn"
HERE = pathlib.Path(__file__).resolve().parent
if os.name == "nt":
    sys.path.insert(0, str(HERE))
    from wincred import credential

HELPER = HERE / ".keychain"
ALLOWED = re.compile(r"/api/v1/(users/self/profile|courses|courses/[0-9]+/(files|folders|modules|discussion_topics|assignments)|courses/[0-9]+/files/[0-9]+|courses/[0-9]+/modules/[0-9]+/items|announcements)$")


def validate_url(url):
    parts = urllib.parse.urlsplit(url)
    if (parts.scheme != "https" or parts.netloc != "oc.sjtu.edu.cn"
            or parts.fragment or not ALLOWED.fullmatch(parts.path)):
        raise ValueError("拒绝请求：目标不在交大 Canvas 只读接口清单内。")
    if any(k.lower() in {"access_token", "authorization"}
           for k, _ in urllib.parse.parse_qsl(parts.query)):
        raise ValueError("拒绝在 URL 中携带令牌。")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # Never forward credentials through redirects, even to another Canvas host.
        return None


class DownloadRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        parts = urllib.parse.urlsplit(newurl)
        if parts.scheme != "https" or parts.netloc not in {"oc.sjtu.edu.cn", "s3.jcloud.sjtu.edu.cn", "331a60d07b0a4ac5b121dba66bf2b863-files.s3.jcloud.sjtu.edu.cn"}:
            raise RuntimeError("拒绝向未经验证的下载域名跳转。")
        return urllib.request.Request(newurl, method="GET")


def request(url, token):
    validate_url(url)
    req = urllib.request.Request(url, headers={
        "Authorization": "Bearer " + token, "Accept": "application/json"
    }, method="GET")
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=30) as response:
            payload = json.load(response)
            return payload, response.headers.get("Link", "")
    except urllib.error.HTTPError as exc:
        reason = {401: "令牌无效或已过期，请重新填写。", 403: "此令牌没有读取所需资料的权限。"}.get(exc.code, "Canvas 暂时无法处理请求。")
        raise RuntimeError(f"Canvas HTTP {exc.code}：{reason}") from None
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
        raise RuntimeError("Canvas 连接失败或返回了非 JSON 内容；未保存响应。") from None


def collect(path, params, token):
    url = BASE + "/api/v1/" + path + "?" + urllib.parse.urlencode(params, doseq=True)
    rows, seen = [], set()
    while url:
        if url in seen or len(seen) >= 100:
            raise RuntimeError("分页异常或超过 100 页，未将部分结果当作完整结果输出。")
        seen.add(url)
        payload, links = request(url, token)
        if not isinstance(payload, list):
            return payload
        rows.extend(payload)
        match = re.search(r'<([^>]+)>;\s*rel="next"', links)
        url = match.group(1) if match else None
    return rows


def build_helper():
    if not HELPER.exists() or HELPER.stat().st_mtime < (HERE / "keychain.swift").stat().st_mtime:
        subprocess.run(["/usr/bin/swiftc", str(HERE / "keychain.swift"), "-o", str(HELPER)], check=True)
        HELPER.chmod(0o700)


def app_keychain(action, value=None):
    slot = os.environ.get("HYPERKNOW_CANVAS_SLOT", "")
    if not re.fullmatch(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", slot):
        raise RuntimeError("学习助手的本机凭证位置无效。")
    if os.name == "nt":
        return credential(action, slot, value)
    build_helper()
    result = subprocess.run([str(HELPER), action, slot], input=value, capture_output=True)
    if result.returncode:
        raise RuntimeError("无法访问学习助手的 macOS 钥匙串项目，请检查本机钥匙串授权后重试。")
    return result.stdout


def token_from_keychain():
    if os.environ.get("HYPERKNOW_CANVAS_SLOT"):
        return app_keychain("read").decode()
    if os.name == "nt":
        return credential("read", "cli").decode()
    build_helper()
    proc = subprocess.run([str(HELPER), "read"], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if proc.returncode:
        raise RuntimeError("无法读取 Canvas 钥匙串项。请先自行运行 setup；若系统弹出授权提示，请在本机处理。")
    return proc.stdout.decode().strip()


def download_file(info, destination):
    """Download one accessible file from the verified Canvas response."""
    url = info["url"]
    parts = urllib.parse.urlsplit(url)
    if parts.scheme != "https" or parts.netloc != "oc.sjtu.edu.cn":
        raise RuntimeError("下载地址不是交大 Canvas HTTPS 地址，已停止。")
    target = destination.expanduser().resolve()
    if target.exists() or not target.parent.is_dir():
        raise RuntimeError("目标已存在或父目录不存在；不会覆盖。")
    temporary = None
    try:
        # Canvas supplies a signed download URL. Never send the API bearer here.
        with urllib.request.build_opener(DownloadRedirect()).open(url, timeout=60) as response:
            with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as out:
                temporary = pathlib.Path(out.name)
                size = 0
                while chunk := response.read(1024 * 1024):
                    out.write(chunk)
                    size += len(chunk)
        if size != info["size"]:
            raise RuntimeError("下载字节数与 Canvas 元数据不符，未保存目标文件。")
        if os.name == "nt":
            os.rename(temporary, target)  # Fails if the target already exists on Windows.
        else:
            os.link(temporary, target)
        return {"path": str(target), "bytes": size, "source_name": info["display_name"]}
    except (urllib.error.URLError, TimeoutError):
        raise RuntimeError("课件下载失败或遇到重定向；未输出带凭据的下载地址。") from None
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("setup", help="用户在本机隐藏输入令牌，验证后存入钥匙串")
    sub.add_parser("profile", help="验证当前身份，仅返回用户 ID 和姓名")
    sub.add_parser("courses", help="列出可访问课程")
    p = sub.add_parser("download", help="下载指定课程文件，不覆盖现有文件")
    p.add_argument("course", type=int)
    p.add_argument("file", type=int)
    p.add_argument("destination", type=pathlib.Path)
    p.add_argument("--assignment", type=int, help="文件未列于课程文件中时，核对其属于该课程此作业的附件")
    for name in ("files", "folders", "modules", "announcements", "assignments"):
        p = sub.add_parser(name)
        p.add_argument("course", type=int)
    p = sub.add_parser("module-items", help="读取指定课程章节中的资料链接")
    p.add_argument("course", type=int)
    p.add_argument("module", type=int)
    args = parser.parse_args()
    if args.command == "setup":
        if not sys.stdin.isatty():
            raise RuntimeError("setup 必须由用户在交互终端运行；不接受命令行、文件或管道提供令牌。")
        if os.name == "nt":
            print("将令牌保存到当前用户的 Windows 凭据管理器。")
        else:
            build_helper()
            print("将令牌保存到本机 macOS 钥匙串（不启用 iCloud 同步）。")
        print("先向 https://oc.sjtu.edu.cn 验证身份；此工具仅发送 GET 请求。")
        if input("确认保存并用于以后的 Canvas 查询？输入 yes：").strip() != "yes":
            print("已取消，未读取或保存令牌。")
            return
        token = getpass.getpass("粘贴新 Canvas Token（输入不回显）：").strip()
        if not token or len(token) > 8000 or any(c.isspace() for c in token):
            raise RuntimeError("令牌格式无效。")
        profile, _ = request(BASE + "/api/v1/users/self/profile", token)
        if not isinstance(profile, dict) or not profile.get("id"):
            raise RuntimeError("身份验证返回异常，未保存令牌。")
        if os.name == "nt":
            credential("save", "cli", token.encode())
        else:
            proc = subprocess.run([str(HELPER), "save"], input=token.encode(), capture_output=True)
            if proc.returncode:
                raise RuntimeError("钥匙串保存失败；未写入明文文件。")
        print(json.dumps({"configured": True, "user_id": profile["id"], "name": profile.get("name")}, ensure_ascii=False))
        return
    token = token_from_keychain()
    if args.command == "download":
        rows = collect(f"courses/{args.course}/files", {"per_page": 100}, token)
        matches = [row for row in rows if row.get("id") == args.file]
        if not matches and args.assignment is not None:
            assignments = collect(f"courses/{args.course}/assignments", {"per_page": 100}, token)
            linked = [a for a in assignments if a.get("id") == args.assignment
                and not a.get("locked_for_user")
                and re.search(rf"https://oc\.sjtu\.edu\.cn/(?:api/v1/)?courses/{args.course}/files/{args.file}(?=[/?\"'&<\s]|$)", a.get("description") or "")]
            if len(linked) != 1:
                raise RuntimeError("无法核实该文件属于指定课程作业。")
            info, _ = request(BASE + f"/api/v1/courses/{args.course}/files/{args.file}", token)
            if isinstance(info, dict) and info.get("id") == args.file:
                matches = [info]
        if len(matches) != 1 or matches[0].get("locked_for_user"):
            raise RuntimeError("文件不存在于此课程可访问文件列表中。")
        print(json.dumps(download_file(matches[0], args.destination), ensure_ascii=False))
        return
    params = {"per_page": 100}
    if args.command == "profile":
        payload, _ = request(BASE + "/api/v1/users/self/profile", token)
        result = {k: payload.get(k) for k in ("id", "name")}
    else:
        if args.command == "courses":
            path = "courses"
            params["include[]"] = ["term"]
        elif args.command == "module-items":
            path = f"courses/{args.course}/modules/{args.module}/items"
        elif args.command == "announcements":
            path = "announcements"
            params.update({"context_codes[]": [f"course_{args.course}"], "start_date": "2000-01-01", "end_date": "2100-01-01"})
        else:
            path = f"courses/{args.course}/{args.command}"
            if args.command == "assignments":
                params["include[]"] = ["submission"]
        result = collect(path, params, token)
        # File URLs may contain download verifiers; report the normal Canvas UI link instead.
        fields = {
            "courses": ("id", "name", "course_code", "workflow_state", "term"),
            "files": ("id", "display_name", "filename", "folder_id", "created_at", "updated_at", "size", "locked_for_user", "hidden_for_user"),
            "folders": ("id", "name", "parent_folder_id", "files_count", "folders_count"),
            "modules": ("id", "name", "items_count", "position"),
            "module-items": ("id", "title", "position", "type", "content_id", "page_url", "external_url", "html_url"),
            "assignments": ("id", "name", "description", "created_at", "updated_at", "due_at", "unlock_at", "lock_at", "published", "locked_for_user", "lock_explanation", "submission_types", "allowed_extensions", "points_possible", "html_url", "has_submitted_submissions", "submission"),
            "announcements": ("id", "title", "message", "posted_at", "html_url")
        }[args.command]
        result = [{k: row[k] for k in fields if k in row} for row in result]
        if args.command == "courses":
            for row in result:
                if isinstance(row.get("term"), dict):
                    row["term"] = {k: row["term"].get(k) for k in ("id", "name", "start_at", "end_at")}
        if args.command == "files":
            for row in result:
                row["html_url"] = f"{BASE}/courses/{args.course}/files/{row['id']}"
        if args.command == "assignments":
            for row in result:
                if isinstance(row.get("submission"), dict):
                    row["submission"] = {k: row["submission"].get(k) for k in
                        ("workflow_state", "submitted_at", "late", "missing", "excused", "attempt")}
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, ValueError, subprocess.CalledProcessError) as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
    except (KeyboardInterrupt, EOFError):
        print("已取消。", file=sys.stderr)
        sys.exit(1)
