"""Synthetic Canvas HTTPS responses for an isolated copy of the Windows test app."""
import io
import json
import urllib.error
import urllib.parse
import urllib.request


def sample_pdf():
    stream = b"BT /F1 12 Tf 40 700 Td (Sampling variance measures the spread of sample means.) Tj ET"
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length %d >>\nstream\n%s\nendstream" % (len(stream), stream),
    ]
    data = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, value in enumerate(objects, 1):
        offsets.append(len(data))
        data.extend(b"%d 0 obj\n%s\nendobj\n" % (i, value))
    xref = len(data)
    data.extend(b"xref\n0 6\n0000000000 65535 f \n")
    for offset in offsets:
        data.extend(b"%010d 00000 n \n" % offset)
    data.extend(b"trailer << /Size 6 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % xref)
    return bytes(data)


class FixtureTransport:
    def open(self, request, timeout):
        pdf = sample_pdf()
        url = request if isinstance(request, str) else request.full_url
        parts = urllib.parse.urlsplit(url)
        assert parts.netloc == "oc.sjtu.edu.cn"
        if parts.path == "/files/7/download":
            assert isinstance(request, str)
            return io.BytesIO(pdf)
        if request.get_header("Authorization") != "Bearer synthetic-windows-fixture":
            raise urllib.error.HTTPError(url, 401, "Synthetic refusal", {}, None)
        data = {
            "/api/v1/users/self/profile": {"id": 11},
            "/api/v1/courses": [{"id": 42, "name": "统计学测试课"}],
            "/api/v1/courses/42/files": [{"id": 7, "display_name": "抽样 讲义.pdf",
                "size": len(pdf), "url": "https://oc.sjtu.edu.cn/files/7/download"}],
            "/api/v1/courses/42/assignments": [{"id": 9, "name": "练习",
                "description": "Explain how a sample mean varies across repeated samples."}],
        }
        result = io.BytesIO(json.dumps(data[parts.path], ensure_ascii=False).encode())
        result.headers = {}
        return result
