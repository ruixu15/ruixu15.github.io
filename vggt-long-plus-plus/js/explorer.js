// Borrow the selected stage so its camera and GPU buffers survive closing the dialog.
const dialog = document.getElementById("explorer");
const viewport = dialog.querySelector(".explorer-viewport");
const size = document.getElementById("explorer-size");
const trajectory = document.getElementById("explorer-trajectory");
const key = viewport.querySelector(".time-key");
const placeholder = document.createElement("div");
placeholder.className = "map-stage";
let current;
let preferTrajectory = true;

function display() {
  const fraction = (size.valueAsNumber - size.min) / (size.max - size.min);
  size.style.setProperty("--fill", fraction * 100 + "%");
  const show = !trajectory.hidden && trajectory.getAttribute("aria-checked") === "true";
  current.viewer.setDisplay(size.valueAsNumber, show);
}

function open(card, viewer, trigger, title) {
  const stage = trigger.parentElement;
  current = { card, stage, viewer, trigger };
  document.getElementById("explorer-name").textContent = title;
  const meta = card.querySelector(".sequence-head p, .wild-count");
  document.getElementById("explorer-meta").textContent = meta
    ? meta.textContent.trim().replace("·", " · ") : "Frame " + Number(card.dataset.frame).toLocaleString("en-US");

  stage.replaceWith(placeholder);
  viewport.prepend(stage);
  const detail = card.classList.contains("wild-detail");
  viewport.classList.toggle("detail", detail);
  trajectory.hidden = detail;
  trajectory.setAttribute("aria-checked", String(preferTrajectory));
  size.value = "1";
  trajectory.disabled = size.disabled = key.hidden = true;
  viewer.setExpanded((ready, visible, failed = false) => {
    size.disabled = trajectory.disabled = !ready;
    // A failed request can be retried without changing the preference for other maps.
    if (failed) trajectory.setAttribute("aria-checked", "false");
    key.hidden = !visible;
  });
  display();
  dialog.showModal();
}

function close() {
  const { stage, viewer, trigger } = current;
  viewer.setExpanded(null);
  placeholder.replaceWith(stage);
  current = null;
  dialog.close();
  trigger.focus({ preventScroll: true });
}

document.getElementById("explorer-close").addEventListener("click", close);
dialog.addEventListener("cancel", event => {
  event.preventDefault();
  close();
});
dialog.addEventListener("click", event => {
  if (event.target !== dialog) return;
  const r = dialog.getBoundingClientRect();
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) close();
});
size.addEventListener("input", display);
trajectory.addEventListener("click", () => {
  preferTrajectory = trajectory.getAttribute("aria-checked") !== "true";
  trajectory.setAttribute("aria-checked", String(preferTrajectory));
  display();
});

export function enableExpansion(card, viewer) {
  const city = card.closest(".wild-panel")?.querySelector("h3").textContent;
  const title = city ? city + (card.dataset.index ? " · Location " + card.dataset.index : " · Overview")
    : card.querySelector("h3").textContent;
  const expand = document.createElement("button");
  expand.type = "button";
  expand.className = "map-expand";
  expand.title = "Expand 3D view";
  expand.setAttribute("aria-label", "Explore " + title + " in 3D");
  expand.setAttribute("aria-haspopup", "dialog");
  expand.setAttribute("aria-controls", dialog.id);
  expand.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><use href="#map-icon-expand" /></svg>';
  expand.addEventListener("click", () => open(card, viewer, expand, title));
  card.querySelector(".map-stage").append(expand);
}

// A deep link can change the active gallery while a map is expanded.
export function closeExplorer(section) {
  if (current && section.contains(current.card)) close();
}
