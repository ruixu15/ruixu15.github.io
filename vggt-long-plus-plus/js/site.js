import { setupTabs } from "./tabs.js";
import { revealResults } from "./motion.js?v=94585b607f";

const byId = (id) => document.getElementById(id);
const canView3D = "IntersectionObserver" in window && "ResizeObserver" in window;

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
    if (event.target.closest("a") || !header.contains(event.target)) open(false);
  });
  header.addEventListener("focusout", (event) => {
    if (event.relatedTarget && !header.contains(event.relatedTarget)) open(false);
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

// Delay even speculative loads until the 4D cover is requested.
function poster(link) {
  const template = link.querySelector("template");
  if (template) {
    template.content.querySelector("img").loading = "eager";
    template.replaceWith(template.content);
  }
  return link.querySelector("img");
}

function videoCovers() {
  if (!navigator.connection?.saveData) {
    const warm = () => poster(byId("teaser-pi4-play"));
    byId("teaser-4d").addEventListener("pointerenter", warm, { once: true });
    byId("teaser-4d").addEventListener("focus", warm, { once: true });
  }

  const explore = byId("explore");
  setupTabs(document.querySelector(".film-switch"), panel => {
    const is4D = panel.id === "cover-4d";
    explore.href = is4D ? "#pi4" : "#reconstructions";
    explore.setAttribute("aria-label", is4D ? "Explore 4D results" : "Explore 3D results");
    const link = panel.querySelector(".film");
    const image = poster(link);
    function ready() {
      link.removeAttribute("aria-busy");
      image.hidden = !image.naturalWidth;
    }
    if (image.complete) ready();
    else if (!link.hasAttribute("aria-busy")) {
      link.setAttribute("aria-busy", "true");
      image.addEventListener("load", ready, { once: true });
      image.addEventListener("error", ready, { once: true });
    }
  });
}

function films() {
  const player = byId("film-player");
  const video = byId("teaser-video");
  const title = byId("film-title");
  const direct = byId("film-direct");
  if (!player.showModal) return;
  let current;

  function play(link) {
    direct.hidden = true;
    if (current !== link || video.error) {
      current = link;
      title.textContent = link.dataset.title;
      player.classList.toggle("clip", link.classList.contains("pi4-clip"));
      direct.href = link.href;
      video.poster = poster(link).src;
      video.src = link.href;
    }
    player.showModal();
    video.play().catch(error => {
      if (current === link && error.name !== "AbortError") direct.hidden = false;
    });
  }

  for (const link of document.querySelectorAll(".film")) {
    link.addEventListener("click", event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      play(link);
    });
  }
  video.addEventListener("error", () => { direct.hidden = false; });
  byId("film-close").addEventListener("click", () => player.close());
  player.addEventListener("close", () => { if (!player.open) video.pause(); });
  player.addEventListener("click", event => {
    if (event.target === player) player.close();
  });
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

function citation() {
  const button = byId("copy-citation");
  const code = byId("bibtex");
  const label = button.querySelector("span");
  let timer;
  button.hidden = false;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(code.textContent);
      label.textContent = "Copied";
    } catch {
      // The Clipboard API can be unavailable on an HTTP preview.
      const selection = window.getSelection();
      selection.selectAllChildren(code);
      label.textContent = "BibTeX selected";
    }
    clearTimeout(timer);
    timer = setTimeout(() => { label.textContent = "Copy BibTeX"; }, 2400);
  });
}

// On small screens, keep our result visible while switching its comparison column.
function comparisonPicker(panel) {
  const heading = panel.querySelector(".dense-methods");
  const select = document.createElement("select");
  select.className = "compare-picker";
  select.setAttribute("aria-label", "Compare VGGT-Long++ with");
  for (const label of heading.querySelectorAll(".dense-label:not(.ours)")) {
    select.add(new Option(label.textContent));
  }
  const rows = panel.querySelectorAll(".dense-row");
  function update() {
    for (const row of rows) {
      row.querySelector(".comparison")?.classList.remove("comparison");
      row.children[select.selectedIndex].classList.add("comparison");
    }
  }
  heading.append(select);
  select.addEventListener("change", update);
  update();
}

// Show posters immediately and load only the selected panel once in view.
function gallery(section, threshold, loadRenderer, onSelect) {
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
  if (!canView3D) return;
  // During a smooth anchor jump, only the gallery at rest needs 3D data.
  let timer;
  function stopWaiting() {
    removeEventListener("scroll", schedule);
    section.removeEventListener("pointermove", start);
    section.removeEventListener("focusin", start);
    clearTimeout(timer);
  }
  async function start() {
    stopWaiting();
    near.disconnect();
    mount = await loadRenderer(section);
    mountSelected();
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      // A tall viewport can still show the preceding maps after a jump to the last sections.
      const atEnd = Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight;
      if (atEnd && ["#pi4", "#citation"].includes(location.hash) && matchMedia("(pointer: fine)").matches) {
        section.addEventListener("pointermove", start);
        section.addEventListener("focusin", start);
        return;
      }
      start();
    }, 110);
  }
  const near = new IntersectionObserver(([entry]) => {
    if (entry.intersectionRatio < threshold) return stopWaiting();
    addEventListener("scroll", schedule, { passive: true });
    schedule();
  }, { rootMargin: "-75px 0px 0px", threshold });
  near.observe(section.querySelector(".container"));
}

async function loadMaps(section) {
  const { mapGallery } = await import("./cloud-viewer.js?v=4bf5ff2e6d");
  return mapGallery(section);
}

navigation();
const methods = document.querySelector(".method-modules");
methods.dataset.enhanced = "";
setupTabs(methods.querySelector(".method-tabs"), null, { keepHeight: true });
const legend = document.querySelector(".trajectory-legend");
gallery(byId("reconstructions"), .15, loadMaps, panel => {
  panel.querySelector(".sequence-grid").after(legend);
});
document.querySelectorAll(".dense-panel").forEach(comparisonPicker);
document.querySelector(".compare-bar").hidden = !canView3D;
gallery(byId("geometry"), .15, async () => (await import("./dense-closeups.js?v=d446c44ab0")).mountPanel);
gallery(byId("in-the-wild"), .4, loadMaps);
videoCovers();
films();
figureViewer();
citation();
revealResults();
