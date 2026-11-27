#!/usr/bin/env python3
"""Rebuild the PowerPoint portfolio as a 16:9 site."""

import html
import os
import re
import struct
from xml.etree import ElementTree as ET

ROOT = os.path.dirname(os.path.abspath(__file__))
PPT = "/tmp/pptx-portfolio"
MEDIA = os.path.join(ROOT, "assets", "media")
OUT = os.path.join(ROOT, "index.html")

NS = {
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
SW, SH = 24384000, 13716000
URL_RE = re.compile(r"https?://[^\s<>]+")


def pct(value, total):
    return float(value) / total * 100


def pt_to_cqh(pt):
    return pt / 1080 * 100


def font_css(typeface):
    name = (typeface or "").lower()
    if "light" in name:
        weight = 300
    elif "medium" in name or name in {"+mn-lt", "+mj-lt"}:
        weight = 500
    elif "bold" in name:
        weight = 700
    else:
        weight = 400
    family = '"Helvetica Neue", Helvetica, Arial, sans-serif'
    return family, weight


def load_rels(path):
    rels = {}
    if not os.path.exists(path):
        return rels
    root = ET.parse(path).getroot()
    for rel in root:
        rels[rel.attrib["Id"]] = rel.attrib.get("Target", "")
    return rels


def image_size(path):
    try:
        with open(path, "rb") as handle:
            head = handle.read(32)
            if head.startswith(b"\x89PNG\r\n\x1a\n"):
                handle.seek(16)
                return struct.unpack(">II", handle.read(8))
            if head[:2] != b"\xff\xd8":
                return None
            data = head + handle.read(800_000)
        index = 2
        while index < len(data) - 9:
            if data[index] != 0xFF:
                index += 1
                continue
            marker = data[index + 1]
            if marker in (0xC0, 0xC1, 0xC2):
                height, width = struct.unpack(">HH", data[index + 5 : index + 9])
                return width, height
            if marker in (0xD8, 0xD9):
                index += 2
                continue
            if index + 4 > len(data):
                break
            segment = struct.unpack(">H", data[index + 2 : index + 4])[0]
            index += 2 + segment
    except OSError:
        return None
    return None


def placeholder(shape):
    node = shape.find("./p:nvSpPr/p:nvPr/p:ph", NS)
    if node is None:
        node = shape.find(".//p:ph", NS)
    if node is None:
        return None
    return {"type": node.attrib.get("type", "body"), "idx": node.attrib.get("idx")}


def xfrm_of(shape):
    node = shape.find("./p:spPr/a:xfrm", NS)
    if node is None:
        node = shape.find("./p:xfrm", NS)
    if node is None:
        return None
    off = node.find("a:off", NS)
    ext = node.find("a:ext", NS)
    if off is None or ext is None:
        return None
    return {
        "x": int(off.attrib.get("x", 0)),
        "y": int(off.attrib.get("y", 0)),
        "cx": int(ext.attrib.get("cx", 0)),
        "cy": int(ext.attrib.get("cy", 0)),
        "rot": int(node.attrib.get("rot", 0)),
    }


def body_props(shape):
    node = shape.find("./p:txBody/a:bodyPr", NS)
    props = {}
    if node is not None:
        for key in ("anchor", "wrap", "lIns", "tIns", "rIns", "bIns"):
            if key in node.attrib:
                props[key] = node.attrib[key]
        if node.find("a:spAutoFit", NS) is not None or node.find("a:normAutofit", NS) is not None:
            props["autofit"] = True
    return props


def local_style(shape):
    style = {}
    lst = shape.find("./p:txBody/a:lstStyle/a:lvl1pPr", NS)
    if lst is not None:
        if "algn" in lst.attrib:
            style["algn"] = lst.attrib["algn"]
        defr = lst.find("a:defRPr", NS)
        if defr is not None:
            if "sz" in defr.attrib:
                style["sz"] = int(defr.attrib["sz"])
            latin = defr.find("a:latin", NS)
            if latin is not None:
                style["font"] = latin.attrib.get("typeface")
    paragraphs = []
    body = shape.find("./p:txBody", NS)
    if body is None:
        return style, paragraphs
    for para in body.findall("a:p", NS):
        ppr = para.find("a:pPr", NS)
        align = ppr.attrib.get("algn") if ppr is not None else None
        defr = ppr.find("a:defRPr", NS) if ppr is not None else None
        font = None
        size = None
        if defr is not None:
            if "sz" in defr.attrib:
                size = int(defr.attrib["sz"])
            latin = defr.find("a:latin", NS)
            if latin is not None:
                font = latin.attrib.get("typeface")
        chunks = []
        for child in list(para):
            tag = child.tag.split("}")[-1]
            if tag == "br":
                chunks.append({"br": True})
            elif tag == "r":
                text_node = child.find("a:t", NS)
                text = text_node.text or "" if text_node is not None else ""
                rpr = child.find("a:rPr", NS)
                link = None
                if rpr is not None and f"{REL}id" in rpr.attrib:
                    link = rpr.attrib[f"{REL}id"]
                if rpr is not None and "sz" in rpr.attrib:
                    size = int(rpr.attrib["sz"])
                chunks.append({"text": text, "link": link})
        paragraphs.append({"align": align, "font": font, "sz": size, "chunks": chunks})
    return style, paragraphs


def layout_placeholders(path):
    root = ET.parse(path).getroot()
    items = []
    for shape in root.findall(".//p:sp", NS):
        ph = placeholder(shape)
        if not ph:
            continue
        style, _ = local_style(shape)
        items.append(
            {
                **ph,
                "xfrm": xfrm_of(shape),
                "body": body_props(shape),
                "style": style,
            }
        )
    return items


def match_placeholder(items, ph):
    if not ph:
        return None
    aliases = {"ctrTitle": "title", "subTitle": "body"}
    if ph.get("idx"):
        for item in items:
            if item.get("idx") == ph["idx"]:
                return item
    wanted = {ph["type"], aliases.get(ph["type"], ph["type"])}
    for item in items:
        if item["type"] in wanted or aliases.get(item["type"]) in wanted:
            return item
    return None


def master_styles():
    root = ET.parse(os.path.join(PPT, "ppt/slideMasters/slideMaster1.xml")).getroot()
    styles = {}
    tx = root.find(".//p:txStyles", NS)
    for child in list(tx):
        name = child.tag.split("}")[-1]
        lvl = child.find("a:lvl1pPr", NS)
        defr = lvl.find("a:defRPr", NS)
        latin = defr.find("a:latin", NS)
        styles[name] = {
            "sz": int(defr.attrib["sz"]),
            "font": latin.attrib.get("typeface") if latin is not None else "Helvetica Neue",
            "algn": lvl.attrib.get("algn", "l"),
        }
    phs = {}
    for shape in root.findall(".//p:sp", NS):
        ph = placeholder(shape)
        if ph:
            phs[ph["type"]] = body_props(shape)
    return styles, phs


def linkify(text, href=None):
    if href:
        return f'<a href="{html.escape(href, quote=True)}" target="_blank" rel="noreferrer">{html.escape(text)}</a>'
    pieces = []
    last = 0
    for match in URL_RE.finditer(text):
        pieces.append(html.escape(text[last : match.start()]))
        url = match.group(0)
        pieces.append(
            f'<a href="{html.escape(url, quote=True)}" target="_blank" rel="noreferrer">{html.escape(url)}</a>'
        )
        last = match.end()
    pieces.append(html.escape(text[last:]))
    return "".join(pieces)


def slide_order():
    pres = ET.parse(os.path.join(PPT, "ppt/presentation.xml"))
    rels = load_rels(os.path.join(PPT, "ppt/_rels/presentation.xml.rels"))
    order = []
    for node in pres.findall(".//p:sldId", NS):
        target = rels[node.attrib[f"{REL}id"]]
        order.append(os.path.basename(target))
    return order


def build():
    styles, master_ph = master_styles()
    layouts = {}
    layout_dir = os.path.join(PPT, "ppt/slideLayouts")
    for name in os.listdir(layout_dir):
        if name.endswith(".xml"):
            layouts[name] = layout_placeholders(os.path.join(layout_dir, name))

    parts = []
    for index, name in enumerate(slide_order(), 1):
        slide_path = os.path.join(PPT, "ppt/slides", name)
        rels = load_rels(os.path.join(PPT, "ppt/slides/_rels", name + ".rels"))
        layout_name = "slideLayout3.xml"
        for target in rels.values():
            if "slideLayout" in target:
                layout_name = os.path.basename(target)
        layout = layouts.get(layout_name, [])
        root = ET.parse(slide_path).getroot()
        chunks = []
        for shape in root.find(".//p:spTree", NS):
            tag = shape.tag.split("}")[-1]
            if tag == "pic":
                chunks.append(render_pic(shape, rels))
            elif tag == "sp":
                chunks.append(render_text(shape, layout, styles, master_ph, rels))
        body = "\n".join(chunk for chunk in chunks if chunk)
        parts.append(
            f'<section class="frame" id="s{index}" data-slide="{index}">\n'
            f'  <div class="slide" role="group" aria-label="Слайд {index}">\n{body}\n  </div>\n'
            f"</section>"
        )
        print(f"slide {index:02d} {name} layout {layout_name}")

    document = f"""<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>portfolio — Semenikhin Sergey</title>
  <meta name="description" content="Portfolio of Semenikhin Sergey. Producer, style and art direction." />
  <link rel="stylesheet" href="css/styles.css" />
</head>
<body>
  <main>
{chr(10).join(parts)}
  </main>
  <nav class="pager" aria-label="Слайды">
    <button type="button" id="prev" aria-label="Предыдущий слайд">←</button>
    <span id="count">1 / {len(parts)}</span>
    <button type="button" id="next" aria-label="Следующий слайд">→</button>
  </nav>
  <button type="button" id="menu-open" class="menu-open" aria-label="Меню" aria-expanded="false">
    <span></span>
    <span></span>
    <span></span>
  </button>
  <nav id="site-menu" class="site-menu" hidden>
    <button type="button" data-view="home">HOME</button>
    <button type="button" data-view="contacts">Контакты</button>
    <button type="button" data-view="account">Личный кабинет</button>
  </nav>
  <section id="contacts" class="contacts-page" hidden>
    <p class="eyebrow">Контакты</p>
    <h1>Semenikhin Sergey</h1>
    <p class="role">producer</p>
    <ul class="contact-list">
      <li><a href="tel:+79835247466">tel +79835247466</a></li>
      <li><a href="https://instagram.com/sergeosemenikhin" target="_blank" rel="noreferrer">Inst @sergeosemenikhin</a></li>
      <li><a href="mailto:semenikhin39@gmail.com">mail semenikhin39@gmail.com</a></li>
      <li><a href="https://t.me/sergeo39" target="_blank" rel="noreferrer">tg @sergeo39</a></li>
    </ul>
  </section>
  <script src="js/main.js"></script>
  <script src="js/admin.js"></script>
</body>
</html>
"""
    with open(OUT, "w", encoding="utf-8") as handle:
        handle.write(document)
    print("wrote", OUT, "slides", len(parts))


def render_pic(shape, rels):
    box = xfrm_of(shape)
    if not box or box["cx"] <= 0 or box["cy"] <= 0:
        return ""
    blip = shape.find(".//a:blip", NS)
    video = shape.find(".//a:videoFile", NS)
    if video is None:
        video = shape.find(".//p:video", NS)
    poster_id = blip.attrib.get(f"{REL}embed") if blip is not None else None
    video_id = None
    if video is not None:
        video_id = video.attrib.get(f"{REL}link") or video.attrib.get(f"{REL}embed")
    poster = basename(rels.get(poster_id, "")) if poster_id else ""
    movie = basename(rels.get(video_id, "")) if video_id else ""
    name = shape.find(".//p:cNvPr", NS)
    label = name.attrib.get("name", "") if name is not None else ""
    style = box_style(box)
    fit = object_fit(poster, box)
    if movie:
        poster_attr = f' poster="assets/media/{html.escape(poster, quote=True)}"' if poster else ""
        return (
            f'    <div class="media" style="{style}">'
            f'<video src="assets/media/{html.escape(movie, quote=True)}"{poster_attr} '
            f'playsinline preload="none" style="object-fit:{fit}" '
            f'aria-label="{html.escape(label)}"></video></div>'
        )
    if not poster:
        return ""
    return (
        f'    <div class="media" style="{style}">'
        f'<img src="assets/media/{html.escape(poster, quote=True)}" alt="{html.escape(label)}" '
        f'style="object-fit:{fit}" /></div>'
    )


def object_fit(filename, box):
    if not filename:
        return "cover"
    size = image_size(os.path.join(MEDIA, filename))
    if not size or not box["cx"] or not box["cy"]:
        return "cover"
    image_ratio = size[0] / size[1]
    box_ratio = box["cx"] / box["cy"]
    if box_ratio == 0:
        return "cover"
    if abs(image_ratio / box_ratio - 1) <= 0.04:
        return "fill"
    return "cover"


def render_text(shape, layout, styles, master_ph, rels):
    ph = placeholder(shape)
    if ph and ph["type"] == "sldNum":
        return ""
    style, paragraphs = local_style(shape)
    lines = []
    for para in paragraphs:
        text = "".join(chunk.get("text", "") for chunk in para["chunks"])
        if text.strip() or any(chunk.get("br") for chunk in para["chunks"]):
            lines.append(para)
        elif para["chunks"]:
            lines.append(para)
    visible = [para for para in paragraphs if "".join(chunk.get("text", "") for chunk in para["chunks"]).strip()]
    if not visible:
        return ""
    layout_ph = match_placeholder(layout, ph)
    box = xfrm_of(shape)
    if box is None and layout_ph:
        box = layout_ph.get("xfrm")
    if not box or box["cx"] <= 0 or box["cy"] <= 0:
        return ""
    body = body_props(shape)
    layout_body = layout_ph["body"] if layout_ph else {}
    master_body = {}
    if ph:
        master_body = master_ph.get(ph["type"]) or master_ph.get(
            {"ctrTitle": "title", "subTitle": "body"}.get(ph["type"], ""), {}
        )
    anchor = body.get("anchor") or layout_body.get("anchor") or master_body.get("anchor") or "t"
    wrap = body.get("wrap") or layout_body.get("wrap") or "square"

    def inset(key):
        for source in (body, layout_body, master_body):
            if key in source:
                return int(source[key])
        return 91440

    box = {
        **box,
        "x": box["x"] + inset("lIns"),
        "y": box["y"] + inset("tIns"),
        "cx": max(0, box["cx"] - inset("lIns") - inset("rIns")),
        "cy": max(0, box["cy"] - inset("tIns") - inset("bIns")),
    }
    kind = "otherStyle"
    if ph and ph["type"] in {"title", "ctrTitle"}:
        kind = "titleStyle"
    elif ph and ph["type"] in {"body", "subTitle"}:
        kind = "bodyStyle"
    base = styles[kind]
    layout_style = layout_ph["style"] if layout_ph else {}
    size = None
    font = None
    for para in visible:
        if para.get("sz"):
            size = para["sz"]
        if para.get("font"):
            font = para["font"]
    size = size or style.get("sz") or layout_style.get("sz") or base["sz"]
    font = font or style.get("font") or layout_style.get("font") or base["font"]
    align = visible[0].get("align") or style.get("algn") or layout_style.get("algn") or base["algn"]
    _family, weight = font_css(font)
    family = "'Helvetica Neue', Helvetica, Arial, sans-serif"
    cqh = f"{pt_to_cqh(size / 100):.3f}"
    classes = ["box", f"anchor-{anchor}", f"align-{align}"]
    if wrap == "none":
        classes.append("nowrap")
    autofit = "1" if body.get("autofit") else "0"
    html_lines = []
    for para in paragraphs:
        text = "".join(chunk.get("text", "") for chunk in para["chunks"] if not chunk.get("br"))
        if not text.strip() and not any(chunk.get("text", "").strip() for chunk in para["chunks"]):
            if paragraphs.index(para) not in (0, len(paragraphs) - 1):
                html_lines.append("<p>&nbsp;</p>")
            continue
        rendered = []
        for chunk in para["chunks"]:
            if chunk.get("br"):
                rendered.append("<br />")
                continue
            href = None
            if chunk.get("link"):
                href = rels.get(chunk["link"])
                if href and not href.startswith("http"):
                    href = None
            rendered.append(linkify(chunk.get("text", ""), href))
        html_lines.append(f"<p>{''.join(rendered)}</p>")
    if not html_lines:
        return ""
    style_attr = box_style(box)
    rot = ""
    if box.get("rot"):
        rot = f";transform:rotate({box['rot'] / 60000:.2f}deg)"
    return (
        f'    <div class="{" ".join(classes)}" data-autofit="{autofit}" data-max="{cqh}" '
        f'style="{style_attr}{rot}">'
        f'<div class="inner" style="font-family:{family};font-weight:{weight};font-size:{cqh}cqh">'
        f'{"".join(html_lines)}</div></div>'
    )


def basename(target):
    return os.path.basename(target.split("?")[0]) if target else ""


def box_style(box):
    return (
        f"left:{pct(box['x'], SW):.4f}%;top:{pct(box['y'], SH):.4f}%;"
        f"width:{pct(box['cx'], SW):.4f}%;height:{pct(box['cy'], SH):.4f}%"
    )


if __name__ == "__main__":
    build()
