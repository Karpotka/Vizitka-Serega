#!/usr/bin/env python3
"""Сайт портфолио и админка, которая сохраняет новые страницы."""

import base64
import hmac
import json
import os
import re
import secrets
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
PAGES_PATH = os.path.join(ROOT, "data", "pages.json")
PORTFOLIO_PATH = os.path.join(ROOT, "data", "portfolio.json")
UPLOAD_DIR = os.path.join(ROOT, "assets", "uploads")
PASSWORD = "123456789"
MAX_UPLOAD = 15 * 1024 * 1024
MAX_VIDEO = 40 * 1024 * 1024

TOKENS = set()
LOCK = threading.Lock()

ALLOWED_EXT = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif"}
VIDEO_EXT = {".mp4", ".mov", ".webm", ".m4v"}


def load_pages():
    if not os.path.exists(PAGES_PATH):
        return []
    with open(PAGES_PATH, encoding="utf-8") as handle:
        data = json.load(handle)
    return data if isinstance(data, list) else []


def save_pages(pages):
    os.makedirs(os.path.dirname(PAGES_PATH), exist_ok=True)
    temporary = PAGES_PATH + ".tmp"
    with open(temporary, "w", encoding="utf-8") as handle:
        json.dump(pages, handle, ensure_ascii=False, indent=2)
    os.replace(temporary, PAGES_PATH)


def empty_portfolio():
    return {"order": [], "hidden": [], "patches": {}, "pages": migrated_pages()}


def migrated_pages():
    pages = []
    for page in load_pages():
        title = page.get("title")
        pages.append({
            "id": page.get("id") or secrets.token_hex(8),
            "title": title if isinstance(title, list) else ([title] if title else []),
            "lines": page.get("lines") or [],
            "images": page.get("images") or [],
            "layout": page.get("layout") or ("photos" if page.get("images") else "text"),
        })
    return pages


def load_portfolio():
    if not os.path.exists(PORTFOLIO_PATH):
        return empty_portfolio()
    with open(PORTFOLIO_PATH, encoding="utf-8") as handle:
        data = json.load(handle)
    if not isinstance(data, dict):
        return empty_portfolio()
    data.setdefault("order", [])
    data.setdefault("hidden", [])
    data.setdefault("patches", {})
    data.setdefault("pages", [])
    data.setdefault("groups", {})
    return data


def save_portfolio(data):
    os.makedirs(os.path.dirname(PORTFOLIO_PATH), exist_ok=True)
    temporary = PORTFOLIO_PATH + ".tmp"
    with open(temporary, "w", encoding="utf-8") as handle:
        json.dump(data, handle, ensure_ascii=False, indent=2)
    os.replace(temporary, PORTFOLIO_PATH)


def clean_id(value):
    text = str(value or "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,48}", text):
        raise ValueError("Некорректный слайд")
    return text


def clean_src(value):
    path = str(value or "")
    if ".." in path or not re.fullmatch(r"assets/(media|uploads)/[A-Za-z0-9._/-]+", path):
        raise ValueError("Некорректный файл")
    return path


def clean_lines(values, limit, count):
    lines = []
    for line in values or []:
        text = str(line or "").replace("\r", "").strip()
        if text:
            lines.append(text[:limit])
    return lines[:count]


def clean_media(items):
    media = []
    for item in items or []:
        if not isinstance(item, dict):
            continue
        kind = item.get("type")
        if kind not in {"image", "video"}:
            continue
        entry = {"type": kind, "src": clean_src(item.get("src"))}
        if kind == "video":
            poster = str(item.get("poster") or "")
            if poster:
                entry["poster"] = clean_src(poster)
            for key, size in (("youtube", 180), ("live", 8), ("label", 180)):
                text = str(item.get(key) or "").strip()
                if text:
                    entry[key] = text[:size]
        else:
            entry["alt"] = str(item.get("alt") or "").strip()[:180]
        media.append(entry)
    return media[:24]


def clean_youtube(value):
    text = str(value or "").strip()
    if not re.fullmatch(r"https://(www\.)?(youtube\.com|youtu\.be)/[^\s]{3,160}", text):
        raise ValueError("Нужна ссылка на YouTube")
    return text


def clean_inset(value):
    try:
        inset = float(value)
    except (TypeError, ValueError):
        inset = 0.094
    if inset < 0 or inset > 0.35:
        inset = 0.094
    return round(inset, 3)


def clean_portfolio(payload):
    layouts = {"carousel", "row1", "row2", "row3", "row4", "text", "clip"}
    order = [clean_id(item) for item in payload.get("order") or []]
    hidden = [clean_id(item) for item in payload.get("hidden") or []]
    patches = {}
    raw_patches = payload.get("patches") or {}
    if not isinstance(raw_patches, dict):
        raise ValueError("Некорректные правки")
    for key, patch in raw_patches.items():
        if not isinstance(patch, dict):
            continue
        slide_id = clean_id(key)
        item = {
            "title": clean_lines(patch.get("title"), 180, 4),
            "lines": clean_lines(patch.get("lines"), 400, 80),
        }
        if isinstance(patch.get("media"), list):
            layout = patch.get("layout") or "carousel"
            if layout not in layouts:
                raise ValueError("Некорректное расположение")
            item["layout"] = layout
            item["media"] = clean_media(patch.get("media"))
        patches[slide_id] = item
    pages = []
    for page in payload.get("pages") or []:
        if not isinstance(page, dict):
            continue
        page_id = str(page.get("id") or "")
        if not re.fullmatch(r"[0-9a-f]{16}", page_id):
            page_id = secrets.token_hex(8)
        layout = page.get("layout") or "carousel"
        if layout not in layouts:
            layout = "carousel"
        title = page.get("title")
        if isinstance(title, str):
            title = [title]
        title = clean_lines(title, 180, 4)
        lines = clean_lines(page.get("lines"), 400, 80)
        if layout == "clip":
            clip = page.get("clip") if isinstance(page.get("clip"), dict) else {}
            pages.append({
                "id": page_id,
                "title": title,
                "lines": lines,
                "images": [],
                "layout": "clip",
                "clip": {
                    "src": clean_src(clip.get("src")),
                    "youtube": clean_youtube(clip.get("youtube")),
                    "inset": clean_inset(clip.get("inset")),
                },
            })
            continue
        images = [clean_src(image) for image in page.get("images") or [] if image][:24]
        pages.append({
            "id": page_id,
            "title": title,
            "lines": lines,
            "images": images,
            "layout": layout if images else "text",
        })
    sections = {"fashion", "music", "commercials"}
    groups = {}
    raw_groups = payload.get("groups") or {}
    if not isinstance(raw_groups, dict):
        raise ValueError("Некорректные разделы")
    for key, value in raw_groups.items():
        if value not in sections:
            continue
        groups[clean_id(key)] = value
    return {"order": order, "hidden": hidden, "patches": patches, "pages": pages, "groups": groups}


def referenced_uploads(data):
    found = set()
    for page in data.get("pages", []):
        for image in page.get("images", []):
            found.add(image)
        clip = page.get("clip") if isinstance(page.get("clip"), dict) else {}
        found.add(clip.get("src", ""))
    for patch in data.get("patches", {}).values():
        for item in patch.get("media", []):
            found.add(item.get("src", ""))
            found.add(item.get("poster", ""))
    return {item for item in found if item.startswith("assets/uploads/")}


def forget_uploads(previous, current):
    keep = referenced_uploads(current)
    for image in referenced_uploads(previous) - keep:
        path = os.path.join(ROOT, image)
        if os.path.isfile(path):
            os.remove(path)


def authorized(handler):
    header = handler.headers.get("X-Admin-Token", "")
    return bool(header) and header in TOKENS


def clean_text(value, limit):
    text = " ".join(str(value or "").split())
    return text[:limit]


def clean_page(payload, previous=None):
    kind = payload.get("type")
    if kind not in {"title", "photos"}:
        raise ValueError("Выберите тип страницы")
    title = clean_text(payload.get("title"), 180)
    lines = []
    for line in payload.get("lines") or []:
        text = clean_text(line, 280)
        if text:
            lines.append(text)
    lines = lines[:30]
    images = []
    for image in payload.get("images") or []:
        path = str(image or "")
        if not path.startswith("assets/uploads/") or ".." in path:
            raise ValueError("Некорректный файл фото")
        images.append(path)
    images = images[:4]
    after = clean_text(payload.get("after") or "end", 40) or "end"
    if kind == "title" and not title:
        raise ValueError("Нужен заголовок")
    if kind == "photos" and not images:
        raise ValueError("Добавьте хотя бы одно фото")
    page = {
        "id": previous["id"] if previous else secrets.token_hex(8),
        "type": kind,
        "title": title,
        "lines": lines,
        "images": images,
        "after": after,
    }
    return page


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/pages":
            self.respond(200, load_portfolio().get("pages", []))
            return
        if path == "/api/portfolio":
            self.respond(200, load_portfolio())
            return
        super().do_GET()

    def do_POST(self):
        path = urlparse(self.path).path
        try:
            if path == "/api/login":
                self.login()
            elif path == "/api/upload":
                self.upload()
            elif path == "/api/pages":
                self.create_page()
            else:
                self.respond(404, {"error": "Не найдено"})
        except ValueError as error:
            self.respond(400, {"error": str(error)})

    def do_PUT(self):
        if urlparse(self.path).path == "/api/portfolio":
            try:
                self.write_portfolio()
            except ValueError as error:
                self.respond(400, {"error": str(error)})
            return
        match = re.fullmatch(r"/api/pages/([0-9a-f]{16})", urlparse(self.path).path)
        if not match:
            self.respond(404, {"error": "Не найдено"})
            return
        try:
            self.update_page(match.group(1))
        except ValueError as error:
            self.respond(400, {"error": str(error)})

    def do_DELETE(self):
        match = re.fullmatch(r"/api/pages/([0-9a-f]{16})", urlparse(self.path).path)
        if not match:
            self.respond(404, {"error": "Не найдено"})
            return
        self.delete_page(match.group(1))

    def login(self):
        payload = self.read_json()
        password = str(payload.get("password") or "")
        if not hmac.compare_digest(password, PASSWORD):
            self.respond(401, {"error": "Неверный пароль"})
            return
        token = secrets.token_hex(24)
        TOKENS.add(token)
        self.respond(200, {"token": token})

    def upload(self):
        payload = self.read_json(56 * 1024 * 1024)
        if not authorized(self):
            self.respond(401, {"error": "Нужно войти"})
            return
        name = os.path.basename(str(payload.get("name") or "photo.jpg"))
        ext = os.path.splitext(name)[1].lower()
        video = ext in VIDEO_EXT
        if ext not in ALLOWED_EXT and not video:
            raise ValueError("Можно загрузить jpg, png, webp, gif, mp4, mov или webm")
        raw = base64.b64decode(payload.get("data") or "", validate=True)
        limit = MAX_VIDEO if video else MAX_UPLOAD
        if not raw or len(raw) > limit:
            raise ValueError("Файл пустой или больше 40 МБ" if video else "Файл пустой или больше 15 МБ")
        os.makedirs(UPLOAD_DIR, exist_ok=True)
        filename = f"{secrets.token_hex(8)}{ext}"
        with open(os.path.join(UPLOAD_DIR, filename), "wb") as handle:
            handle.write(raw)
        self.respond(200, {"url": f"assets/uploads/{filename}"})

    def write_portfolio(self):
        payload = self.read_json(2_000_000)
        if not authorized(self):
            self.respond(401, {"error": "Нужно войти"})
            return
        portfolio = clean_portfolio(payload)
        with LOCK:
            previous = load_portfolio() if os.path.exists(PORTFOLIO_PATH) else {"pages": [], "patches": {}}
            save_portfolio(portfolio)
            forget_uploads(previous, portfolio)
        self.respond(200, portfolio)

    def create_page(self):
        payload = self.read_json()
        if not authorized(self):
            self.respond(401, {"error": "Нужно войти"})
            return
        page = clean_page(payload)
        with LOCK:
            pages = load_pages()
            pages.append(page)
            save_pages(pages)
        self.respond(200, page)

    def update_page(self, page_id):
        payload = self.read_json()
        if not authorized(self):
            self.respond(401, {"error": "Нужно войти"})
            return
        with LOCK:
            pages = load_pages()
            current = next((item for item in pages if item.get("id") == page_id), None)
            if current is None:
                self.respond(404, {"error": "Страница не найдена"})
                return
            page = clean_page(payload, current)
            pages = [page if item.get("id") == page_id else item for item in pages]
            save_pages(pages)
        self.respond(200, page)

    def delete_page(self, page_id):
        if not authorized(self):
            self.respond(401, {"error": "Нужно войти"})
            return
        with LOCK:
            pages = load_pages()
            target = next((item for item in pages if item.get("id") == page_id), None)
            if target is None:
                self.respond(404, {"error": "Страница не найдена"})
                return
            pages = [item for item in pages if item.get("id") != page_id]
            used = {image for item in pages for image in item.get("images", [])}
            for image in target.get("images", []):
                if image not in used and image.startswith("assets/uploads/"):
                    path = os.path.join(ROOT, image)
                    if os.path.isfile(path):
                        os.remove(path)
            save_pages(pages)
        self.respond(200, {"ok": True})

    def read_json(self, limit=1_000_000):
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > limit:
            raise ValueError("Слишком большой запрос")
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8"))
        except json.JSONDecodeError as error:
            raise ValueError("Некорректные данные") from error

    def respond(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        print("[%s] %s" % (self.log_date_time_string(), fmt % args))


if __name__ == "__main__":
    os.makedirs(UPLOAD_DIR, exist_ok=True)
    server = ThreadingHTTPServer(("127.0.0.1", 8766), Handler)
    print("Портфолио: http://127.0.0.1:8766")
    server.serve_forever()
