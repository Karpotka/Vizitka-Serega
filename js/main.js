const count = document.querySelector("#count");
let activeSection = null;

function filterSection(section) {
  activeSection = section || null;
  document.querySelectorAll("main .frame").forEach((frame) => {
    frame.classList.toggle("outside-section", Boolean(activeSection && frame.id !== "s1" && frame.dataset.section !== activeSection));
  });
}
let audioUnlocked = !window.matchMedia("(pointer: coarse)").matches;

function getFrames() {
  return [...document.querySelectorAll("main .frame:not([hidden]):not(.outside-section)")];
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

function syncImages() {
  const frames = getFrames();
  const index = currentIndex();
  frames.forEach((frame, i) => {
    const near = Math.abs(i - index) <= 1;
    frame.querySelectorAll("img").forEach((img) => {
      const source = img.dataset.src;
      if (!source) return;
      if (near) {
        if (img.getAttribute("src") !== source) img.src = source;
      } else if (img.getAttribute("src")) {
        img.removeAttribute("src");
      }
    });
  });
}

function updateCount() {
  const frames = getFrames();
  count.textContent = `${Math.min(currentIndex() + 1, frames.length)} / ${frames.length}`;
  document.querySelector("#prev").disabled = currentIndex() === 0;
  document.querySelector("#next").disabled = currentIndex() >= frames.length - 1;
  syncImages();
  syncVideos();
}

function releaseVideo(video) {
  if (!video.getAttribute("src")) return;
  video.pause();
  video.removeAttribute("src");
  video.classList.remove("is-ready");
  video.load();
}

function syncVideos() {
  if (document.hidden) return;
  const frames = getFrames();
  const index = currentIndex();
  const active = frames[index];
  document.querySelectorAll("main video").forEach((video) => {
    const frame = video.closest(".frame");
    const frameIndex = frames.indexOf(frame);
    const clip = Boolean(video.dataset.youtube);
    const live = clip || video.dataset.live === "1";
    const carousel = video.closest(".carousel");
    const visibleItem = !carousel || video.classList.contains("is-active");
    const onScreen = Boolean(active && frame === active && visibleItem);
    const keep = frameIndex >= 0 && visibleItem && Math.abs(frameIndex - index) <= 1;
    if (!keep) {
      video.muted = true;
      delete video.dataset.hold;
      delete video.dataset.sound;
      releaseVideo(video);
      return;
    }
    if (video.dataset.src && video.getAttribute("src") !== video.dataset.src) {
      video.preload = onScreen ? "auto" : "metadata";
      video.src = video.dataset.src;
    }
    video.preload = onScreen ? "auto" : "metadata";
    if (video.readyState >= 2) video.classList.add("is-ready");
    if (!onScreen) {
      video.muted = true;
      video.pause();
      return;
    }
    if (video.dataset.hold === "1") return;
    video.loop = true;
    video.playsInline = true;
    if (live) video.muted = !audioUnlocked;
    else if (video.dataset.sound !== "1") video.muted = true;
    if (!video.paused) return;
    const play = video.play();
    if (!play) return;
    play.catch(() => {
      video.muted = true;
      const again = video.play();
      if (again) again.catch(() => {});
    });
  });
}

function go(index) {
  const frames = getFrames();
  const next = Math.max(0, Math.min(frames.length - 1, index));
  frames[next]?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function fitText() {
  if (window.matchMedia("(max-width: 820px)").matches) {
    document.querySelectorAll(".cover-credits .inner").forEach((inner) => {
      inner.style.fontSize = "";
    });
    return;
  }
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
  const count = items.length;
  if (!count) return;
  const pages = Math.ceil(count / 2);
  let page = Math.floor(index / 2) % pages;
  if (page < 0) page += pages;
  const start = page * 2;
  items.forEach((item, i) => {
    const on = i === start || i === start + 1;
    item.classList.toggle("is-active", on);
    if (item.tagName === "VIDEO" && !on) item.pause();
  });
  carousel.dataset.index = String(start);
  const visible = Math.min(2, count - start);
  carousel.querySelector(".carousel-stage")?.classList.toggle("is-single", visible < 2);
  const label = carousel.querySelector(".carousel-count");
  if (label) {
    const end = start + visible;
    label.textContent = visible === 1 ? `${end} / ${count}` : `${start + 1}–${end} / ${count}`;
  }
  syncVideos();
}

function bindCarousel(carousel) {
  if (!carousel || carousel.dataset.bound === "1") {
    if (carousel) showCarousel(carousel, Number(carousel.dataset.index) || 0);
    return;
  }
  carousel.dataset.bound = "1";
  showCarousel(carousel, 0);
  carousel.querySelector(".carousel-prev")?.addEventListener("click", () => {
    showCarousel(carousel, Number(carousel.dataset.index) - 2);
  });
  carousel.querySelector(".carousel-next")?.addEventListener("click", () => {
    showCarousel(carousel, Number(carousel.dataset.index) + 2);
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
    showCarousel(carousel, Number(carousel.dataset.index) + (delta < 0 ? 2 : -2));
  });
  carousel.addEventListener("pointercancel", () => {
    delete carousel.dataset.drag;
  });
}

document.querySelectorAll(".carousel").forEach((carousel) => bindCarousel(carousel));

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

document.querySelectorAll("main video").forEach((video) => {
  const markReady = () => {
    if (video.readyState >= 2) video.classList.add("is-ready");
  };
  video.addEventListener("loadeddata", markReady);
  video.addEventListener("playing", markReady);
});

document.addEventListener("pointerdown", () => {
  audioUnlocked = true;
  syncVideos();
}, { once: true });

document.addEventListener("click", (event) => {
  const video = event.target.closest(".slide video");
  if (!video) return;
  if (video.dataset.youtube) {
    window.open(video.dataset.youtube, "_blank", "noopener");
    return;
  }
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
  if (frame && frame.matches("main .frame") && !frame.hidden) {
    filterSection(frame.dataset.section);
    frame.scrollIntoView({ block: "start" });
    updateCount();
  } else if (!id) {
    filterSection(null);
    window.scrollTo(0, 0);
    updateCount();
  }
}

let scrollPending = false;
window.addEventListener("scroll", () => {
  if (scrollPending) return;
  scrollPending = true;
  requestAnimationFrame(() => {
    scrollPending = false;
    updateCount();
  });
}, { passive: true });
document.addEventListener("visibilitychange", () => {
  if (document.hidden) document.querySelectorAll("main video").forEach((video) => video.pause());
  else syncVideos();
});
window.addEventListener("resize", fitText);
window.addEventListener("hashchange", openHash);
window.addEventListener("load", () => {
  fitText();
  openHash();
  updateCount();
});
window.portfolio = { getFrames, fitText, updateCount, go, bindCarousel, openHash, filterSection };
fitText();
openHash();
updateCount();
