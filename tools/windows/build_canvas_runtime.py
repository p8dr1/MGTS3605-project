"""Rebuild the portable Canvas runtime from hash-pinned upstream distributions."""
import hashlib
import io
import json
from pathlib import Path
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "runtime/canvas-python-win-x64.zip"
PYTHON = ("https://www.python.org/ftp/python/3.13.17/python-3.13.17-embed-amd64.zip",
          "9e35319bffedab8b36ad44d8f377cb4f1733bcec257a0b6d04d94f01486ddb38")
WHEELS = [
    ("pypdfium2", "5.15.2", "pypdfium2-5.15.2-py3-none-win_amd64.whl",
     "74d1bace34fb01c660d0b64344d5a4b7d276942b7c6623c88ab59ea21c5acfbd"),
    ("pillow", "13.0.0", "pillow-13.0.0-cp313-cp313-win_amd64.whl",
     "9dda0788a9932776a75d8bcc020076edc308ce2508b51f6739a45e3158b3fc42"),
]


def download(url):
    with urllib.request.urlopen(url, timeout=90) as response:
        return response.read()


def build():
    sources = [("", *PYTHON)]
    for project, version, filename, digest in WHEELS:
        metadata = json.loads(download(f"https://pypi.org/pypi/{project}/{version}/json"))
        url = next(f["url"] for f in metadata["urls"] if f["filename"] == filename)
        sources.append(("Lib/site-packages/", url, digest))
    contents = {}
    for prefix, url, digest in sources:
        payload = download(url)
        if hashlib.sha256(payload).hexdigest() != digest:
            raise ValueError(f"Digest mismatch for {url}")
        with zipfile.ZipFile(io.BytesIO(payload)) as package:
            for item in package.infolist():
                if not item.is_dir():
                    contents[prefix + item.filename] = package.read(item)
    contents["python313._pth"] = b"python313.zip\n.\nLib/site-packages\n"
    OUTPUT.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(OUTPUT, "w") as archive:
        for name, payload in sorted(contents.items()):
            archive.writestr(zipfile.ZipInfo(name), payload, compress_type=zipfile.ZIP_DEFLATED)
    print(hashlib.sha256(OUTPUT.read_bytes()).hexdigest(), OUTPUT.name)


if __name__ == "__main__":
    build()
