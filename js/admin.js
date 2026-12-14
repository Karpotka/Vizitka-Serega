const menuButton = document.querySelector("#menu-open");
const menu = document.querySelector("#site-menu");
const contacts = document.querySelector("#contacts");
const career = document.querySelector("#career");
const shell = document.createElement("div");
shell.innerHTML = `
  <div class="admin" hidden>
    <div class="admin-card" role="dialog" aria-modal="true" aria-labelledby="admin-title">
      <header class="admin-head">
        <h2 id="admin-title">Личный кабинет</h2>
        <button type="button" class="admin-close" aria-label="Закрыть">×</button>
      </header>
      <form class="admin-login">
        <label>Пароль<input type="password" name="password" autocomplete="current-password" required /></label>
        <p class="admin-error" role="alert"></p>
        <button type="submit">Войти</button>
      </form>
      <div class="admin-desk" hidden>
        <p class="admin-note">Каждый проект стоит в своём разделе: fashion, music или commercials. Когда порядок готов, нажмите «Сохранить».</p>
        <div class="admin-tools">
          <button type="button" class="admin-save">Сохранить</button>
          <button type="button" class="admin-add">Добавить слайд</button>
          <button type="button" class="admin-logout">Выйти</button>
        </div>
        <p class="admin-error" role="alert"></p>
        <div class="admin-edit" hidden></div>
        <div class="admin-slides"></div>
      </div>
    </div>
  </div>
`;
document.body.append(shell);

const panel = shell.querySelector(".admin");
const loginForm = shell.querySelector(".admin-login");
const desk = shell.querySelector(".admin-desk");
const editBox = shell.querySelector(".admin-edit");
const slideList = shell.querySelector(".admin-slides");
sessionStorage.removeItem("admin-token");
let token = "";
const SECTIONS = ["fashion", "music", "commercials"];
let state = { order: [], hidden: [], patches: {}, pages: [], groups: {} };
let editingId = null;

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function linkify(value) {
  return escapeHtml(value).replace(
    /https?:\/\/[^\s<]+/g,
    (url) => `<a href="${url}" target="_blank" rel="noreferrer">${url}</a>`
  );
}

function showError(target, message, ok = false) {
  const node = target.querySelector(".admin-error");
  node.textContent = message || "";
  node.classList.toggle("is-ok", Boolean(ok) && Boolean(message));
}

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (token) headers["X-Admin-Token"] = token;
  const response = await fetch(path, { ...options, headers });
  const payload = await response.json().catch(() => ({}));
  if (response.status === 401) lockAccount();
  if (!response.ok) {
    throw new Error(payload.error || "Не получилось сохранить.");
  }
  return payload;
}

function showDesk(open) {
  loginForm.hidden = open;
  desk.hidden = !open;
}

function lockAccount() {
  token = "";
  sessionStorage.removeItem("admin-token");
  editingId = null;
  editBox.hidden = true;
  editBox.innerHTML = "";
  showDesk(false);
  showError(loginForm, "");
}

function frames() {
  return [...document.querySelectorAll("main .frame")];
}

function titleLines(frame) {
  if (frame.id === "s1") {
    return [frame.querySelector(".home-word"), frame.querySelector(".home-name")]
      .map((node) => node?.textContent.trim() || "")
      .filter(Boolean);
  }
  const title = frame.querySelector(".cover-title");
  if (!title) return [];
  const spans = [...title.querySelectorAll("span")];
  if (spans.length) return spans.map((node) => node.textContent.trim()).filter(Boolean);
  const text = title.textContent.trim();
  return text ? [text] : [];
}

function creditLines(frame) {
  return [...frame.querySelectorAll(".cover-credits p")].map((node) => node.textContent.trim()).filter(Boolean);
}

function mediaKey(node) {
  if (!node) return "";
  return node.dataset.src || node.getAttribute("src") || "";
}

function mediaItems(frame) {
  if (frame.querySelector(".clip-crop")) return null;
  const stage = frame.querySelector(".carousel-stage");
  if (stage) return [...stage.children];
  const photos = frame.querySelector(".cover-photos");
  if (!photos) return null;
  return [...photos.children].filter((node) => node.matches("img, video"));
}

function layoutOf(frame) {
  if (frame.querySelector(".carousel")) return "carousel";
  const photos = frame.querySelector(".cover-photos");
  if (!photos) return "text";
  if (photos.classList.contains("n1")) return "row1";
  if (photos.classList.contains("n3")) return "row3";
  if (photos.classList.contains("n4")) return "row4";
  return "row2";
}

function serializeMedia(node) {
  if (node.tagName === "VIDEO") {
    return {
      type: "video",
      src: mediaKey(node),
      poster: node.getAttribute("poster") || "",
      youtube: node.dataset.youtube || "",
      live: node.dataset.live || "",
      label: node.getAttribute("aria-label") || "",
    };
  }
  return { type: "image", src: mediaKey(node), alt: node.alt || "" };
}

function placeBeforeCredits(slide, node) {
  const credits = slide.querySelector(".cover-credits");
  if (credits) slide.insertBefore(node, credits);
  else slide.append(node);
}

function ensureHost(slide, layout) {
  if (layout === "carousel") {
    slide.querySelector(".cover-photos")?.remove();
    let carousel = slide.querySelector(".carousel");
    if (!carousel) {
      carousel = document.createElement("div");
      carousel.className = "carousel";
      carousel.innerHTML = `<button type="button" class="carousel-prev" aria-label="Предыдущее фото">←</button><div class="carousel-stage"></div><button type="button" class="carousel-next" aria-label="Следующее фото">→</button><p class="carousel-count"></p>`;
      placeBeforeCredits(slide, carousel);
      window.portfolio.bindCarousel(carousel);
    }
    return carousel.querySelector(".carousel-stage");
  }
  slide.querySelector(".carousel")?.remove();
  let photos = slide.querySelector(".cover-photos");
  if (!photos) {
    photos = document.createElement("div");
    placeBeforeCredits(slide, photos);
  }
  const kind = { row1: "n1", row2: "n2", row3: "n3", row4: "n4" }[layout] || "n2";
  photos.className = `cover-photos ${kind}`;
  return photos;
}

function createMedia(item) {
  if (item.type === "video") {
    const video = document.createElement("video");
    video.dataset.src = item.src;
    video.playsInline = true;
    video.preload = "none";
    video.muted = true;
    video.setAttribute("playsinline", "");
    video.setAttribute("preload", "none");
    video.setAttribute("muted", "");
    if (item.poster) video.setAttribute("poster", item.poster);
    if (item.youtube) video.dataset.youtube = item.youtube;
    if (item.live) video.dataset.live = item.live;
    if (item.label) video.setAttribute("aria-label", item.label);
    const markReady = () => {
      if (video.readyState >= 2) video.classList.add("is-ready");
    };
    video.addEventListener("loadeddata", markReady);
    video.addEventListener("playing", markReady);
    return video;
  }
  const image = document.createElement("img");
  image.loading = "lazy";
  image.decoding = "async";
  image.dataset.src = item.src;
  image.alt = item.alt || "";
  return image;
}

function applyMedia(frame, layout, media) {
  const slide = frame.querySelector(".slide");
  const pool = new Map();
  (mediaItems(frame) || []).forEach((node) => {
    const key = mediaKey(node);
    node.remove();
    if (key && !pool.has(key)) pool.set(key, node);
  });
  const host = ensureHost(slide, layout);
  media.forEach((item) => host.append(pool.get(item.src) || createMedia(item)));
  const carousel = slide.querySelector(".carousel");
  if (carousel) window.portfolio.bindCarousel(carousel);
}

function setTitle(frame, lines) {
  const clean = lines.map((line) => line.trim()).filter(Boolean);
  if (frame.id === "s1") {
    const boxes = [...frame.querySelectorAll(".box p")];
    boxes.forEach((node, index) => {
      node.textContent = clean[index] || node.textContent;
    });
    return;
  }
  let title = frame.querySelector(".cover-title");
  const slide = frame.querySelector(".slide");
  if (!title) {
    title = document.createElement("h2");
    title.className = "cover-title";
    slide.prepend(title);
    slide.classList.add("cover");
  }
  title.innerHTML = (clean.length ? clean : ["Без названия"]).map((line) => `<span>${escapeHtml(line)}</span>`).join("");
}

function setCredits(frame, lines) {
  const slide = frame.querySelector(".slide");
  let credits = slide.querySelector(".cover-credits");
  const clean = lines.map((line) => line.trim()).filter(Boolean);
  if (!clean.length) {
    credits?.remove();
    return;
  }
  const full = Boolean(credits?.classList.contains("full"));
  if (!credits) {
    credits = document.createElement("div");
    credits.className = "cover-credits";
    credits.dataset.autofit = "1";
    credits.dataset.max = "2";
    slide.append(credits);
  }
  const inner = document.createElement("div");
  inner.className = "inner";
  inner.innerHTML = clean.map((line) => `<p>${linkify(line)}</p>`).join("");
  credits.replaceChildren(inner);
  if (full) credits.classList.add("full");
}

function applyPatch(frame, patch) {
  if (Array.isArray(patch.title)) setTitle(frame, patch.title);
  if (Array.isArray(patch.lines)) setCredits(frame, patch.lines);
  if (Array.isArray(patch.media) && !frame.querySelector(".clip-crop")) {
    applyMedia(frame, patch.layout || "carousel", patch.media);
  }
}

function clipData(frame) {
  const crop = frame.querySelector(".clip-crop");
  const video = crop?.querySelector("video");
  if (!crop || !video) return null;
  const inset = Number.parseFloat(crop.style.getPropertyValue("--inset"));
  return {
    src: mediaKey(video),
    youtube: video.dataset.youtube || "",
    inset: Number.isFinite(inset) ? inset : 0.094,
  };
}

function applyClip(frame, clip) {
  const slide = frame.querySelector(".slide");
  slide.querySelector(".carousel")?.remove();
  let photos = slide.querySelector(".cover-photos");
  if (!photos) {
    photos = document.createElement("div");
    placeBeforeCredits(slide, photos);
  }
  photos.className = "cover-photos n1";
  photos.replaceChildren();
  const crop = document.createElement("div");
  crop.className = "clip-crop";
  crop.style.setProperty("--inset", String(clip.inset));
  crop.append(createMedia({
    type: "video",
    src: clip.src,
    youtube: clip.youtube,
    label: titleLines(frame)[0] || "клип",
  }));
  photos.append(crop);
}

function renderCustom(page) {
  const section = document.createElement("section");
  section.className = "frame";
  section.id = `c-${page.id}`;
  section.dataset.custom = "1";
  section.dataset.pageId = page.id;
  const slide = document.createElement("div");
  slide.className = "slide cover";
  section.append(slide);
  section.dataset.section = SECTIONS.includes(page.section) ? page.section : "fashion";
  const titles = Array.isArray(page.title) ? page.title : (page.title ? [page.title] : []);
  setTitle(section, titles);
  setCredits(section, page.lines || []);
  if (page.layout === "clip" && page.clip) applyClip(section, page.clip);
  else {
    const images = (page.images || []).map((src) => ({ type: "image", src, alt: "" }));
    if (images.length) applyMedia(section, page.layout || "carousel", images);
  }
  return section;
}

function sectionName(frame) {
  return SECTIONS.includes(frame.dataset.section) ? frame.dataset.section : "fashion";
}

function syncCoverLinks() {
  SECTIONS.forEach((name) => {
    const link = document.querySelector(`.home-sections a[data-section="${name}"]`);
    if (!link) return;
    const target = frames().find((frame) => frame.id !== "s1" && frame.dataset.section === name && !frame.hidden);
    link.hidden = !target;
    if (target) link.href = `#${target.id}`;
  });
}

function arrangeSections(order) {
  const rank = new Map((order || frames().map((frame) => frame.id)).map((id, index) => [id, index]));
  const main = document.querySelector("main");
  const cover = document.getElementById("s1");
  const buckets = { fashion: [], music: [], commercials: [] };
  frames().forEach((frame) => {
    if (frame.id === "s1") return;
    const name = sectionName(frame);
    frame.dataset.section = name;
    buckets[name].push(frame);
  });
  if (cover) main.append(cover);
  SECTIONS.forEach((name) => {
    buckets[name]
      .sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9))
      .forEach((frame) => main.append(frame));
  });
  syncCoverLinks();
}

function applyPortfolio(data) {
  state = {
    order: data.order || [],
    hidden: data.hidden || [],
    patches: data.patches || {},
    pages: data.pages || [],
    groups: data.groups || {},
  };
  document.querySelectorAll("main .frame[data-custom]").forEach((node) => node.remove());
  frames().forEach((frame) => {
    frame.hidden = false;
    const patch = state.patches[frame.id];
    if (patch) applyPatch(frame, patch);
    if (frame.id !== "s1" && state.groups[frame.id]) frame.dataset.section = state.groups[frame.id];
  });
  const main = document.querySelector("main");
  state.pages.forEach((page) => main.append(renderCustom(page)));
  arrangeSections(state.order);
  const hidden = new Set(state.hidden);
  frames().forEach((frame) => {
    frame.hidden = hidden.has(frame.id);
  });
  syncCoverLinks();
  window.portfolio?.openHash();
  window.portfolio?.fitText();
  window.portfolio?.updateCount();
}

function snapshot(frame) {
  const patch = { title: titleLines(frame), lines: creditLines(frame) };
  if (!frame.querySelector(".clip-crop")) {
    const items = mediaItems(frame);
    if (items) {
      patch.layout = layoutOf(frame);
      patch.media = items.map(serializeMedia);
    }
  }
  return patch;
}

function collectPages() {
  return frames()
    .filter((frame) => frame.dataset.custom === "1")
    .map((frame) => {
      const clip = clipData(frame);
      if (clip) {
        return {
          id: frame.dataset.pageId,
          title: titleLines(frame),
          lines: creditLines(frame),
          images: [],
          layout: "clip",
          clip,
        };
      }
      return {
        id: frame.dataset.pageId,
        title: titleLines(frame),
        lines: creditLines(frame),
        images: (mediaItems(frame) || []).filter((node) => node.tagName === "IMG").map(mediaKey),
        layout: layoutOf(frame),
      };
    });
}

function youtubeOk(value) {
  return /^https:\/\/(www\.)?(youtube\.com|youtu\.be)\//.test(String(value || "").trim());
}

function assertVideoFile(file) {
  if (!/\.(mp4|mov|webm|m4v)$/i.test(file.name)) throw new Error("Видео нужно в mp4, mov или webm");
  if (file.size > 40 * 1024 * 1024) throw new Error("Видео больше 40 МБ");
}

function insetOptions(value) {
  const current = Number.isFinite(Number(value)) ? Number(value) : 0.094;
  const options = [
    [0, "Без обрезки"],
    [0.094, "Обрезать поля"],
    [0.141, "Обрезать сильнее"],
  ];
  if (!options.some(([item]) => Math.abs(item - current) < 0.001)) options.push([current, "Текущая обрезка"]);
  return options.map(([item, label]) => `<option value="${item}"${Math.abs(item - current) < 0.001 ? " selected" : ""}>${label}</option>`).join("");
}

function newPageId() {
  return [...crypto.getRandomValues(new Uint8Array(8))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function savePortfolio() {
  arrangeSections();
  state.order = frames().map((frame) => frame.id);
  state.hidden = frames().filter((frame) => frame.hidden).map((frame) => frame.id);
  state.pages = collectPages();
  state.groups = {};
  frames().forEach((frame) => {
    if (frame.id !== "s1") state.groups[frame.id] = frame.dataset.section;
  });
  const saved = await api("/api/portfolio", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(state),
  });
  state = { ...state, ...saved, groups: saved.groups || state.groups };
  window.portfolio?.fitText();
  window.portfolio?.updateCount();
}

function slideName(frame) {
  const lines = titleLines(frame);
  return lines.join(" ") || "Без названия";
}

function renderBoard() {
  slideList.innerHTML = "";
  const cover = document.getElementById("s1");
  if (cover) {
    const label = document.createElement("p");
    label.className = "admin-section";
    label.textContent = "portfolio";
    slideList.append(label, slideRow(cover, []));
  }
  SECTIONS.forEach((name) => {
    const items = frames().filter((frame) => frame.id !== "s1" && frame.dataset.section === name);
    const label = document.createElement("p");
    label.className = "admin-section";
    label.textContent = name;
    slideList.append(label);
    items.forEach((frame) => slideList.append(slideRow(frame, items)));
  });
}

function slideRow(frame, siblings) {
  const row = document.createElement("div");
  row.className = `admin-slide${frame.hidden ? " is-hidden" : ""}`;
  const name = document.createElement("strong");
  name.textContent = slideName(frame);
  row.append(name);
  if (frame.id !== "s1") {
    const section = document.createElement("select");
    section.setAttribute("aria-label", "Раздел");
    SECTIONS.forEach((item) => {
      const option = document.createElement("option");
      option.value = item;
      option.textContent = item;
      option.selected = frame.dataset.section === item;
      section.append(option);
    });
    section.addEventListener("change", () => setSection(frame.id, section.value));
    const index = siblings.findIndex((item) => item.id === frame.id);
    const up = document.createElement("button");
    up.type = "button";
    up.textContent = "вверх";
    up.disabled = index <= 0;
    up.addEventListener("click", () => moveFrame(frame.id, -1));
    const down = document.createElement("button");
    down.type = "button";
    down.textContent = "вниз";
    down.disabled = index === siblings.length - 1;
    down.addEventListener("click", () => moveFrame(frame.id, 1));
    row.append(section, up, down);
  }
  const edit = document.createElement("button");
  edit.type = "button";
  edit.textContent = "править";
  edit.addEventListener("click", () => openEditor(frame.id));
  const hide = document.createElement("button");
  hide.type = "button";
  hide.textContent = frame.hidden ? "показать" : "скрыть";
  hide.addEventListener("click", () => toggleHidden(frame.id));
  row.append(edit, hide);
  if (frame.dataset.custom === "1") {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "удалить";
    remove.addEventListener("click", () => removeFrame(frame.id));
    row.append(remove);
  }
  return row;
}

async function moveFrame(id, delta) {
  const frame = document.getElementById(id);
  const siblings = frames().filter((item) => item.dataset.section === frame.dataset.section);
  const index = siblings.findIndex((item) => item.id === id);
  const next = index + delta;
  if (next < 0 || next >= siblings.length) return;
  const order = frames().map((item) => item.id);
  const target = siblings[next].id;
  order.splice(order.indexOf(id), 1);
  const at = order.indexOf(target);
  order.splice(delta < 0 ? at : at + 1, 0, id);
  arrangeSections(order);
  try {
    await savePortfolio();
    renderBoard();
    showError(desk, "");
  } catch (error) {
    showError(desk, error.message);
  }
}

async function setSection(id, section) {
  const frame = document.getElementById(id);
  if (!SECTIONS.includes(section) || frame.dataset.section === section) return;
  frame.dataset.section = section;
  const order = [];
  let placed = false;
  frames().forEach((item) => {
    if (item.id === id) return;
    order.push(item.id);
    const later = frames().some((other) => other.id !== id && other.dataset.section === section && order.indexOf(other.id) === -1);
    if (!later && !placed) {
      order.push(id);
      placed = true;
    }
  });
  if (!placed) order.push(id);
  arrangeSections(order);
  try {
    await savePortfolio();
    renderBoard();
    showError(desk, "");
  } catch (error) {
    showError(desk, error.message);
  }
}

async function toggleHidden(id) {
  const frame = document.getElementById(id);
  frame.hidden = !frame.hidden;
  try {
    await savePortfolio();
    renderBoard();
  } catch (error) {
    frame.hidden = !frame.hidden;
    showError(desk, error.message);
  }
}

async function removeFrame(id) {
  const frame = document.getElementById(id);
  if (!confirm(`Удалить слайд «${slideName(frame)}»?`)) return;
  frame.remove();
  if (editingId === id) {
    editingId = null;
    editBox.hidden = true;
  }
  try {
    await savePortfolio();
    renderBoard();
  } catch (error) {
    showError(desk, error.message);
  }
}

function openEditor(id) {
  const frame = document.getElementById(id);
  editingId = id;
  const clip = clipData(frame);
  const ownClip = Boolean(clip) && frame.dataset.custom === "1";
  const items = clip ? null : (mediaItems(frame) || []).map(serializeMedia);
  const layout = layoutOf(frame);
  editBox.hidden = false;
  editBox.innerHTML = `
    <p class="admin-note">${escapeHtml(slideName(frame))}</p>
    <label>Заголовок, каждая строка отдельно<textarea name="title" rows="2">${escapeHtml(titleLines(frame).join("\n"))}</textarea></label>
    ${frame.id === "s1" ? "" : `<label>Подписи, каждая с новой строки<textarea name="lines" rows="6">${escapeHtml(creditLines(frame).join("\n"))}</textarea></label>`}
    ${ownClip ? `<label>Ссылка на YouTube<input name="youtube" value="${escapeHtml(clip.youtube)}" required /></label>
    <label>Обрезка полей<select name="inset">${insetOptions(clip.inset)}</select></label>
    <label>Заменить видео<input type="file" name="video" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm,.m4v" /></label>
    <p class="admin-note">Ролик включается со звуком. Нажатие открывает YouTube.</p>` : ""}
    ${items ? `<label>Расположение фото
      <select name="layout">
        <option value="carousel">Карусель, по две</option>
        <option value="row1">Одно крупное</option>
        <option value="row2">Два в ряд</option>
        <option value="row3">Три в ряд</option>
        <option value="row4">Сетка 2×2</option>
      </select>
    </label>
    <div class="admin-photos"></div>
    <label>Добавить фото<input type="file" name="files" accept="image/jpeg,image/png,image/webp,image/gif" multiple /></label>` : ""}
    ${clip && !ownClip ? `<p class="admin-note">На этом слайде ролик не переставляется. Можно поменять заголовок и подписи.</p>` : ""}
    <div class="admin-actions">
      <button type="button" class="save-edit">Сохранить слайд</button>
      <button type="button" class="close-edit">Закрыть</button>
    </div>
  `;
  const layoutInput = editBox.querySelector("[name=layout]");
  if (layoutInput) layoutInput.value = ["carousel", "row1", "row2", "row3", "row4"].includes(layout) ? layout : "carousel";
  const draft = items ? items.map((item) => ({ ...item })) : null;
  const photos = editBox.querySelector(".admin-photos");

  function paintPhotos() {
    if (!photos || !draft) return;
    photos.innerHTML = "";
    if (!draft.length) {
      photos.innerHTML = `<p class="admin-note">На слайде пока нет фото</p>`;
      return;
    }
    const others = frames().filter((item) => item.id !== id && !item.querySelector(".clip-crop"));
    draft.forEach((item, index) => {
      const row = document.createElement("div");
      row.className = "admin-photo";
      if (item.type === "image") {
        const image = document.createElement("img");
        image.src = item.file ? URL.createObjectURL(item.file) : item.src;
        image.alt = "";
        row.append(image);
      } else {
        const label = document.createElement("span");
        label.textContent = "видео";
        row.append(label);
      }
      const caption = document.createElement("span");
      caption.textContent = item.type === "video" ? (item.label || "видео") : "фото";
      row.append(caption);
      const earlier = document.createElement("button");
      earlier.type = "button";
      earlier.textContent = "левее";
      earlier.disabled = index === 0;
      earlier.addEventListener("click", () => {
        [draft[index - 1], draft[index]] = [draft[index], draft[index - 1]];
        paintPhotos();
      });
      const later = document.createElement("button");
      later.type = "button";
      later.textContent = "правее";
      later.disabled = index === draft.length - 1;
      later.addEventListener("click", () => {
        [draft[index + 1], draft[index]] = [draft[index], draft[index + 1]];
        paintPhotos();
      });
      row.append(earlier, later);
      if (item.type === "image") {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "убрать";
        remove.addEventListener("click", () => {
          draft.splice(index, 1);
          paintPhotos();
        });
        const target = document.createElement("select");
        target.innerHTML = `<option value="">перенести на слайд</option>${others.map((itemFrame) => `<option value="${escapeHtml(itemFrame.id)}">${escapeHtml(slideName(itemFrame))}</option>`).join("")}`;
        target.addEventListener("change", () => {
          item.moveTo = target.value;
        });
        row.append(remove, target);
      }
      photos.append(row);
    });
  }
  paintPhotos();

  editBox.querySelector(".close-edit").addEventListener("click", () => {
    editingId = null;
    editBox.hidden = true;
    editBox.innerHTML = "";
  });
  editBox.querySelector(".save-edit").addEventListener("click", async () => {
    showError(desk, "");
    const button = editBox.querySelector(".save-edit");
    button.disabled = true;
    try {
      setTitle(frame, editBox.querySelector("[name=title]").value.split("\n"));
      const linesInput = editBox.querySelector("[name=lines]");
      if (linesInput) setCredits(frame, linesInput.value.split("\n"));
      if (ownClip) {
        const youtube = editBox.querySelector("[name=youtube]").value.trim();
        if (!youtubeOk(youtube)) throw new Error("Нужна ссылка на YouTube");
        const file = editBox.querySelector("[name=video]").files[0];
        let src = clip.src;
        if (file) {
          assertVideoFile(file);
          const uploaded = await fileToPayload(file);
          src = uploaded.url;
        }
        applyClip(frame, {
          src,
          youtube,
          inset: Number(editBox.querySelector("[name=inset]").value),
        });
      }
      if (draft) {
        const files = [...(editBox.querySelector("[name=files]").files || [])];
        for (const file of files) {
          if (draft.length >= 24) throw new Error("На слайде не больше 24 фото");
          const uploaded = await fileToPayload(file);
          draft.push({ type: "image", src: uploaded.url, alt: file.name });
        }
        const stay = [];
        for (const item of draft) {
          if (item.moveTo) {
            const target = document.getElementById(item.moveTo);
            if (!target || target.querySelector(".clip-crop")) continue;
            const current = (mediaItems(target) || []).map(serializeMedia);
            current.push({ type: "image", src: item.src, alt: item.alt || "" });
            applyMedia(target, layoutOf(target) === "text" ? "carousel" : layoutOf(target), current);
            if (target.dataset.custom !== "1") state.patches[target.id] = snapshot(target);
          } else {
            stay.push(item);
          }
        }
        applyMedia(frame, editBox.querySelector("[name=layout]").value, stay);
      }
      if (frame.dataset.custom !== "1") state.patches[frame.id] = snapshot(frame);
      await savePortfolio();
      editingId = null;
      editBox.hidden = true;
      editBox.innerHTML = "";
      renderBoard();
    } catch (error) {
      showError(desk, error.message);
    } finally {
      button.disabled = false;
    }
  });
  editBox.scrollIntoView({ block: "nearest" });
}

async function fileToPayload(file) {
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(new Error("Не удалось прочитать файл"));
    reader.readAsDataURL(file);
  });
  return api("/api/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: file.name, data }),
  });
}

function openNewSlide() {
  editingId = "new";
  editBox.hidden = false;
  editBox.innerHTML = `
    <p class="admin-note">Новый слайд</p>
    <label>Раздел
      <select name="section">
        <option value="fashion">fashion</option>
        <option value="music">music</option>
        <option value="commercials">commercials</option>
      </select>
    </label>
    <label>Тип
      <select name="kind">
        <option value="photos">Фото</option>
        <option value="clip">Клип</option>
      </select>
    </label>
    <label>Заголовок, каждая строка отдельно<textarea name="title" rows="2" required></textarea></label>
    <label>Подписи, каждая с новой строки<textarea name="lines" rows="5"></textarea></label>
    <div class="kind-photos">
      <label>Расположение фото
        <select name="layout">
          <option value="carousel">Карусель, по две</option>
          <option value="row1">Одно крупное</option>
          <option value="row2">Два в ряд</option>
          <option value="row3">Три в ряд</option>
          <option value="row4">Сетка 2×2</option>
        </select>
      </label>
      <label>Фото<input type="file" name="files" accept="image/jpeg,image/png,image/webp,image/gif" multiple /></label>
    </div>
    <div class="kind-clip" hidden>
      <label>Видео<input type="file" name="video" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm,.m4v" /></label>
      <label>Ссылка на YouTube<input name="youtube" placeholder="https://youtu.be/..." /></label>
      <label>Обрезка полей<select name="inset">${insetOptions(0.094)}</select></label>
      <p class="admin-note">Ролик начнётся со звуком. Нажатие откроет YouTube. Обрезка убирает размытые поля по бокам.</p>
    </div>
    <div class="admin-actions">
      <button type="button" class="save-edit">Добавить</button>
      <button type="button" class="close-edit">Закрыть</button>
    </div>
  `;
  editBox.querySelector("[name=kind]").addEventListener("change", (event) => {
    const clip = event.target.value === "clip";
    editBox.querySelector(".kind-photos").hidden = clip;
    editBox.querySelector(".kind-clip").hidden = !clip;
  });
  editBox.querySelector(".close-edit").addEventListener("click", () => {
    editingId = null;
    editBox.hidden = true;
  });
  editBox.querySelector(".save-edit").addEventListener("click", async () => {
    showError(desk, "");
    const button = editBox.querySelector(".save-edit");
    button.disabled = true;
    try {
      const title = editBox.querySelector("[name=title]").value.split("\n").map((line) => line.trim()).filter(Boolean);
      if (!title.length) throw new Error("Нужен заголовок");
      const lines = editBox.querySelector("[name=lines]").value.split("\n");
      const clipKind = editBox.querySelector("[name=kind]").value === "clip";
      let page;
      if (clipKind) {
        const file = editBox.querySelector("[name=video]").files[0];
        if (!file) throw new Error("Добавьте видео");
        assertVideoFile(file);
        const youtube = editBox.querySelector("[name=youtube]").value.trim();
        if (!youtubeOk(youtube)) throw new Error("Нужна ссылка на YouTube");
        const uploaded = await fileToPayload(file);
        page = {
          id: newPageId(),
          title,
          lines,
          images: [],
          layout: "clip",
          clip: {
            src: uploaded.url,
            youtube,
            inset: Number(editBox.querySelector("[name=inset]").value),
          },
        };
      } else {
        const files = [...(editBox.querySelector("[name=files]").files || [])];
        if (files.length > 24) throw new Error("На слайде не больше 24 фото");
        const images = [];
        for (const file of files) {
          const uploaded = await fileToPayload(file);
          images.push(uploaded.url);
        }
        page = {
          id: newPageId(),
          title,
          lines,
          images,
          layout: images.length ? editBox.querySelector("[name=layout]").value : "text",
        };
      }
      page.section = editBox.querySelector("[name=section]").value;
      const section = renderCustom(page);
      document.querySelector("main").append(section);
      await savePortfolio();
      editingId = null;
      editBox.hidden = true;
      renderBoard();
      section.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (error) {
      showError(desk, error.message);
    } finally {
      button.disabled = false;
    }
  });
}

function setMenu(open) {
  menu.hidden = !open;
  menuButton.setAttribute("aria-expanded", open ? "true" : "false");
  document.body.classList.toggle("menu-open", open);
}

function showView(name) {
  setMenu(false);
  contacts.hidden = name !== "contacts";
  career.hidden = name !== "career";
  panel.hidden = name !== "account";
  document.body.classList.toggle("view-contacts", name === "contacts");
  document.body.classList.toggle("view-career", name === "career");
  document.body.classList.toggle("view-account", name === "account");
  lockAccount();
  if (name === "career") career.scrollTop = 0;
  if (name === "home") {
    history.replaceState(null, "", location.pathname + location.search);
    window.portfolio?.filterSection(null);
    window.portfolio?.updateCount();
    window.portfolio?.getFrames()[0]?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  if (name === "account") loginForm.querySelector("input")?.focus();
}

const accountButton = menu.querySelector("[data-view='account']");
accountButton.hidden = true;

let menuPresses = 0;
let menuPressTimer = 0;

menuButton.addEventListener("click", () => {
  menuPresses += 1;
  window.clearTimeout(menuPressTimer);
  if (menuPresses >= 3) {
    accountButton.hidden = false;
    menuPresses = 0;
  } else {
    menuPressTimer = window.setTimeout(() => {
      menuPresses = 0;
    }, 8000);
  }
  setMenu(menu.hidden);
});
menu.querySelectorAll("[data-view]").forEach((button) => {
  button.addEventListener("click", () => showView(button.dataset.view));
});

shell.querySelector(".admin-close").addEventListener("click", () => showView("home"));
panel.addEventListener("click", (event) => {
  if (event.target === panel) showView("home");
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  showError(loginForm, "");
  try {
    const result = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: new FormData(loginForm).get("password") }),
    });
    const payload = await result.json().catch(() => ({}));
    if (!result.ok) {
      throw new Error(payload.error || "Кабинет открывается на компьютере, когда сайт запущен локальным сервером.");
    }
    token = payload.token;
    loginForm.reset();
    showDesk(true);
    renderBoard();
  } catch (error) {
    showError(loginForm, error.message);
  }
});

desk.querySelector(".admin-save").addEventListener("click", async () => {
  const button = desk.querySelector(".admin-save");
  button.disabled = true;
  showError(desk, "");
  try {
    await savePortfolio();
    renderBoard();
    showError(desk, "Сохранено", true);
  } catch (error) {
    showError(desk, error.message);
  } finally {
    button.disabled = false;
  }
});
desk.querySelector(".admin-add").addEventListener("click", openNewSlide);
desk.querySelector(".admin-logout").addEventListener("click", lockAccount);

async function loadPortfolio() {
  try {
    const response = await fetch("/api/portfolio");
    if (response.ok) return response.json();
  } catch (error) {
    /* статическая копия ниже */
  }
  try {
    const response = await fetch("data/portfolio.json");
    if (response.ok) return response.json();
  } catch (error) {
    /* правок ещё нет */
  }
  return null;
}

loadPortfolio().then((data) => {
  if (data) applyPortfolio(data);
}).catch(() => {});
