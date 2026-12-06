import zipfile
import xml.etree.ElementTree as ET

PATH = "The_Mansion_Development_Plan_v2.docx"
NS = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
TEXT = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t"
PARAGRAPH = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}p"
TABLE = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}tbl"
ROW = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}tr"
CELL = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}tc"

def paragraph_text(paragraph):
    return "".join(node.text or "" for node in paragraph.iter(TEXT)).strip()

with zipfile.ZipFile(PATH) as doc:
    root = ET.fromstring(doc.read("word/document.xml"))
    body = root.find(".//w:body", NS)
    for child in list(body):
        if child.tag == PARAGRAPH:
            text = paragraph_text(child)
            if text:
                print(text)
        elif child.tag == TABLE:
            for row in child.findall(ROW):
                cells = []
                for cell in row.findall(CELL):
                    value = " ".join(
                        paragraph_text(p) for p in cell.findall(PARAGRAPH)
                    ).strip()
                    cells.append(value)
                if any(cells):
                    print(" | ".join(cells))
