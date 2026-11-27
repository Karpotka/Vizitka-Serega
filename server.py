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
UPLOAD_DIR = os.path.join(ROOT, "assets", "uploads")
PASSWORD = "123456789"
MAX_UPLOAD = 15 * 1024 * 1024

TOKENS = set()
LOCK = threading.Lock()

ALLOWED_EXT = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif"}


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
        if urlparse(self.path).path == "/api/pages":
            self.respond(200, load_pages())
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
        payload = self.read_json(22 * 1024 * 1024)
        if not authorized(self):
            self.respond(401, {"error": "Нужно войти"})
            return
        name = os.path.basename(str(payload.get("name") or "photo.jpg"))
        ext = os.path.splitext(name)[1].lower()
        if ext not in ALLOWED_EXT:
            raise ValueError("Можно загрузить jpg, png, webp или gif")
        raw = base64.b64decode(payload.get("data") or "", validate=True)
        if not raw or len(raw) > MAX_UPLOAD:
            raise ValueError("Файл пустой или больше 15 МБ")
        os.makedirs(UPLOAD_DIR, exist_ok=True)
        filename = f"{secrets.token_hex(8)}{ext}"
        with open(os.path.join(UPLOAD_DIR, filename), "wb") as handle:
            handle.write(raw)
        self.respond(200, {"url": f"assets/uploads/{filename}"})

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
