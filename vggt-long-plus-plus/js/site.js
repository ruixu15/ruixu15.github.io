import { setupTabs } from "./tabs.js";

const byId = (id) => document.getElementById(id);

function navigation() {
  const header = document.querySelector(".masthead");
  const menu = byId("site-nav");
  const toggle = byId("nav-toggle");
  const links = [...menu.querySelectorAll("a")];
  const narrow = matchMedia("(max-width: 680px)");
  function open(value) {
    menu.toggleAttribute("data-open", value);
    toggle.setAttribute("aria-expanded", String(value));
  }
  function layout() {
    toggle.hidden = !narrow.matches;
    open(false);
  }
  header.dataset.nav = "";
  layout();
  narrow.addEventListener("change", layout);
  toggle.addEventListener("click", () => open(!menu.hasAttribute("data-open")));
  document.addEventListener("click", (event) => {
    if (event.target.closest("#site-nav a") || !header.contains(event.target)) open(false);
  });
  header.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menu.hasAttribute("data-open")) {
      open(false);
      toggle.focus();
    }
  });

  const sections = links.map((link) => byId(link.hash.slice(1)));
  function highlight() {
    const cut = header.offsetHeight + Math.min(190, innerHeight * .22);
    let current = -1;
    for (let i = 0; i < sections.length; i++) {
      if (sections[i].getBoundingClientRect().top <= cut) current = i;
    }
    const atEnd = Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight;
    if (atEnd) current = sections.length - 1;
    const linked = byId(location.hash.slice(1));
    const target = sections.findIndex((section) => section.contains(linked));
    if (target >= 0) {
      const { top, bottom } = sections[target].getBoundingClientRect();
      const middle = (header.offsetHeight + innerHeight) / 2;
      if ((top <= middle && bottom > middle) || (atEnd && top >= header.offsetHeight - 1)) current = target;
    }
    links.forEach((link, i) => {
      if (i === current) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
  }
  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; highlight(); });
  }
  addEventListener("scroll", schedule, {passive: true});
  addEventListener("resize", schedule);
  addEventListener("hashchange", schedule);
  for (const eventName of ["click", "keyup"]) {
    document.addEventListener(eventName, (event) => {
      if (event.target.closest('[role="tab"]')) schedule();
    });
  }
  highlight();
}

function film() {
  const cover = byId("teaser-play");
  const video = byId("teaser-video");

  video.controls = false;
  video.tabIndex = -1;
  cover.hidden = false;
  cover.addEventListener("click", play);
  function play(event) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    cover.hidden = true;
    video.controls = true;
    video.tabIndex = 0;
    video.focus({ preventScroll: true });
    video.play().catch(() => {
      cover.hidden = false;
      video.controls = false;
      video.tabIndex = -1;
      if (video.error) cover.removeEventListener("click", play);
      cover.focus({ preventScroll: true });
    });
  }
}

function figureViewer() {
  const dialog = byId("lightbox");
  const stage = byId("lightbox-stage");
  const image = byId("lightbox-image");
  const toggle = byId("lightbox-zoom");
  function magnify(actual, x = .5, y = .5) {
    stage.classList.toggle("actual", actual);
    toggle.setAttribute("aria-pressed", String(actual));
    toggle.textContent = actual ? "Fit to view" : "Actual size";
    stage.scrollLeft = actual ? image.offsetWidth * x - stage.clientWidth / 2 : 0;
    stage.scrollTop = actual ? image.offsetHeight * y - stage.clientHeight / 2 : 0;
  }
  document.querySelector("[data-expand]").addEventListener("click", (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const original = byId("pipeline");
    image.src = original.src;
    image.alt = original.alt;
    byId("lightbox-caption").textContent = "Method pipeline";
    dialog.showModal();
    magnify(false);
  });
  toggle.addEventListener("click", () => magnify(!stage.classList.contains("actual")));
  image.addEventListener("click", (event) => {
    const r = image.getBoundingClientRect();
    magnify(!stage.classList.contains("actual"), (event.clientX-r.left)/r.width, (event.clientY-r.top)/r.height);
  });
  byId("close-lightbox").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
  });
}

// The poster and tabs are available immediately. Load the renderer on approach
// and mount the currently selected panel, even if the user switched during import.
function gallery(section, margin, loadRenderer, onSelect) {
  let selected, mount, dispose;
  function mountSelected() {
    dispose?.();
    dispose = mount?.(selected);
  }
  setupTabs(section.querySelector('[role="tablist"]'), panel => {
    selected = panel;
    onSelect?.(panel);
    mountSelected();
  });
  const near = new IntersectionObserver(async ([entry]) => {
    if (!entry.isIntersecting) return;
    near.disconnect();
    mount = await loadRenderer(section);
    mountSelected();
  }, { rootMargin: margin + "px 0px" });
  near.observe(section);
}

async function loadMaps(section) {
  const { mapGallery } = await import("./cloud-viewer.js?v=77cb23ad44");
  return mapGallery(section);
}

navigation();
const methods = document.querySelector(".method-modules");
methods.dataset.enhanced = "";
setupTabs(methods.querySelector(".method-tabs"), null, { keepHeight: true });
const legend = document.querySelector(".trajectory-legend");
gallery(byId("reconstructions"), 220, loadMaps, panel => {
  panel.querySelector(".sequence-grid").after(legend);
});
gallery(byId("geometry"), 200, async () => (await import("./dense-closeups.js")).mountPanel);
gallery(byId("in-the-wild"), 100, loadMaps);
film();
figureViewer();
