const count = document.querySelector("#count");

function getFrames() {
  return [...document.querySelectorAll("main .frame")];
}

function currentIndex() {
  const frames = getFrames();
  const mark = window.scrollY + window.innerHeight * 0.35;
  let index = 0;
  frames.forEach((frame, i) => {
    if (frame.offsetTop <= mark) index = i;
  });
  return index;
}

function updateCount() {
  const frames = getFrames();
  count.textContent = `${Math.min(currentIndex() + 1, frames.length)} / ${frames.length}`;
  syncVideos();
}

function syncVideos() {
  const active = getFrames()[currentIndex()];
  document.querySelectorAll("main video").forEach((video) => {
    const carousel = video.closest(".carousel");
    const visibleItem = !carousel || video.classList.contains("is-active");
    const onScreen = Boolean(active && active.contains(video) && visibleItem);
    if (!onScreen) {
      video.pause();
      video.muted = true;
      delete video.dataset.hold;
      delete video.dataset.sound;
      return;
    }
    if (video.dataset.hold === "1") return;
    video.loop = true;
    video.playsInline = true;
    if (video.dataset.sound !== "1") video.muted = true;
    if (!video.paused) return;
    video.preload = "auto";
    video.play().catch(() => {});
  });
}

function go(index) {
  const frames = getFrames();
  const next = Math.max(0, Math.min(frames.length - 1, index));
  frames[next].scrollIntoView({ behavior: "smooth", block: "start" });
}

function fitText() {
  document.querySelectorAll(".box[data-autofit='1'], .cover-credits[data-autofit='1']").forEach((box) => {
    const inner = box.querySelector(".inner");
    const max = parseFloat(box.dataset.max);
    let low = 0.35;
    let high = max;
    let best = low;
    for (let step = 0; step < 16; step += 1) {
      const mid = (low + high) / 2;
      inner.style.fontSize = `${mid}cqh`;
      const tooWide = inner.scrollWidth > box.clientWidth + 1;
      const tooTall = inner.scrollHeight > box.clientHeight + 1;
      if (tooWide || tooTall) high = mid;
      else {
        best = mid;
        low = mid;
      }
    }
    inner.style.fontSize = `${best}cqh`;
  });
}

function showCarousel(carousel, index) {
  const items = [...carousel.querySelectorAll(".carousel-stage > *")];
  if (!items.length) return;
  const next = (index + items.length) % items.length;
  items.forEach((item, i) => {
    const on = i === next;
    item.classList.toggle("is-active", on);
    if (item.tagName === "VIDEO" && !on) item.pause();
  });
  carousel.dataset.index = String(next);
  const label = carousel.querySelector(".carousel-count");
  if (label) label.textContent = `${next + 1} / ${items.length}`;
  syncVideos();
}

document.querySelectorAll(".carousel").forEach((carousel) => {
  showCarousel(carousel, 0);
  carousel.querySelector(".carousel-prev")?.addEventListener("click", () => {
    showCarousel(carousel, Number(carousel.dataset.index) - 1);
  });
  carousel.querySelector(".carousel-next")?.addEventListener("click", () => {
    showCarousel(carousel, Number(carousel.dataset.index) + 1);
  });
  let startX = 0;
  carousel.addEventListener("pointerdown", (event) => {
    if (event.target.closest("button, a, video")) return;
    startX = event.clientX;
    carousel.dataset.drag = "1";
  });
  carousel.addEventListener("pointerup", (event) => {
    if (carousel.dataset.drag !== "1") return;
    delete carousel.dataset.drag;
    const delta = event.clientX - startX;
    if (Math.abs(delta) < 40) return;
    showCarousel(carousel, Number(carousel.dataset.index) + (delta < 0 ? 1 : -1));
  });
  carousel.addEventListener("pointercancel", () => {
    delete carousel.dataset.drag;
  });
});

document.querySelector("#prev").addEventListener("click", () => go(currentIndex() - 1));
document.querySelector("#next").addEventListener("click", () => go(currentIndex() + 1));

document.addEventListener("keydown", (event) => {
  if (event.target.closest("input, textarea, select")) return;
  const frames = getFrames();
  if (event.key === "ArrowDown" || event.key === "ArrowRight" || event.key === "PageDown") {
    event.preventDefault();
    go(currentIndex() + 1);
  } else if (event.key === "ArrowUp" || event.key === "ArrowLeft" || event.key === "PageUp") {
    event.preventDefault();
    go(currentIndex() - 1);
  } else if (event.key === "Home") {
    event.preventDefault();
    go(0);
  } else if (event.key === "End") {
    event.preventDefault();
    go(frames.length - 1);
  }
});

document.addEventListener("click", (event) => {
  const video = event.target.closest(".slide video");
  if (!video) return;
  if (video.muted || video.paused) {
    delete video.dataset.hold;
    video.dataset.sound = "1";
    video.muted = false;
    const play = video.play();
    if (play) play.catch(() => {});
    return;
  }
  video.dataset.hold = "1";
  video.pause();
});

function openHash() {
  const id = location.hash.replace("#", "");
  const frame = id && document.getElementById(id);
  if (frame) frame.scrollIntoView({ block: "start" });
}

window.addEventListener("scroll", updateCount, { passive: true });
window.addEventListener("resize", fitText);
window.addEventListener("hashchange", openHash);
window.addEventListener("load", () => {
  fitText();
  openHash();
  updateCount();
});
window.portfolio = { getFrames, fitText, updateCount, go };
fitText();
openHash();
updateCount();
