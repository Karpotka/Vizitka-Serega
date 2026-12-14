import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getStore } from "@netlify/blobs";

const FALLBACK_PASSWORD = "123456789";
const MAX_UPLOAD = 3_500_000;
const LAYOUTS = new Set(["carousel", "row1", "row2", "row3", "row4", "text", "clip"]);
const SECTIONS = new Set(["fashion", "music", "commercials"]);
const TYPES = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".m4v": "video/mp4",
};

function password() {
  return process.env.ADMIN_PASSWORD || FALLBACK_PASSWORD;
}

function sign(expiry) {
  return createHmac("sha256", password()).update(String(expiry)).digest("hex");
}

function authorized(request) {
  const header = request.headers.get("x-admin-token") || "";
  const [expiry, signature] = header.split(".");
  if (!expiry || !signature || Number(expiry) < Date.now()) return false;
  const expected = sign(expiry);
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function route(request) {
  const path = new URL(request.url).pathname;
  const marker = "/.netlify/functions/api";
  return path.startsWith(marker) ? path.slice(marker.length) || "/" : path;
}

function store() {
  return getStore("portfolio");
}

function emptyPortfolio() {
  return { order: [], hidden: [], patches: {}, pages: [], groups: {} };
}

function cleanLines(values, limit, count) {
  const lines = [];
  for (const line of values || []) {
    const text = String(line || "").replace(/\r/g, "").trim();
    if (text) lines.push(text.slice(0, limit));
  }
  return lines.slice(0, count);
}

function cleanId(value) {
  const text = String(value || "");
  if (!/^[A-Za-z0-9_-]{1,48}$/.test(text)) throw new Error("Некорректный слайд");
  return text;
}

function cleanSrc(value) {
  const path = String(value || "");
  if (path.includes("..") || !/^assets\/(media|uploads)\/[A-Za-z0-9._/-]+$/.test(path)) {
    throw new Error("Некорректный файл");
  }
  return path;
}

function cleanYoutube(value) {
  const text = String(value || "").trim();
  if (!/^https:\/\/(www\.)?(youtube\.com|youtu\.be)\/\S{3,160}$/.test(text)) {
    throw new Error("Нужна ссылка на YouTube");
  }
  return text;
}

function cleanInset(value) {
  let inset = Number(value);
  if (!Number.isFinite(inset) || inset < 0 || inset > 0.35) inset = 0.094;
  return Math.round(inset * 1000) / 1000;
}

function cleanMedia(items) {
  const media = [];
  for (const item of items || []) {
    if (!item || (item.type !== "image" && item.type !== "video")) continue;
    const entry = { type: item.type, src: cleanSrc(item.src) };
    if (item.type === "video") {
      if (item.poster) entry.poster = cleanSrc(item.poster);
      for (const [key, size] of [["youtube", 180], ["live", 8], ["label", 180]]) {
        const text = String(item[key] || "").trim();
        if (text) entry[key] = text.slice(0, size);
      }
    } else {
      entry.alt = String(item.alt || "").trim().slice(0, 180);
    }
    media.push(entry);
  }
  return media.slice(0, 24);
}

function cleanPortfolio(payload) {
  if (!payload || typeof payload !== "object") throw new Error("Некорректные данные");
  const order = (payload.order || []).map(cleanId);
  const hidden = (payload.hidden || []).map(cleanId);
  const patches = {};
  const rawPatches = payload.patches || {};
  if (typeof rawPatches !== "object") throw new Error("Некорректные правки");
  for (const [key, patch] of Object.entries(rawPatches)) {
    if (!patch || typeof patch !== "object") continue;
    const item = {
      title: cleanLines(patch.title, 180, 4),
      lines: cleanLines(patch.lines, 400, 80),
    };
    if (Array.isArray(patch.media)) {
      const layout = patch.layout || "carousel";
      if (!LAYOUTS.has(layout)) throw new Error("Некорректное расположение");
      item.layout = layout;
      item.media = cleanMedia(patch.media);
    }
    patches[cleanId(key)] = item;
  }
  const pages = [];
  for (const page of payload.pages || []) {
    if (!page || typeof page !== "object") continue;
    const pageId = /^[0-9a-f]{16}$/.test(String(page.id || "")) ? page.id : randomBytes(8).toString("hex");
    let layout = LAYOUTS.has(page.layout) ? page.layout : "carousel";
    const title = cleanLines(Array.isArray(page.title) ? page.title : [page.title], 180, 4);
    const lines = cleanLines(page.lines, 400, 80);
    if (layout === "clip") {
      const clip = page.clip && typeof page.clip === "object" ? page.clip : {};
      pages.push({
        id: pageId,
        title,
        lines,
        images: [],
        layout: "clip",
        clip: {
          src: cleanSrc(clip.src),
          youtube: cleanYoutube(clip.youtube),
          inset: cleanInset(clip.inset),
        },
      });
      continue;
    }
    const images = (page.images || []).filter(Boolean).map(cleanSrc).slice(0, 24);
    pages.push({
      id: pageId,
      title,
      lines,
      images,
      layout: images.length ? layout : "text",
    });
  }
  const groups = {};
  const rawGroups = payload.groups || {};
  if (typeof rawGroups !== "object") throw new Error("Некорректные разделы");
  for (const [key, value] of Object.entries(rawGroups)) {
    if (SECTIONS.has(value)) groups[cleanId(key)] = value;
  }
  return { order, hidden, patches, pages, groups };
}

function referencedUploads(data) {
  const found = new Set();
  for (const page of data.pages || []) {
    for (const image of page.images || []) found.add(image);
    if (page.clip?.src) found.add(page.clip.src);
  }
  for (const patch of Object.values(data.patches || {})) {
    for (const item of patch.media || []) {
      if (item.src) found.add(item.src);
      if (item.poster) found.add(item.poster);
    }
  }
  return found;
}

async function readPortfolio() {
  const saved = await store().get("data", { type: "json" });
  return saved && typeof saved === "object" ? { ...emptyPortfolio(), ...saved } : emptyPortfolio();
}

async function login(request) {
  const payload = await request.json().catch(() => ({}));
  const given = String(payload.password || "");
  const expected = password();
  const left = Buffer.from(given);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    return json(401, { error: "Неверный пароль" });
  }
  const expiry = Date.now() + 12 * 60 * 60 * 1000;
  return json(200, { token: `${expiry}.${sign(expiry)}` });
}

async function upload(request) {
  if (!authorized(request)) return json(401, { error: "Нужно войти" });
  const payload = await request.json().catch(() => {
    throw new Error("Некорректные данные");
  });
  const name = String(payload.name || "photo.jpg").split(/[/\\]/).pop();
  const ext = (name.match(/\.[A-Za-z0-9]+$/) || [""])[0].toLowerCase();
  if (!TYPES[ext]) throw new Error("Можно загрузить jpg, png, webp, gif, mp4, mov или webm");
  const raw = Buffer.from(String(payload.data || ""), "base64");
  if (!raw.length) throw new Error("Файл пустой");
  if (raw.length > MAX_UPLOAD) {
    throw new Error("На опубликованном сайте файл должен быть меньше 3 МБ");
  }
  const filename = `${randomBytes(8).toString("hex")}${ext}`;
  const url = `assets/uploads/${filename}`;
  await store().set(`file/${url}`, raw);
  return json(200, { url });
}

async function savePortfolio(request) {
  if (!authorized(request)) return json(401, { error: "Нужно войти" });
  const portfolio = cleanPortfolio(await request.json());
  const blobs = store();
  await blobs.setJSON("data", portfolio);
  const keep = referencedUploads(portfolio);
  const listed = await blobs.list({ prefix: "file/assets/uploads/" });
  await Promise.all((listed.blobs || []).map(async (blob) => {
    const path = blob.key.slice("file/".length);
    if (!keep.has(path)) await blobs.delete(blob.key);
  }));
  return json(200, portfolio);
}

async function sendFile(path, request) {
  const data = await store().get(`file/${path}`, { type: "arrayBuffer" });
  if (!data) return new Response("Не найдено", { status: 404 });
  const ext = (path.match(/\.[A-Za-z0-9]+$/) || [""])[0].toLowerCase();
  const size = data.byteLength;
  const headers = {
    "content-type": TYPES[ext] || "application/octet-stream",
    "cache-control": "public, max-age=31536000",
    "accept-ranges": "bytes",
    "content-length": String(size),
  };
  const range = request.headers.get("range");
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match && (match[1] || match[2])) {
      const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
      const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
      if (start >= size || start > end) {
        return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
      }
      headers["content-range"] = `bytes ${start}-${end}/${size}`;
      headers["content-length"] = String(end - start + 1);
      return new Response(request.method === "HEAD" ? null : data.slice(start, end + 1), { status: 206, headers });
    }
  }
  return new Response(request.method === "HEAD" ? null : data, { headers });
}

export default async (request) => {
  try {
    const path = route(request);
    if (path.startsWith("/assets/uploads/")) return sendFile(path.replace(/^\//, ""), request);
    if (request.method === "POST" && path.endsWith("/login")) return login(request);
    if (request.method === "POST" && path.endsWith("/upload")) return upload(request);
    if (request.method === "GET" && path.endsWith("/portfolio")) return json(200, await readPortfolio());
    if (request.method === "PUT" && path.endsWith("/portfolio")) return savePortfolio(request);
    return json(404, { error: "Не найдено" });
  } catch (error) {
    return json(400, { error: error.message || "Не получилось сохранить" });
  }
};
