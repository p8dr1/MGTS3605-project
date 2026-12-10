"""Read a page preview or process one local voice turn."""
import json
import sys
import os
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from voice_backend import synthesize, transcribe

def preview(data):
    if os.name == "nt":
        from windows_pdf import preview_page
        return preview_page(data["path"], int(data["page"]))
    import fitz
    with fitz.open(data["path"]) as doc:
        page=doc[int(data["page"])-1]
        # PDF coordinates are measured in points; keep diagrams legible on small screens.
        scale=min(2.5,1600/max(page.rect.width,page.rect.height))
        return page.get_pixmap(matrix=fitz.Matrix(scale,scale),alpha=False).tobytes("png")

if __name__=="__main__":
    try:
        op=sys.argv[1]; data=json.load(sys.stdin)
        if op=="preview":sys.stdout.buffer.write(preview(data))
        elif op=="speech":sys.stdout.buffer.write(synthesize(data["text"]))
        elif op=="transcribe":print(json.dumps({"text":transcribe(data["audio"],data.get("vocabulary",""))},ensure_ascii=False))
    except Exception as exc:
        print(str(exc) if isinstance(exc,ValueError) else "本机媒体服务失败："+type(exc).__name__,file=sys.stderr)
        sys.exit(1)
