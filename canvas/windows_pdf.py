"""PDF text and numbered source-page previews for the bundled Windows runtime."""
from contextlib import closing
from io import BytesIO
import pypdfium2 as pdfium


def pages(source):
    with closing(pdfium.PdfDocument(source)) as doc:
        for number in range(len(doc)):
            with closing(doc[number]) as page, closing(page.get_textpage()) as text:
                yield {"locator": f"第 {number + 1} 页", "page": number + 1,
                       "text": text.get_text_bounded()}


def preview_page(filename, number):
    with closing(pdfium.PdfDocument(filename)) as doc:
        if not 1 <= number <= len(doc):
            raise ValueError("页码超出这份 PDF 的范围。")
        with closing(doc[number - 1]) as page:
            scale = min(2.5, 1600 / max(page.get_size()))
            with closing(page.render(scale=scale)) as bitmap, bitmap.to_pil() as image:
                output = BytesIO()
                image.save(output, format="PNG")
                return output.getvalue()
