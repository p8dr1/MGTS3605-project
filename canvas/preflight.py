"""Compare teacher requirements with a local submission. Student code is never executed."""
import io
import json
import re
import sys
import tempfile
import unicodedata
from pathlib import PurePosixPath
from zipfile import ZipFile, BadZipFile

LIMIT = 128 * 1024**2
DOC_LIMIT = 12 * 1024**2
EMPTY = re.compile(r"^(?:x+|待填(?:写)?|待补充|todo|tbd|n/?a|[-—…?.]+)?$", re.I)
FILE = re.compile(r"[\w.\-]+\.(?:ipynb|pdf|docx|xlsx|csv|py|md|txt|pptx)\b", re.I)


def plain(text):
    return re.sub(r"[\s`*]+", "", re.sub(r"<[^>]+>", "", unicodedata.normalize("NFKC", text))).casefold()


def tables(text):
    block = []
    for line in [*text.splitlines(), ""]:
        if line.strip().startswith("|") and line.count("|") >= 2:
            block.append([v.strip() for v in line.strip().strip("|").split("|")])
        else:
            if len(block) >= 3 and all(re.fullmatch(r":?-+:?", v.strip()) for v in block[1]):
                yield block[0], block[2:]
            block = []


def teacher_rules(context):
    rules = []
    docs = [("Canvas 作业正文", context["assignment"]["body"])]
    for f in context["attachments"]:
        docs.extend((f["name"]+" · "+s["locator"], s["text"]) for s in f["sections"])
        if not f["sections"] or f.get("status") == "部分内容已解析":
            rules.append(("manual", f["name"]+" 的要求可能不完整", f["name"], f.get("status") or "未读到文字"))
    for origin, text in docs:
        for line in text.splitlines():
            if not re.search(r"提交|打包|上传|命名|submit", line, re.I):
                continue
            added = False
            quoted = re.findall(r"`([^`\n]+)`", line)
            name = re.search(r"(?:命名(?:成|为)?|文件名(?:为)?)[\s:：`「“\"]*([^\s`」”\"，,、。]+\.zip)", line, re.I)
            if name:
                rules.append(("name", name[1], origin, line)); added = True
            if re.search(r"打包|\.zip\b", line, re.I):
                rules.append(("zip", "ZIP 压缩包", origin, line)); added = True
            for token in quoted or re.split(r"[，,、\s]+",line):
                for match in FILE.finditer(token):
                    file = match[0]
                    if token not in quoted:
                        file = re.sub(r"^.*(?:上传|提交|包含|附上|文件为|文件名为)", "", file)
                    rules.append(("file",file,origin,line)); added = True
            if not added or re.search(r"题目要求上传的文件|其他(?:所需)?文件|另外要求",line):
                rules.append(("manual","逐项核对原文要求",origin,line))
        for headers,rows in tables(text):
            needs = [(r[0],headers[i]) for r in rows for i in range(1,min(len(r),len(headers))) if EMPTY.fullmatch(plain(r[i]))]
            if needs:
                heading = next((l.strip().lstrip("# ").strip() for l in text.splitlines() if l.strip().startswith("#") and "表" in l),"结果表")
                rules.append(("table",(headers,needs),origin,heading+"\n"+"\n".join(l for l in text.splitlines() if l.strip().startswith("|"))[:1400]))
    seen=set()
    for rule in rules:
        key=(rule[0],str(rule[1]),rule[3] if rule[0]=="manual" else "")
        if key not in seen:
            seen.add(key); yield rule


def name_matches(pattern, filename):
    placeholders = r"(?:姓名|名字|学生姓名|学号)"
    tokens = re.split("("+placeholders+")",pattern,flags=re.I)
    expr = "".join(r"(?!姓名|名字|学生姓名)[^\W\d_][^/\\\d_\-]{0,48}" if part in ("姓名","名字","学生姓名") else r"[0-9]+" if part=="学号" else re.escape(part) for part in tokens)
    return re.fullmatch(expr,filename,re.I) is not None


def check(context, filename, stream):
    rules=list(teacher_rules(context))
    out=[]
    def item(label,status,detail,origin,quote):
        out.append(dict(label=label,status=status,detail=detail,origin=origin,quote=quote))
    def inspect(raw):
        book=json.loads(raw)
        cells=book["cells"]
        if not isinstance(cells,list): raise ValueError()
        return [t for cell in cells if cell.get("cell_type")=="markdown" for t in tables("".join(cell.get("source",[])))]
    named_books={v.casefold() for kind,v,_,_ in rules if kind=="file" and v.lower().endswith(".ipynb")}
    files=[]; found_tables=[]; unreadable=[]; read_books=0; total=0
    def inspect_book(name,size,reader):
        nonlocal read_books,total
        if named_books and name.casefold() not in named_books: return
        if size>DOC_LIMIT or total+size>32*1024**2 or read_books>=12:
            unreadable.append(name); return
        try:
            raw=reader()
            if len(raw)>DOC_LIMIT: raise ValueError()
            found_tables.extend(inspect(raw)); read_books+=1; total+=size
        except (KeyError,TypeError,ValueError,RuntimeError,BadZipFile,AttributeError,NotImplementedError):
            unreadable.append(name)
    zipped=filename.lower().endswith(".zip")
    if zipped:
        try:
            with ZipFile(stream) as z:
                if len(z.infolist())>18000: raise ValueError("压缩包条目过多，请缩小文件后再检查。")
                for info in z.infolist():
                    p=PurePosixPath(info.filename.replace("\\","/"))
                    if info.is_dir() or not p.name or any(s.startswith((".","__MACOSX")) for s in p.parts): continue
                    files.append(p.name)
                    if p.suffix.lower()==".ipynb":
                        def read():
                            with z.open(info) as f: return f.read(DOC_LIMIT+1)
                        inspect_book(p.name,info.file_size,read)
        except BadZipFile:
            raise ValueError("ZIP 无法打开，可能已损坏或扩展名不符。")
    else:
        files.append(filename)
        if filename.lower().endswith(".ipynb"):
            stream.seek(0,2); size=stream.tell();stream.seek(0)
            inspect_book(filename,size,lambda:stream.read(DOC_LIMIT+1))
    for kind,value,origin,quote in rules:
        if kind=="manual": item(value,"review","请结合你的成品复核。",origin,quote)
        elif kind=="zip": item("提交格式","pass" if zipped else "missing","已打开 ZIP" if zipped else "题面要求打包为 ZIP。",origin,quote)
        elif kind=="file":
            ok=value in files
            if ok and value in unreadable:
                item("必交文件 · "+value,"review","已找到文件，但未能读取 Notebook 内容。",origin,quote)
            else:
                item("必交文件 · "+value,"pass" if ok else "missing","已找到同名文件。" if ok else "未找到这个文件名。",origin,quote)
        elif kind=="name":
            ok=name_matches(value,filename)
            item("文件命名","pass" if ok else "missing",("符合命名格式；请自行核对身份信息。" if ok else "应使用 "+value+" 的命名格式。"),origin,quote)
        else:
            headers,needs=value
            normalized=[plain(h) for h in headers]
            candidates=[(list(map(plain,hs)),rs) for hs,rs in found_tables if set(normalized)<=set(map(plain,hs))]
            if not candidates:
                detail="Notebook 无法完整读取，请打开后核对。" if unreadable else "请核对是否包含题面模板的结果表。"
                status="review" if unreadable or read_books else "missing"
                item("结果表",status,detail,origin,quote); continue
            if len(candidates)!=1:
                item("结果表","review","找到多张相同表头的表格，请确认最终结果在哪一张。",origin,quote);continue
            cols,rows=candidates[0]; missing=[]
            for row,col in needs:
                relevant=[r for r in rows if len(r)>cols.index(normalized[0]) and plain(r[cols.index(normalized[0])])==plain(row)]
                idx=cols.index(plain(col))
                if len(relevant)!=1 or len(relevant[0])<=idx or EMPTY.fullmatch(plain(relevant[0][idx])):missing.append(row+" / "+col)
            item("结果表必填项","missing" if missing else "pass",("待核对或补填："+"；".join(missing)) if missing else f"模板的 {len(needs)} 处必填位置都有内容。",origin,quote)
    if not out:
        item("提交要求","review","已读取文件，题面中没有识别到可自动核对的规则。","Canvas 作业正文",context["assignment"]["body"][:350])
    return {"filename":filename,"items":out}


if __name__=="__main__":
    try:
        config=json.loads(sys.stdin.buffer.readline())
        with tempfile.SpooledTemporaryFile(max_size=4*1024**2) as file:
            while chunk:=sys.stdin.buffer.read(256*1024):
                if file.tell()+len(chunk)>LIMIT: raise ValueError("文件超过 128 MB。")
                file.write(chunk)
            file.seek(0)
            result=check(config["context"],config["filename"],file)
        print(json.dumps(result,ensure_ascii=False))
    except (ValueError,OSError) as exc:
        print(str(exc),file=sys.stderr);sys.exit(1)
