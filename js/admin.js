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
        <form class="admin-form">
          <label>Тип страницы
            <select name="type">
              <option value="title">Заголовок и подписи</option>
              <option value="photos">Фотографии</option>
            </select>
          </label>
          <label>Заголовок<input type="text" name="title" maxlength="180" /></label>
          <label class="for-title">Подписи, каждая с новой строки<textarea name="lines" rows="6"></textarea></label>
          <label class="for-photos">Фото, до 4<input type="file" name="files" accept="image/jpeg,image/png,image/webp,image/gif" multiple /></label>
          <div class="admin-current"></div>
          <label>Куда поставить
            <select name="after">
              <option value="end">В конец</option>
              <option value="current">После открытого слайда</option>
            </select>
          </label>
          <p class="admin-error" role="alert"></p>
          <div class="admin-actions">
            <button type="submit">Добавить страницу</button>
            <button type="button" class="admin-cancel" hidden>Отмена</button>
            <button type="button" class="admin-logout">Выйти</button>
          </div>
        </form>
        <ul class="admin-list"></ul>
      </div>
    </div>
  </div>
`;
document.body.append(shell);

const panel = shell.querySelector(".admin");
const loginForm = shell.querySelector(".admin-login");
const desk = shell.querySelector(".admin-desk");
const form = shell.querySelector(".admin-form");
const list = shell.querySelector(".admin-list");
const currentPhotos = shell.querySelector(".admin-current");
sessionStorage.removeItem("admin-token");
let token = "";
let pages = [];
let editing = null;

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

function showError(target, message) {
  target.querySelector(".admin-error").textContent = message || "";
}

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (token) headers["X-Admin-Token"] = token;
  const response = await fetch(path, { ...options, headers });
  const payload = await response.json().catch(() => ({}));
  if (response.status === 401) {
    lockAccount();
  }
  if (!response.ok) throw new Error(payload.error || "Не получилось сохранить");
  return payload;
}

function showDesk(open) {
  loginForm.hidden = open;
  desk.hidden = !open;
}

function lockAccount() {
  token = "";
  sessionStorage.removeItem("admin-token");
  resetForm();
  showDesk(false);
  showError(loginForm, "");
}

function photoLayout(count) {
  if (count <= 1) return [{ left: 32.5, top: 8, width: 35, height: 84 }];
  if (count === 2) {
    return [
      { left: 14, top: 12, width: 34, height: 76 },
      { left: 52, top: 12, width: 34, height: 76 },
    ];
  }
  if (count === 3) {
    return [
      { left: 4, top: 18, width: 28, height: 64 },
      { left: 36, top: 8, width: 28, height: 84 },
      { left: 68, top: 18, width: 28, height: 64 },
    ];
  }
  return [
    { left: 14, top: 5, width: 34, height: 43 },
    { left: 52, top: 5, width: 34, height: 43 },
    { left: 14, top: 52, width: 34, height: 43 },
    { left: 52, top: 52, width: 34, height: 43 },
  ];
}

function renderPage(page) {
  const section = document.createElement("section");
  section.className = "frame";
  section.id = `c-${page.id}`;
  section.dataset.custom = "1";
  section.dataset.pageId = page.id;
  const slide = document.createElement("div");
  slide.className = "slide";
  slide.setAttribute("role", "group");
  slide.setAttribute("aria-label", page.title || "Новая страница");

  if (page.type === "photos") {
    photoLayout(page.images.length).forEach((box, index) => {
      const image = page.images[index];
      if (!image) return;
      const media = document.createElement("div");
      media.className = "media";
      media.style.left = `${box.left}%`;
      media.style.top = `${box.top}%`;
      media.style.width = `${box.width}%`;
      media.style.height = `${box.height}%`;
      media.innerHTML = `<img src="${escapeHtml(image)}" alt="${escapeHtml(page.title || "")}" style="object-fit:cover" />`;
      slide.append(media);
    });
  } else {
    slide.className = "slide cover";
    const title = document.createElement("h2");
    title.className = "cover-title";
    title.innerHTML = linkify(page.title || "");
    slide.append(title);
    if (page.lines.length) {
      const credits = document.createElement("div");
      credits.className = "cover-credits";
      credits.dataset.autofit = "1";
      credits.dataset.max = "2";
      const rows = page.lines.map((line) => `<p>${linkify(line)}</p>`).join("");
      credits.innerHTML = `<div class="inner">${rows}</div>`;
      slide.append(credits);
    }
  }

  section.append(slide);
  return section;
}

function mountPages() {
  document.querySelectorAll("main .frame[data-custom]").forEach((node) => node.remove());
  const main = document.querySelector("main");
  pages.forEach((page) => {
    const section = renderPage(page);
    const anchor = page.after && page.after !== "end" ? document.getElementById(page.after) : null;
    if (!anchor) {
      main.append(section);
      return;
    }
    let node = anchor;
    while (node.nextElementSibling?.dataset.custom === "1") node = node.nextElementSibling;
    node.after(section);
  });
  window.portfolio?.fitText();
  window.portfolio?.updateCount();
}

function renderList() {
  list.innerHTML = "";
  if (!pages.length) {
    list.innerHTML = `<li class="admin-empty">Пока нет добавленных страниц</li>`;
    return;
  }
  pages.forEach((page) => {
    const item = document.createElement("li");
    const name = page.title || (page.type === "photos" ? "Фотографии" : "Без названия");
    item.innerHTML = `<span>${escapeHtml(name)}</span><span>${page.type === "photos" ? "фото" : "текст"}</span>`;
    const edit = document.createElement("button");
    edit.type = "button";
    edit.textContent = "Изменить";
    edit.addEventListener("click", () => startEdit(page));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Удалить";
    remove.addEventListener("click", () => removePage(page));
    item.append(edit, remove);
    list.append(item);
  });
}

function toggleFields() {
  const photos = form.type.value === "photos";
  form.querySelector(".for-photos").hidden = !photos;
  form.querySelector(".for-title").hidden = photos;
  form.title.required = !photos;
}

function resetForm() {
  editing = null;
  form.reset();
  currentPhotos.innerHTML = "";
  form.querySelector("[type=submit]").textContent = "Добавить страницу";
  form.querySelector(".admin-cancel").hidden = true;
  toggleFields();
  showError(form, "");
}

function startEdit(page) {
  editing = page;
  form.type.value = page.type;
  form.title.value = page.title || "";
  form.lines.value = (page.lines || []).join("\n");
  form.after.value = page.after && page.after !== "end" ? "current" : "end";
  currentPhotos.innerHTML = (page.images || []).map((image) => `<img src="${escapeHtml(image)}" alt="" />`).join("");
  form.querySelector("[type=submit]").textContent = "Сохранить";
  form.querySelector(".admin-cancel").hidden = false;
  toggleFields();
  showError(form, "");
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

async function removePage(page) {
  if (!confirm(`Удалить страницу «${page.title || "без названия"}»?`)) return;
  await api(`/api/pages/${page.id}`, { method: "DELETE" });
  pages = pages.filter((item) => item.id !== page.id);
  if (editing?.id === page.id) resetForm();
  mountPages();
  renderList();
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
    document.querySelector("#s1")?.scrollIntoView({ behavior: "smooth", block: "start" });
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
    const payload = await result.json();
    if (!result.ok) throw new Error(payload.error || "Неверный пароль");
    token = payload.token;
    loginForm.reset();
    showDesk(true);
    pages = await api("/api/pages");
    renderList();
  } catch (error) {
    showError(loginForm, error.message);
  }
});

form.type.addEventListener("change", toggleFields);
form.querySelector(".admin-cancel").addEventListener("click", resetForm);
form.querySelector(".admin-logout").addEventListener("click", () => {
  lockAccount();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  showError(form, "");
  const submit = form.querySelector("[type=submit]");
  submit.disabled = true;
  try {
    const data = new FormData(form);
    let images = editing?.images ? [...editing.images] : [];
    const files = [...(data.getAll("files") || [])].filter((file) => file && file.size);
    if (files.length) {
      if (files.length > 4) throw new Error("Можно не больше 4 фото");
      images = [];
      for (const file of files) {
        const uploaded = await fileToPayload(file);
        images.push(uploaded.url);
      }
    }
    const visible = [...document.querySelectorAll("main .frame")].find((frame) => {
      const box = frame.getBoundingClientRect();
      return box.top >= -20 && box.top < window.innerHeight * 0.6;
    });
    let after = "end";
    if (data.get("after") === "current" && visible) after = visible.id;
    else if (editing && data.get("after") !== "end") after = editing.after;
    const page = {
      type: data.get("type"),
      title: data.get("title"),
      lines: String(data.get("lines") || "").split("\n"),
      images,
      after,
    };
    const saved = editing
      ? await api(`/api/pages/${editing.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(page),
        })
      : await api("/api/pages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(page),
        });
    pages = await api("/api/pages");
    mountPages();
    renderList();
    resetForm();
    showView("home");
    document.getElementById(`c-${saved.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    showError(form, error.message);
  } finally {
    submit.disabled = false;
  }
});

toggleFields();

api("/api/pages")
  .then((loaded) => {
    pages = loaded;
    mountPages();
  })
  .catch(() => {});
