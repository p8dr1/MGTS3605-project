"""交大 Canvas → 作业上下文。网页请求只接受 Canvas ID，下载经只读客户端。"""
import argparse
import hashlib
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unicodedata
import uuid
import zipfile
from html.parser import HTMLParser
from pathlib import Path
from xml.etree import ElementTree as ET

sys.path.insert(0, str(Path(__file__).resolve().parent))
APP = Path(__file__).resolve().parents[1]
WORKSPACE_CLIENT = APP.parent.parent / "tools/canvas/canvas.py"
BUNDLED_CLIENT = APP / "tools/canvas/canvas.py"
CLIENT = (BUNDLED_CLIENT if os.environ.get("HYPERKNOW_CANVAS_SLOT") else
          Path(os.environ.get("SJTU_CANVAS_CLIENT", WORKSPACE_CLIENT if WORKSPACE_CLIENT.is_file() else BUNDLED_CLIENT)))
CACHE = Path(os.environ.get("DATA_DIR", APP / "data")).resolve() / "canvas"
BASE = "https://oc.sjtu.edu.cn"
MAX_FILE = 64 * 1024**2
MAX_TEXT = 200_000
DOC_TYPES = {".pdf", ".pptx", ".docx", ".ipynb", ".md", ".txt"}


def query(*args):
    if not CLIENT.is_file():
        raise ValueError("未找到交大只读客户端。请指定 SJTU_CANVAS_CLIENT。")
    utf8_args = ["-X", "utf8"] if os.name == "nt" else []
    result = subprocess.run([sys.executable, *utf8_args, str(CLIENT), *map(str, args)], capture_output=True, timeout=115)
    if result.returncode:
        reason = result.stderr.decode("utf-8", errors="replace").strip()
        if re.fullmatch(r"Canvas HTTP (401|403)：[^\n]{1,60}|当前 Windows 用户未保存该 Canvas 凭据，请重新连接。|无法访问当前用户的 Windows 凭据管理器（系统错误 [0-9]+）。", reason):
            raise ValueError(reason)
        raise ValueError("交大只读查询失败。请检查校园网络和本机 Canvas 客户端的连接状态。")
    return json.loads(result.stdout)


class Description(HTMLParser):
    def __init__(self, course):
        super().__init__()
        self.course, self.parts, self.links = course, [], {}
        self.active, self.skip = None, False

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag in ("script", "style"):
            self.skip = True
        if tag in ("p", "div", "br", "li", "h2", "h3"):
            self.parts.append("\n")
        if tag == "a":
            for field in ("href", "data-api-endpoint"):
                url = values.get(field) or ""
                match = re.match(rf"^(?:https://oc\.sjtu\.edu\.cn)?/(?:api/v1/)?courses/{self.course}/files/(\d+)(?:[/?#]|$)", url)
                if match:
                    self.active = match[1]
                    self.links.setdefault(self.active, "")
                    break

    def handle_endtag(self, tag):
        if tag == "a":
            self.active = None
        if tag in ("script", "style"):
            self.skip = False
        if tag in ("p", "li", "div"):
            self.parts.append("\n")

    def handle_data(self, data):
        if self.skip:
            return
        self.parts.append(data)
        if self.active:
            self.links[self.active] += data


def positive(value):
    if not re.fullmatch(r"[1-9][0-9]{0,15}", str(value)):
        raise ValueError("课程或文件编号无效。")
    return str(value)


def course_rows(rows):
    if not isinstance(rows, list) or not all(isinstance(c, dict) and c.get("id") for c in rows):
        raise ValueError("Canvas 课程列表格式异常，请重新验证。")
    return [{"id": str(c["id"]), "name": c["name"], "code": c.get("course_code", ""),
             "term": {k:c["term"][k] for k in ("id","name","start_at","end_at") if k in c["term"]}
                     if isinstance(c.get("term"), dict) else None}
            for c in rows if c.get("name")]


def courses():
    return course_rows(query("courses"))


def bundled_client():
    sys.path.insert(0, str(BUNDLED_CLIENT.parent))
    import canvas as client
    return client


def binding_action(action, payload):
    client = bundled_client()
    if action == "forget":
        client.app_keychain("delete")
        return {}
    token = payload.get("token")
    if not isinstance(token, str) or not re.fullmatch(r"[!-~]{1,8000}", token):
        raise ValueError("请输入有效的 Canvas API 访问令牌。")
    profile, _ = client.request(client.BASE + "/api/v1/users/self/profile", token)
    if not isinstance(profile, dict) or not profile.get("id"):
        raise ValueError("Canvas 未能确认账号身份，请检查令牌后重试。")
    rows = course_rows(client.collect("courses", {"per_page":100, "include[]":["term"]}, token))
    client.app_keychain("save", token.encode("ascii"))
    return rows


def course_files(course, rows=None):
    from_cli = rows is None
    if from_cli:
        rows = query("files", course)
    return [{
        "id": str(f["id"]), "name": f["display_name"], "updatedAt": f.get("updated_at"),
        "size": f.get("size"), "folderId": str(f["folder_id"]) if f.get("folder_id") is not None else None,
        "url": f["html_url"] if from_cli else f"{BASE}/courses/{course}/files/{f['id']}"
    } for f in rows if not f.get("hidden_for_user") and not f.get("locked_for_user")]


def import_catalog(course):
    if not os.environ.get("HYPERKNOW_CANVAS_SLOT"):
        return course_files(course), None
    client = bundled_client()
    rows = client.collect(f"courses/{course}/files", {"per_page": 100}, client.token_from_keychain())
    visible = course_files(course, rows)
    by_id = {str(row["id"]): row for row in rows}
    if len(by_id) != len(rows):
        raise ValueError("课程文件清单中出现重复编号，请刷新后重试。")

    # Signed download URLs stay inside this request. Only the normal course file links leave the bridge.
    def download(fid, destination):
        client.download_file(by_id[fid], destination)

    return visible, download


def submitted_by_student(a):
    sub = a.get("submission")
    if not isinstance(sub, dict):
        return None
    if sub.get("submitted_at") or sub.get("workflow_state") in ("submitted", "pending_review"):
        return True
    return (sub.get("attempt") or 0) > 0


def agenda():
    """Read only the metadata needed for the cross-course planner."""
    client = bundled_client()
    token = client.token_from_keychain()
    rows = course_rows(client.collect("courses", {"per_page": 100, "include[]": ["term"]}, token))
    courses_by_id = {c["id"]: c for c in rows}

    def load_course(item):
        cid, course = item
        result = {**course, "known": False, "assignments": []}
        try:
            data = client.collect(f"courses/{positive(cid)}/assignments",
                                  {"per_page": 100, "include[]": ["submission"]}, token)
            result["assignments"] = [
                {"id": str(a["id"]), "name": a["name"], "dueAt": a.get("due_at"),
                 "locked": bool(a.get("locked_for_user")), "submitted": submitted_by_student(a)}
                for a in data if a.get("published") is not False
            ]
            result["known"] = True
        except (Exception, SystemExit):
            # A restricted course must not erase the other courses or expose API errors.
            pass
        return result

    with ThreadPoolExecutor(max_workers=4) as pool:
        return list(pool.map(load_course, courses_by_id.items()))


def assignment_rows(course):
    assignments = []
    for a in query("assignments", course):
        if a.get("published") is False:
            continue
        info = {"id":str(a["id"]), "name":a["name"], "dueAt":a.get("due_at"), "submitted":submitted_by_student(a)}
        if a.get("locked_for_user"):
            assignments.append({**info, "locked":True})
            continue
        desc = Description(course)
        desc.feed(a.get("description") or "")
        assignments.append({
            **info,
            "body": "\n".join(s.strip() for s in "".join(desc.parts).splitlines() if s.strip()),
            "attachments": [{"id": i, "name": n.strip() or f"附件 {i}"} for i, n in desc.links.items()],
            "url": f"{BASE}/courses/{course}/assignments/{a['id']}", "updatedAt": a.get("updated_at")
        })
    return assignments


def catalog(course):
    return {"courseId":course, "files":course_files(course),
            "assignments":[a for a in assignment_rows(course) if not a.get("locked")]}


def normalize(text):
    lines = []
    for raw in unicodedata.normalize("NFKC", text).splitlines():
        line = raw.strip()
        if line and "单击此处编辑母版" not in line and not re.fullmatch(r"Page\s*\.?\s*\d+", line, re.I):
            lines.append(line)
    return "\n".join(lines)


def read_member(z, info, limit=10 * 1024**2):
    if info.file_size > limit:
        raise ValueError("文档内单项超过解析上限")
    with z.open(info) as f:
        value = f.read(limit + 1)
    if len(value) > limit:
        raise ValueError("文档内单项超过解析上限")
    return value


def extract(source, suffix):
    if suffix == ".pdf":
        if os.name == "nt":
            from windows_pdf import pages
            yield from pages(source)
            return
        import fitz
        data = {"stream": source.getvalue(), "filetype": "pdf"} if isinstance(source, io.BytesIO) else {"filename": str(source)}
        with fitz.open(**data) as doc:
            for i, page in enumerate(doc):
                yield {"locator": f"第 {i+1} 页", "page": i+1, "text": page.get_text()}
    elif suffix in (".pptx", ".docx"):
        with zipfile.ZipFile(source) as z:
            if suffix == ".pptx":
                slides = sorted((int(m[1]), n) for n in z.namelist() if (m := re.fullmatch(r"ppt/slides/slide(\d+)\.xml", n)))
                # Presentation order can differ from slide XML numbering after editing.
                rels = ET.fromstring(read_member(z, z.getinfo("ppt/_rels/presentation.xml.rels")))
                pres = ET.fromstring(read_member(z, z.getinfo("ppt/presentation.xml")))
                targets = {r.get("Id"): r.get("Target","") for r in rels}
                ordered = []
                for ref in pres.findall(".//{*}sldIdLst/{*}sldId"):
                    rid = ref.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id")
                    part = targets.get(rid, "").removeprefix("/ppt/").removeprefix("ppt/")
                    if re.fullmatch(r"slides/slide\d+\.xml", part):
                        ordered.append("ppt/"+part)
                if len(ordered) != len(slides):
                    raise ValueError("无法确认幻灯片顺序")
                docs = [(f"第 {i} 张幻灯片", n) for i,n in enumerate(ordered, 1)]
            else:
                docs = [("正文", "word/document.xml")]
            for label, name in docs:
                xml = ET.fromstring(read_member(z, z.getinfo(name)))
                paragraphs = []
                for i, para in enumerate(xml.iterfind(".//{*}p"), 1):
                    text = "".join(t.text or "" for t in para.iterfind(".//{*}t"))
                    if text:
                        paragraphs.append(text)
                    if suffix == ".docx" and text:
                        yield {"locator": f"正文第 {i} 段", "text": text}
                if suffix == ".pptx":
                    yield {"locator": label, "text": "\n".join(paragraphs)}
    elif suffix == ".ipynb":
        blob = source.read_bytes() if isinstance(source, Path) else source.getvalue()
        for i, cell in enumerate(json.loads(blob).get("cells", []), 1):
            if cell.get("cell_type") == "markdown":
                yield {"locator": f"Markdown 单元格 {i}", "text": "".join(cell.get("source", []))}
    else:
        blob = source.read_bytes() if isinstance(source, Path) else source.getvalue()
        for i, chunk in enumerate(re.split(r"\n\s*\n", blob.decode("utf-8-sig")), 1):
            yield {"locator": f"第 {i} 段", "text": chunk}


def sections(path, suffix, attachment):
    remaining = MAX_TEXT
    result = []
    def append(items, prefix=""):
        nonlocal remaining
        for entry in items:
            raw = normalize(entry["text"])
            if not raw:
                continue
            if remaining <= 0 or len(result) >= 1500:
                return True
            text = raw[:min(9000, remaining)]
            result.append({**entry, "locator": prefix+entry["locator"], "text": text})
            remaining -= len(text)
            if len(text) < len(raw):
                clipped[0] = True
        return False
    clipped = [False]
    if suffix == ".zip" and attachment:
        with zipfile.ZipFile(path) as z:
            candidates = [i for i in z.infolist() if not i.is_dir() and not any(s.startswith((".", "__MACOSX")) for s in Path(i.filename).parts)
                          and Path(i.filename).suffix.lower() in (".ipynb", ".pdf", ".docx", ".md")]
            candidates.sort(key=lambda i: (Path(i.filename).suffix.lower() != ".ipynb", i.filename))
            if len(candidates) > 12:
                clipped[0] = True
            for info in candidates[:12]:
                if info.file_size > 10*1024**2:
                    clipped[0] = True
                    continue
                if append(extract(io.BytesIO(read_member(z, info)), Path(info.filename).suffix.lower()), info.filename+" · "):
                    clipped[0] = True
                    break
    else:
        if append(extract(path, suffix)):
            clipped[0] = True
    return result, clipped[0]


def cache_file(course, f, *, local=None, assignment=None, download=None):
    fid = f["id"]
    size = f.get("size")
    key = hashlib.sha256(json.dumps([course, fid, f.get("updatedAt"), size]).encode()).hexdigest()
    suffix = Path(f["name"]).suffix.lower()
    raw = CACHE / "files" / (key + (suffix if re.fullmatch(r"\.[a-z0-9]{1,12}", suffix) else ".bin"))
    raw.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    if raw.is_file() and (size is None or raw.stat().st_size == size):
        return raw
    with tempfile.TemporaryDirectory(dir=raw.parent) as td:
        target = Path(td) / "source"
        if local is not None:
            candidate = local[fid]
            if size is None or candidate.stat().st_size != size or candidate.name != f["name"]:
                raise ValueError("本地文件与 Canvas 名称或大小不符")
            shutil.copyfile(candidate, target)
        elif download is not None:
            download(fid, target)
        else:
            args = ["download", course, fid, target]
            if assignment:
                args += ["--assignment", assignment]
            query(*args)
        if size is not None and target.stat().st_size != size:
            raise ValueError("文件大小已变化，请刷新课程文件列表")
        os.chmod(target, 0o600)
        target.replace(raw)
    return raw


def cache_selected(course, remote, chosen, download):
    files = {f["id"]: f for f in remote}
    if not isinstance(chosen, list):
        raise ValueError("请选择要导入的课件。")
    ids = list(dict.fromkeys(positive(i) for i in chosen))
    if set(ids) - files.keys():
        raise ValueError("可访问的课件清单已变化，请刷新清单后重新选择。")
    def save(fid):
        f = files[fid]
        try:
            raw = cache_file(course, f, download=download)
        except (ValueError, RuntimeError, OSError, subprocess.TimeoutExpired) as exc:
            raise ValueError(f"未能保存《{f['name']}》，请重试或取消勾选这份文件。") from exc
        return {**f, "cacheKey": raw.name}

    if download is None or len(ids) < 2:
        return [save(fid) for fid in ids]
    with ThreadPoolExecutor(max_workers=3) as pool:
        return list(pool.map(save, ids))


def import_course(payload):
    course = positive(payload["courseId"])
    info = next((c for c in courses() if c["id"] == course), None)
    if info is None:
        raise ValueError("这门课已不可访问，请重新选择。")
    remote, download = import_catalog(course)
    imported = cache_selected(course, remote, payload.get("selectedFileIds"), download)
    return {**info, "files": imported, **course_work(course, remote, imported, importing=True, term=info.get("term"))}


def append_files(payload):
    course = positive(payload["courseId"])
    remote, download = import_catalog(course)
    visible = {f["id"]: f for f in remote}
    changes = payload["changes"]
    for change in changes:
        expected, old_id = change["file"], change["previousId"]
        fid = expected["id"]
        current = visible.get(fid)
        if not current or any(current.get(k) != expected.get(k) for k in ("id", "name", "folderId", "size", "updatedAt")):
            raise ValueError("Canvas 课件在勾选后又有变化，请重新检查更新。")
        if old_id and old_id != fid and old_id in visible:
            raise ValueError("Canvas 上的旧课件已恢复，请重新检查更新。")
    downloaded = cache_selected(course, remote, [c["file"]["id"] for c in changes], download)
    replacements = {c["previousId"]: f for c, f in zip(changes, downloaded) if c["previousId"]}
    selected = []
    for old in payload["importedFiles"]:
        new = replacements.get(old["id"])
        if new is not None and (old["id"] != new["id"] or old.get("lessonFileId")):
            new["lessonFileId"] = old.get("lessonFileId", old["id"])
        selected.append(new if new is not None else old)
    selected.extend(f for c, f in zip(changes, downloaded) if not c["previousId"])
    return {"files": selected, **course_work(course, remote, selected, payload["previous"], term=payload.get("term"))}


def read_document(course, f, is_attachment, aid, local=None, staged=None):
    doc = {k: f.get(k) for k in ("id", "name", "updatedAt", "url")}
    suffix = Path(f["name"]).suffix.lower()
    if suffix not in DOC_TYPES and not (is_attachment and suffix == ".zip"):
        return {**doc, "status": "仅列入目录，格式暂不支持定位", "sections": []}
    if (f.get("size") or 0) > MAX_FILE:
        return {**doc, "status": "超过单份 64 MB 上限", "sections": []}
    try:
        if "cacheKey" in f:
            if not re.fullmatch(r"[a-f0-9]{64}\.[a-z0-9]{1,12}", f["cacheKey"]):
                raise ValueError("无效的本地课件")
            raw = Path(staged) if staged else CACHE / "files" / f["cacheKey"]
        else:
            raw = cache_file(course, f, local=local, assignment=aid if is_attachment else None)
        if raw.stat().st_size > MAX_FILE:
            raise ValueError("文件超过解析上限")
        items, clipped = sections(raw, suffix, is_attachment)
        return {**doc, "sections": items, "status": ("部分内容已解析" if clipped else "已解析") if items else "未提取到可定位文字",
                **({"pdfKey": f.get("cacheKey", raw.name)} if suffix == ".pdf" and items else {})}
    except (ValueError, OSError, KeyError, ImportError, RuntimeError, zipfile.BadZipFile, ET.ParseError, subprocess.TimeoutExpired) as e:
        return {**doc, "status": "解析或读取失败："+type(e).__name__, "sections": []}


def prepare(payload, local=None):
    course, aid = positive(payload["courseId"]), positive(payload["assignmentId"])
    cat = catalog(course)
    assignment = next((a for a in cat["assignments"] if a["id"] == aid), None)
    if not assignment:
        raise ValueError("此作业不可访问。")
    files = {f["id"]: f for f in cat["files"]}
    chosen = list(dict.fromkeys(positive(i) for i in payload["selectedFileIds"]))
    attached = {a["id"]: a for a in assignment["attachments"]}
    chosen_att = list(dict.fromkeys(positive(i) for i in payload.get("attachmentIds", [])))
    if set(chosen)-files.keys() or set(chosen_att)-attached.keys():
        raise ValueError("文件列表已变化，请重新选择。")
    # An assignment-linked file listed in both roles respects the course checkbox.
    chosen_att = [i for i in chosen_att if i not in files or i in chosen]
    material_ids = [i for i in chosen if i not in attached]
    def document(fid, is_attachment):
        f = files.get(fid) or {**attached[fid], "updatedAt": assignment["updatedAt"], "url": f"{BASE}/courses/{course}/files/{fid}"}
        return read_document(course, f, is_attachment, aid, local)
    materials = [document(i,False) for i in material_ids]
    documents = [document(i,True) for i in chosen_att]
    documents.extend({**a, "status":"未选取", "sections":[]} for i,a in attached.items() if i not in chosen_att)
    return {"version":1,"courseId":course,"assignment":assignment,"attachments":documents,"materials":materials}


def store_json(value, directory=None):
    directory = directory or CACHE
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    encoded = json.dumps(value, ensure_ascii=False, sort_keys=True).encode("utf-8")
    key = str(uuid.uuid5(uuid.NAMESPACE_URL, hashlib.sha256(encoded).hexdigest()))
    target = directory / (key+".json")
    if not target.exists():
        with tempfile.NamedTemporaryFile(dir=directory, delete=False) as tmp:
            tmp.write(encoded)
        os.replace(tmp.name, target)
    return key


def assignment_file(name):
    stem = unicodedata.normalize("NFKC", Path(name).stem)
    if re.search(r"答案|参考解答|评分标准|solutions?|answer[ _-]?key", stem, re.I):
        return False
    return bool(re.search(r"第[一二三四五六七八九十零两\d]+次作业|作业[一二三四五六七八九十\d]+|课后作业|作业$|(?<![a-z])(?:homework|assignment|problem[ _-]?set|hw)(?=[\d\s_.-]|$)", stem, re.I))


def written_deadline(doc, term):
    pattern = re.compile(r"(?:截止(?:日期|时间)?|due(?:\s+date)?|deadline)\s*[:：为]?\s*(?:(\d{4})[-年/.])?(\d{1,2})[-月/.](\d{1,2})日?(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?", re.I)
    candidates = set()
    for section in doc["sections"]:
        for match in pattern.finditer(section["text"]):
            year,month,day,hour,minute,second = match.groups()
            try:
                if year:
                    due = date(int(year),int(month),int(day))
                else:
                    start,end = [date.fromisoformat(term[k][:10]) for k in ("start_at","end_at")]
                    possible = []
                    for y in range(start.year, end.year+1):
                        try:
                            candidate = date(y,int(month),int(day))
                        except ValueError:
                            continue
                        if start <= candidate <= end:
                            possible.append(candidate)
                    if len(possible)!=1: continue
                    due = possible[0]
                value = due.isoformat()
                if hour is not None:
                    value = datetime(due.year,due.month,due.day,int(hour),int(minute),int(second or 0),
                                     tzinfo=timezone(timedelta(hours=8))).isoformat()
                candidates.add(value)
            except (KeyError,ValueError,TypeError):
                continue
    return candidates.pop() if len(candidates)==1 else None


def course_work(course, remote, selected, previous=(), importing=False, term=None):
    try:
        assignments = assignment_rows(course)
    except (ValueError, OSError, subprocess.TimeoutExpired):
        if not importing:
            raise
        assignments = None
    snapshot = {"files":[{k:f.get(k) for k in ("id","name","folderId","size","updatedAt")} for f in remote],
                "assignments":None if assignments is None else [{k:a.get(k) for k in ("id","name","dueAt","submitted")} for a in assignments]}
    visible = {f["id"]:f for f in remote}
    chosen = {f["id"]:f for f in selected}
    prior = {a["id"]:a for a in previous}
    parsed, index = {}, []
    def reference(f, attachment, aid, document=None):
        key = (f["id"], f.get("cacheKey") or f.get("updatedAt"), attachment)
        if key not in parsed:
            doc = document if document is not None else read_document(course, f, attachment, aid)
            parsed[key] = {"documentKey":store_json(doc,CACHE/"documents"),"status":doc["status"]}
        return parsed[key]
    linked = {f["id"] for a in assignments or [] for f in a.get("attachments", [])}
    task_files = {f["id"] for f in selected if assignment_file(f["name"])} | linked
    by_title = {}
    for a in assignments or []:
        by_title.setdefault(a["name"].strip().casefold(), []).append(a)
    extra = []
    for f in selected:
        title = Path(f["name"]).stem
        if f["id"] in linked:
            continue
        matches = by_title.get(title.strip().casefold(), [])
        if matches:
            task_files.add(f["id"])
            if len(matches) == 1 and not matches[0].get("locked"):
                matches[0]["attachments"].append({"id":f["id"], "name":f["name"]})
            continue
        if f["id"] not in task_files:
            continue
        doc = read_document(course, f, True, None)
        reference(f, True, None, doc)
        extra.append({"id":"file-"+f["id"],"name":title,"dueAt":written_deadline(doc,term),"body":"",
                      "url":f"/api/canvas/material/{course}/{f['id']}", "attachments":[{"id":f["id"],"name":f["name"]}],
                      "source":"file","updatedAt":f.get("updatedAt")})
    for a in (assignments or []) + extra:
        row = {k:a.get(k) for k in ("id","name","dueAt")}
        row["submitted"] = a.pop("submitted", False)
        index.append(row)
        if a.get("locked"):
            row["locked"] = True
            continue
        attached = {f["id"]:f for f in a["attachments"]}
        allowed = {fid:chosen.get(fid) or {**f,"updatedAt":a.get("updatedAt"),"url":f"{BASE}/courses/{course}/files/{fid}"}
                   for fid,f in attached.items() if fid in chosen or fid not in visible}
        signature = hashlib.sha256(json.dumps([a,[(f["id"],f["name"],f["cacheKey"]) for f in selected],
                                                sorted(allowed), sorted(task_files)], sort_keys=True).encode()).hexdigest()
        old = prior.get(a["id"], {})
        if old.get("signature")==signature and not old.get("retry") and (CACHE/(old["contextId"]+".json")).is_file():
            row.update({k:old[k] for k in ("signature","contextId","retry")})
            continue
        materials = [reference(f,False,a["id"]) for fid,f in chosen.items() if fid not in attached and fid not in task_files]
        docs = [reference(f,True,a["id"]) for f in allowed.values()]
        docs.extend({**f,"sections":[],"status":"未选取"} for fid,f in attached.items() if fid not in allowed)
        context = {"version":1,"autoPrepared":True,"courseId":course,"assignment":a,"materials":materials,"attachments":docs}
        row.update(contextId=store_json(context), signature=signature,
                   retry=any(d["status"].startswith("解析或读取失败") for d in materials+docs))
    return {"updateSnapshot":snapshot,"work":index if assignments is not None or extra else None}


def read_material(payload):
    """Offline only. Node supplies an authorized cache key and the fixed content digest."""
    key, expected = payload.get("cacheKey", ""), payload.get("sha256", "")
    if not isinstance(key, str) or not re.fullmatch(r"[a-f0-9]{64}\.[a-z0-9]{1,12}", key):
        raise ValueError("资料缓存标识无效")
    if not isinstance(expected, str) or not re.fullmatch(r"[a-f0-9]{64}", expected):
        raise ValueError("固定版本校验值无效")
    directory = CACHE / "files"
    raw = directory / key
    for candidate in (CACHE, directory, raw):
        if candidate.is_symlink():
            raise ValueError("资料路径不可用")
    if raw.resolve() != CACHE.parent.resolve() / "canvas" / "files" / key or not raw.is_file():
        raise ValueError("资料路径不可用")
    fd = os.open(raw, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    with os.fdopen(fd, "rb") as stream:
        blob = stream.read(MAX_FILE + 1)
    if len(blob) > MAX_FILE or hashlib.sha256(blob).hexdigest() != expected:
        raise ValueError("固定版本原件缺失或校验失败")
    suffix = Path(key).suffix.lower()
    if suffix not in DOC_TYPES:
        raise ValueError("此格式不支持正文读取")
    entries, _ = sections(io.BytesIO(blob), suffix, False)
    result = [{"text": entry["text"][offset:offset + 6000], "pageNumber": entry.get("page"),
               "chunkId": f"{index}:{offset // 6000}"}
              for index, entry in enumerate(entries) for offset in range(0, len(entry["text"]), 6000)]
    query = payload.get("query", "")
    if isinstance(query, dict):
        query = query.get("query", query.get("text", ""))
    if isinstance(query, str) and query.strip():
        terms = re.findall(r"[\w一-鿿]+", query.casefold())[:40]
        scored = sorted(enumerate(result), key=lambda row: -sum(term in row[1]["text"].casefold() for term in terms))
        result = [entry for _, entry in scored[:6]]
    return result[:6]


if __name__ == "__main__":
    try:
        p = argparse.ArgumentParser()
        p.add_argument("command", choices=["bind","forget","courses","agenda","course-files","import-course","append-files","lessons","read-material","catalog","updates","status","identify-upload","local-work","prepare","local"])
        p.add_argument("--file", nargs=2, action="append", default=[], metavar=("ID","PATH"))
        args = p.parse_args()
        payload = json.load(sys.stdin)
        if args.command in ("bind", "forget"):
            out = binding_action(args.command, payload)
        elif args.command == "agenda":
            out = agenda()
        elif args.command == "courses":
            out = courses()
        elif args.command == "course-files":
            out = course_files(positive(payload["courseId"]))
        elif args.command == "import-course":
            out = import_course(payload)
        elif args.command == "append-files":
            out = append_files(payload)
        elif args.command == "status":
            out = {str(a["id"]):submitted_by_student(a) for a in query("assignments",positive(payload["courseId"])) if a.get("published") is not False}
        elif args.command == "identify-upload":
            from local_files import identify
            out = identify(payload["file"], payload["role"],payload["staged"])
        elif args.command == "local-work":
            from local_files import apply_uploads
            out = apply_uploads(payload["courseId"],payload["files"],payload["work"],payload.get("term"))
        elif args.command == "read-material":
            out = read_material(payload)
        elif args.command == "lessons":
            from lessons import build_lessons
            out = build_lessons(payload["files"], CACHE / "files", sections)
        elif args.command == "updates":
            course = positive(payload["courseId"])
            out = course_work(course, course_files(course), payload["importedFiles"], payload.get("previous", []), term=payload.get("term"))
        elif args.command == "catalog":
            out = catalog(positive(payload["courseId"]))
        else:
            local = dict((positive(i),Path(v)) for i,v in args.file) if args.command == "local" else None
            out = prepare(payload, local)
            out = {"contextId":store_json(out)}
        print(json.dumps(out,ensure_ascii=False))
    except Exception as e:
        print(str(e) if isinstance(e, (RuntimeError, ValueError)) else "处理失败："+type(e).__name__, file=sys.stderr)
        sys.exit(1)
