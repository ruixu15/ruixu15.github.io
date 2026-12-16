const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const frames = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const counters = new WeakMap();

// Keep the real count in the layout and in the text used by the 3D viewer.
function stopCounting(label) {
  if (!counters.has(label)) return;
  cancelAnimationFrame(counters.get(label));
  counters.delete(label);
  delete label.dataset.count;
}

function countFrames(label, delay) {
  const total = parseInt(label.textContent.replaceAll(",", ""), 10);
  const start = performance.now() + delay;
  function tick(now) {
    const t = Math.max(0, (now - start) / 720);
    if (t >= 1 || reduced.matches) {
      stopCounting(label);
      return;
    }
    label.dataset.count = frames.format(total * (1 - (1 - t) ** 3)) + " frames";
    counters.set(label, requestAnimationFrame(tick));
  }
  counters.set(label, requestAnimationFrame(tick));
}

export function revealResults() {
  if (!("IntersectionObserver" in window)) return;
  let lastY = scrollY;
  const observer = new IntersectionObserver(entries => {
    const delta = scrollY - lastY;
    lastY = scrollY;
    let delay = 0;
    for (const { target, isIntersecting, boundingClientRect, rootBounds } of entries) {
      const count = target.querySelector(".frame-count, .wild-count");
      if (!isIntersecting) {
        // Remember which edge the block left through. Re-enter from that same edge.
        const above = boundingClientRect.height && boundingClientRect.bottom <= (rootBounds?.top ?? 0);
        target.dataset.outside = above ? "above" : "below";
        target.classList.remove("revealed");
        if (count) stopCounting(count);
        continue;
      }
      target.style.setProperty("--delay", delay + "ms");
      delete target.dataset.outside;
      target.classList.add("revealed");
      if (count && !reduced.matches) countFrames(count, delay);
      delay = Math.min(delay + 50, 150);
    }
    // An instant anchor jump can skip a block without ever crossing its observer threshold.
    if (Math.abs(delta) > (entries[0].rootBounds?.height ?? innerHeight)) {
      const skippedEdge = delta > 0 ? "below" : "above";
      for (const block of blocks) {
        if (block.dataset.outside !== skippedEdge) continue;
        observer.unobserve(block);
        observer.observe(block);
      }
    }
  }, { rootMargin: "-44px 0px 0px" });

  const blocks = document.querySelectorAll(`
    .paper-heading, #teaser,
    .section .container > h2, .abstract-text, .pipeline-figure, .method-modules,
    .section-heading, .sequence-column, .trajectory-legend, .benchmark-chart,
    .landmark, .wild-cloud, .pi4-clip, .citation > .container
  `);
  for (const block of blocks) observer.observe(block);
}
