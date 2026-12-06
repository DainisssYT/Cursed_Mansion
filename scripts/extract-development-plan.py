import zipfile
import xml.etree.ElementTree as ET

path = "The_Mansion_Development_Plan_v2.docx"
ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
with zipfile.ZipFile(path) as doc:
    root = ET.fromstring(doc.read("word/document.xml"))
for paragraph in root.findall(".//w:p", ns):
    text = "".join(node.text or "" for node in paragraph.findall(".//w:t", ns))
    if text.strip():
        print(text)
