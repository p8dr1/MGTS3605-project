"""Generate study-ready lessons from the selected, locally cached lecture materials."""
from collections import Counter, defaultdict
from hashlib import sha256
from pathlib import Path
import re

SUPPORTED = {".pdf", ".pptx", ".docx", ".txt", ".md", ".ipynb"}
CHAPTER = re.compile(
    r"(?:(?<![a-z])(?:chapter|lecture|lec|unit)\s*[._-]?\s*(\d+)|第\s*(\d+)\s*[章讲课])", re.I)
REVISION = re.compile(r"(?:[\s_.()-]+(?:update[d]?|polished|revised|final|v\d+|修订版|更新版|定稿))+$", re.I)
ADMIN = re.compile(r"^(?:about me|teaching assistant|course group|thank you|references|课程群|助教|关于我|致谢|参考文献)$", re.I)


def file_identity(file):
    stem = Path(file["name"]).stem
    clean = REVISION.sub("", stem).strip(" _-.")
    match = CHAPTER.search(clean)
    if not match:
        return ("file", str(file.get("lessonFileId", file["id"]))), clean or stem, None
    number = int(match[1] or match[2])
    subject = clean[match.end():].strip(" _-.：:")
    prefix = re.sub(r"^\d{8}[\s_-]*", "", clean[:match.start()]).strip(" _-.")
    key = ("chapter", prefix.casefold(), str(number), subject.casefold())
    if subject.casefold() == "intro":
        subject = "导论"
    return key, f"第 {number} 章" + (" · " + subject if subject else ""), number


def sentences(text):
    return [p.strip(" \t•") for p in re.split(r"\n|(?<=[。！？])(?=\S)|(?<=[.!?])\s+(?=[A-Z])", text) if p.strip(" \t•")]


def reading_pages(entries):
    counts = Counter(line for entry in entries for line in set(entry["text"].splitlines()))
    pages = []
    for entry in entries:
        lines = [s.strip(" •#\t") for s in entry["text"].splitlines()]
        if any(ADMIN.fullmatch(s) for s in lines[:3]):
            continue
        lines = list(dict.fromkeys(s for s in lines if len(s) > 1 and
                    not re.fullmatch(r"[\d. /·—-]+", s) and
                    not (len(entries) >= 6 and counts[s] >= max(4, len(entries)*.55))))
        if not lines:
            continue
        candidates = [s for s in lines[:3] if len(s) <= 60 and not s.isupper()]
        heading = (candidates or lines)[0]
        body = [sentence for line in lines if line != heading and not (line.isupper() and len(line.split()) < 7)
                for sentence in sentences(line) if len(sentence) >= 5]
        if not body and len(heading) >= 12:
            parts = sentences(heading)
            body, heading = parts, parts[0][:32]
        if not body or sum(map(len, body)) < 16:
            continue
        if len(heading) > 64:
            heading = heading[:63] + "…"
        pages.append({"title": heading, "body": body, "entry": entry})
    return pages


def spread(items, limit):
    if len(items) <= limit:
        return items
    return [items[round(i * (len(items)-1) / (limit-1))] for i in range(limit)]


def point_score(line):
    if not re.search(r"[A-Za-z\u4e00-\u9fff]", line):
        return -4
    relation = bool(re.search(r"等于|是指|取决于|用于|意味着|通过|定义|需要|影响|衡量|保持|假设|决定|包括|=|＝| means | is ", line))
    return 3 * relation + (12 <= len(line) <= 150) * 2 + (len(line) >= 8)


def teaching_sequence(pages, limit):
    if len(pages) <= limit:
        return pages
    # Keep the chapter's sequence and select the most explanatory page in each interval.
    chosen = []
    for i in range(limit):
        window = pages[i * len(pages) // limit:(i + 1) * len(pages) // limit]
        def score(page):
            strength = max(point_score(line) for line in page["body"])
            core = bool(re.search(r"模型|原理|关系|概念|特征|计算|比较|举例|案例|示例|层次|指标|方法|步骤|定义", page["title"]))
            repeat = any(p["title"] == page["title"] for p in chosen)
            return strength + 2 * core - 2 * repeat
        chosen.append(max(window, key=score))
    return chosen


def make_slide(page, file, deep=False):
    entry, title = page["entry"], page["title"]
    body = page["body"]
    ranked = sorted(range(len(body)), key=lambda index: point_score(body[index]), reverse=True)
    points = []
    source_lines = entry["text"].splitlines()
    for index in sorted(ranked[:3]):
        point = body[index][:210]
        if point in source_lines:
            i = source_lines.index(point)
            if i and re.search(r"[=＝÷×−]", point) and "=" not in point and "＝" not in point:
                label = source_lines[i-1]
                if len(label) <= 24 and re.fullmatch(r"[\w\s()（）]+", label) and re.search(r"[a-zA-Z\u4e00-\u9fff]", label):
                    point = label + "：" + point
            if i + 1 < len(source_lines) and re.search(r"[/÷×−+=]$", point):
                point += " " + source_lines[i+1][:90]
        points.append(point)
    if deep:
        if any(re.search(r"[=＝]|等于|计算|公式", s) for s in points):
            prompt = "先遮住原文，说出计算需要哪些量，再对照下方的关系式核对。"
        elif any(re.search(r"如果|当|前提|假设|范围|条件", s) for s in points):
            prompt = "找出结论成立的条件。改变其中一个条件，再说明哪一步需要重新判断。"
        elif any(re.search(r"案例|例如|举例|公司|企业", s) for s in points):
            prompt = "先用自己的话描述案例里的问题，再指出哪一句材料支持你的判断。"
        else:
            prompt = "先用一句话解释这个要点，再选出原文中最能支持你解释的一句。"
        points = [prompt, *points]
    return {"title": title, "bullets": points, "narration": " ".join(points),
            "canvasSource": {"fileId": str(file["id"]), "sourceKey": file.get("cacheKey"), "locator": entry["locator"],
                             "page": entry.get("page"), "excerpt": entry["text"][:2400]}}


def quiz_for(pages):
    # Every answer pairs a passage with its actual heading. Use only distinct,
    # sufficiently descriptive headings and passages, without invented facts.
    unique = {}
    for p in pages:
        title = p["title"]
        candidates = [s for s in p["body"] if len(s) >= 12 and point_score(s) > 0]
        quote = max(candidates, key=lambda s: point_score(s) + 4 * (title in s), default=None)
        if quote and title not in unique and 2 <= len(title) <= 48:
            unique[title] = (quote[:170], p["entry"]["locator"])
    questions = []
    concepts = [title for title, (quote, _) in unique.items() if title in quote and len(quote.replace(title, "")) >= 10]
    for heading in list(dict.fromkeys(spread(concepts, 3) + spread(list(unique), 8))):
        quote, locator = unique[heading]
        alternatives = [other for other, (text, _) in unique.items()
                        if other != heading and quote != text and other not in quote and quote not in text]
        if not alternatives:
            continue
        pos = len(questions) % min(4, 1 + len(alternatives))
        options = spread(alternatives, 3)
        options.insert(pos, heading)
        if heading in quote and len(quote.replace(heading, "")) >= 10:
            question = "补全讲义中的表述：「" + quote.replace(heading, "____") + "」"
        else:
            question = "讲义将这段话用来说明哪个主题？「" + quote + "」"
        questions.append({"question": question, "options": options, "answer": pos,
                          "explanation": f"{locator}《{heading}》的原文为「{quote}」。"})
        if len(questions) == 4:
            break
    return questions


def build_lessons(files, directory, extract_sections):
    groups = defaultdict(list)
    for f in files:
        key, title, number = file_identity(f)
        groups[key].append((f, title, number))
    units, unavailable = [], []
    for key, versions in groups.items():
        versions.sort(key=lambda row: (row[0].get("updatedAt") or "",
                                       bool(re.search(r"update|revised|修订",row[0]["name"],re.I)),
                                       row[0]["id"]), reverse=True)
        for f, title, number in versions:
            suffix = Path(f["name"]).suffix.lower()
            cache_key = f.get("cacheKey", "")
            if suffix not in SUPPORTED or not re.fullmatch(r"[a-f0-9]{64}\.[a-z0-9]{1,12}", cache_key):
                unavailable.append({"id": f["id"], "reason": "此格式仅作为资料保存"})
                continue
            try:
                path = directory / cache_key
                if directory.is_symlink() or directory.parent.is_symlink() or path.is_symlink() or path.resolve().parent != directory.resolve():
                    raise ValueError("unsafe cache path")
                if path.stat().st_size > 64 * 1024**2:
                    raise ValueError("too large")
                entries, clipped = extract_sections(path, suffix, False)
                pages = reading_pages(entries)
            except Exception:
                unavailable.append({"id": f["id"], "reason": "未能读取正文"})
                continue
            if not pages:
                unavailable.append({"id": f["id"], "reason": "可提取的正文不足"})
                continue
            lesson_id = "material-" + sha256("\0".join(key).encode()).hexdigest()[:20]
            # Sample in original order. Use other pages for deeper reading first.
            primary = teaching_sequence(pages, 7)
            primary_ids = {id(p) for p in primary}
            deep = teaching_sequence([p for p in pages if id(p) not in primary_ids] or pages, 4)
            lesson = {"id": lesson_id, "title": title, "sourceFileId": f["id"], "sourceKey": cache_key,
                      "slides": [make_slide(p, f) for p in primary],
                      "deepSlides": [make_slide(p, f, True) for p in deep], "quiz": quiz_for(pages)}
            units.append((number, {"id":lesson_id, "title":title, "lessons":[lesson],
                                   "sourceFileId": f["id"], "sourceKey":cache_key, "clipped":clipped}))
            break
    units.sort(key=lambda row: (row[0] is None, row[0] or 0))
    return {"units": [unit for _, unit in units], "unavailable": unavailable}
