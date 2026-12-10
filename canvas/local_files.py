"""Classify files supplied to the local course and add them to its cached assignment analyses."""
import json
import re
import unicodedata
import uuid
from pathlib import Path

from source import CACHE, assignment_file, read_document, store_json, written_deadline


def normalized_title(name):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", name).casefold())


def identify(file, role, staged):
    doc = read_document(None, file, True, None, staged=staged)
    if not doc["sections"]:
        raise ValueError("未能从文件中提取正文。请提供有文字的 PDF、Office 文档或文本文件。")
    if role == "auto":
        content = "\n".join(s["text"] for s in doc["sections"][:16])[:7000]
        heading = re.search(r"(?im)^\s*(?:#{1,6}\s*)?(?:第\s*[一二三四五六七八九十\d]+\s*[题问]|Q\s*\d+[.:、)]|问题\s*[一二三四五六七八九十\d]+)", content)
        instructions = re.search(r"(?:作业要求|提交要求|本次作业|请提交|提交截止|assignment instructions|submit your)",content,re.I)
        worksheet = re.search(r"(?:课后练习|练习题|习题单|习题集|worksheet)", Path(file["name"]).stem,re.I)
        role = "assignment" if assignment_file(file["name"]) or worksheet or heading or instructions else "material"
    return {**file, "role":role, "documentKey":store_json(doc, CACHE/"documents")}


def read_context(key):
    return json.loads((CACHE/(str(uuid.UUID(key))+".json")).read_text())


def apply_uploads(course, files, base_work, term):
    local = [f for f in files if f.get("origin") == "local"]
    materials = [{"documentKey":f["documentKey"]} for f in local if f["role"] == "material"]
    homework = [f for f in local if f["role"] == "assignment"]
    used = set()
    excluded = set()
    result = []
    contexts = {}
    aliases = {}
    for row in base_work:
        ctx = read_context(row["contextId"]) if row.get("contextId") else None
        contexts[row["id"]] = ctx
        names = [row["name"]]
        if ctx:
            attachments = ctx["assignment"].get("attachments", [])
            excluded.update(f["id"] for f in attachments)
            names.extend(Path(f["name"]).stem for f in attachments)
        for name in names:
            aliases.setdefault(normalized_title(name), set()).add(row["id"])
    matches = {}
    for f in homework:
        stem = normalized_title(Path(f["name"]).stem)
        candidates = aliases.get(stem, set())
        if not candidates:
            candidates = aliases.get(re.sub(r"(?:\(\d+\)|-\d+)$", "", stem), set())
        if len(candidates)==1:
            matches.setdefault(next(iter(candidates)), []).append(f)
            used.add(f["id"])
    def text_key(ref):
        doc = ref
        if ref.get("documentKey"):
            doc = json.loads((CACHE/"documents"/(ref["documentKey"]+".json")).read_text())
        return tuple(s["text"] for s in doc.get("sections", []))
    for row in base_work:
        row = dict(row)
        row["baseContextId"] = row.get("contextId")
        ctx = contexts[row["id"]]
        matched = matches.get(row["id"], [])
        if matched:
            row["uploadIds"] = [f["id"] for f in matched]
        if ctx and (materials or matched):
            ctx["materials"].extend(materials)
            if matched:
                existing = {text_key(ref) for ref in ctx["attachments"]}
                for f in matched:
                    ref = {"documentKey":f["documentKey"]}
                    content = text_key(ref)
                    if content not in existing:
                        ctx["attachments"].append(ref)
                        existing.add(content)
            row["contextId"] = store_json(ctx)
        elif matched:
            # Only the locally supplied copy is available for this Canvas entry.
            row["localCopy"] = True
        result.append(row)
    if not homework:
        return result
    references = list(materials)
    for f in files:
        if f.get("origin")=="local" or f["id"] in excluded or assignment_file(f["name"]):
            continue
        doc = read_document(course,f,False,None)
        references.append({"documentKey":store_json(doc,CACHE/"documents")})
    def local_context(a, docs):
        return store_json({"version":1,"autoPrepared":True,"courseId":course,"assignment":a,"materials":references,
                           "attachments":[{"documentKey":f["documentKey"]} for f in docs]})
    for row in result:
        if row.get("localCopy"):
            docs = matches[row["id"]]
            a = {k:row.get(k) for k in ("id","name","dueAt")}
            a.update(body="",source="file",url=docs[0]["url"],attachments=[])
            row["contextId"] = local_context(a,docs)
    for f in homework:
        if f["id"] in used:
            continue
        doc = json.loads((CACHE/"documents"/(f["documentKey"]+".json")).read_text())
        a = {"id":"file-"+f["id"],"name":Path(f["name"]).stem,"dueAt":written_deadline(doc,term),
             "url":f["url"],"source":"file","body":"","attachments":[{"id":f["id"],"name":f["name"]}]}
        result.append({"id":a["id"],"name":a["name"],"dueAt":a["dueAt"],"submitted":False,"local":True,
                       "contextId":local_context(a,[f])})
    return result
