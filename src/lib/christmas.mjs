// The site is statically exported. Use the lab's midnight, even on a tab left open abroad.
export const regularFrom = Date.parse("2027-01-04T00:00:00+05:30");
export const isChristmas = () => Date.now() < regularFrom;

export function subscribe(refresh) {
  let timer;
  function check() {
    window.clearTimeout(timer);
    const remaining = regularFrom - Date.now();
    if (remaining > 0) timer = window.setTimeout(check, Math.min(remaining, 2_147_483_647));
    refresh();
  }
  check();
  document.addEventListener("visibilitychange", check);
  window.addEventListener("pageshow", check);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", check);
    window.removeEventListener("pageshow", check);
  };
}

// Shared between the cinematic homepage and Nova's public and patient layouts.
// Everything in the decoration layer is inert. Only the offer and pause button are interactive.
// Positions are in viewport pixels. The whole layer stays click-through, so use
// the window's pointer position rather than putting hit targets over the page.
const ornaments = [
  ["fir", 1.08], ["reindeer", 1.2], ["santa", 1.14], ["gift", .76],
  ["bells", .76], ["bauble", .62], ["hat", .74], ["cane", .76], ["star", .59],
  ["fir", .86], ["gift", .58], ["reindeer", .96], ["bauble", .72],
  ["star", .53], ["fir", .84], ["cane", .65], ["bells", .62], ["gift", .85],
];

const random = (low, high) => low + Math.random() * (high - low);
const clamp = (n, low, high) => Math.max(low, Math.min(n, high));

// Fade behind type and controls instead of constraining the paths to the gutters.
// Cache the visible rectangles. Reading layout for every moving item is costly on the tour.
function contentBounds() {
  const rects = [];
  const elements = document.querySelectorAll(
    "header, a, button, input, select, textarea, h1, h2, h3, label, .nudge, .phase, .illustration, .package-price, " +
    "main p, main dt, main dd, main li:not(:has(h3)), footer p, footer small, address, " +
    ".nova-amount, .nova-results, .nova-row span"
  );
  for (const el of elements) {
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height || box.bottom < 0 || box.top > innerHeight) continue;
    // The tour holds its next scene in the same viewport with visibility:hidden.
    if (el.checkVisibility ? !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      : getComputedStyle(el).visibility === "hidden") continue;
    // Text blocks often stretch across a whole row, well past the last word.
    if (el.matches("h1,h2,h3,p,dt,dd,li,label,address,small,.package-price")) {
      const range = document.createRange();
      range.selectNodeContents(el);
      rects.push(...range.getClientRects());
    } else rects.push(box);
  }
  return rects;
}

function covered(x, y, radius, rects) {
  return rects.some(r => x + radius > r.left && x - radius < r.right &&
    y + radius > r.top && y - radius < r.bottom);
}

function drift(layer) {
  let width, height, items = [], rects = [], pointer = null;
  let frame, previous = 0, measureAt = 0;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const field = document.createElement("div");
  field.className = "nova-ornaments";
  layer.append(field);

  function populate() {
    width = innerWidth;
    height = innerHeight;
    rects = contentBounds();
    // Keep a full mix on phones. Use smaller repeats to fill larger spaces.
    const count = clamp(12 + Math.round(width * height / 30000), 24, 54);
    const unit = clamp(Math.min(width * .106, height * .091), 34, 84);
    field.replaceChildren();
    items = [];
    for (let i = 0; i < count; i++) {
      const [name, scale] = ornaments[i % ornaments.length];
      const size = i < ornaments.length ? scale : scale * random(.64, .92);
      const el = document.createElement("i");
      el.className = "nova-ornament";
      el.dataset.kind = name;
      const radius = Math.round(unit * size / 2);
      el.style.width = 2 * radius + "px";
      const angle = random(0, Math.PI * 2);
      const speed = random(24, 47) * clamp(width / 920, .72, 1.5);
      // Keep the best clear spot even when a crowded page has no perfect fit.
      let x, y, best = -Infinity;
      for (let attempt = 0; attempt < 36; attempt++) {
        const px = random(radius + 4, width - radius - 4);
        const py = random(radius + 4, height - radius - 4);
        let space = 1.6;
        for (const o of items) {
          space = Math.min(space, Math.hypot(px - o.x, py - o.y) / (radius + o.radius));
        }
        if (covered(px, py, radius, rects)) space -= 1;
        if (space > best) { best = space; x = px; y = py; }
        if (best >= 1.6) break;
      }
      items.push({ el, radius, x, y, speed, angle, turn: 0, nextTurn: 0,
        vx: speed * Math.cos(angle), vy: speed * Math.sin(angle), phase: random(0, 6.28) });
      field.append(el);
    }
  }

  function tick(now) {
    const dt = Math.min(.05, (now - previous) / 1000);
    previous = now;
    if (now >= measureAt) {
      rects = contentBounds();
      measureAt = now + 650;
    }
    for (const o of items) {
      if (now >= o.nextTurn) {
        o.turn = random(-.95, .95);
        o.nextTurn = now + random(1100, 3600);
      }
      o.angle += o.turn * dt;
      // Accelerate into each new bearing. A push carries momentum before easing back to drift.
      const blend = 1 - Math.exp(-2.6 * dt);
      // Pass through copy faster so more of the flight stays in open space.
      const speed = o.speed * (o.dimmed ? 1.7 : 1);
      o.vx += (speed * Math.cos(o.angle) - o.vx) * blend;
      o.vy += (speed * Math.sin(o.angle) - o.vy) * blend;
      if (pointer && now < pointer.until) {
        const dx = o.x - pointer.x, dy = o.y - pointer.y;
        const distance = Math.hypot(dx, dy);
        const reach = o.radius + Math.min(112, width * .2);
        if (distance < reach) {
          // If a pointer pushes into a corner, deflect along the free edge.
          let ax = distance > 1 ? dx / distance : Math.cos(o.angle);
          let ay = distance > 1 ? dy / distance : Math.sin(o.angle);
          const margin = o.radius + 16;
          if ((o.x < margin && ax < 0) || (o.x > width - margin && ax > 0)) {
            ax = 0;
            ay = o.y < height / 2 ? 1 : -1;
          }
          if ((o.y < margin && ay < 0) || (o.y > height - margin && ay > 0)) {
            ay = 0;
            ax = o.x < width / 2 ? 1 : -1;
          }
          const away = Math.atan2(ay, ax);
          const force = 3900 * (1 - distance / reach) ** 2;
          o.vx += Math.cos(away) * force * dt;
          o.vy += Math.sin(away) * force * dt;
          o.angle = away;
        }
      }
      // Steer near neighbours apart without snapping to a grid.
      for (const other of items) {
        if (other === o) continue;
        const dx = o.x - other.x, dy = o.y - other.y;
        const reach = (o.radius + other.radius) * 1.24;
        if (Math.abs(dx) >= reach || Math.abs(dy) >= reach) continue;
        const distance = Math.hypot(dx, dy) || 1;
        const overlap = reach - distance;
        if (overlap > 0) {
          o.vx += dx / distance * overlap * 16 * dt;
          o.vy += dy / distance * overlap * 16 * dt;
        }
      }
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      const pad = o.radius + 2;
      if (o.x < pad || o.x > width - pad) {
        o.x = clamp(o.x, pad, width - pad);
        o.vx = (o.x === pad ? 1 : -1) * Math.max(18, Math.abs(o.vx));
        o.angle = Math.atan2(o.vy, o.vx);
      }
      if (o.y < pad || o.y > height - pad) {
        o.y = clamp(o.y, pad, height - pad);
        o.vy = (o.y === pad ? 1 : -1) * Math.max(18, Math.abs(o.vy));
        o.angle = Math.atan2(o.vy, o.vx);
      }
      const tilt = Math.sin(now * .0011 + o.phase) * 10 + clamp(o.vx / 9, -18, 18);
      o.el.style.transform = `translate3d(${o.x - o.radius}px,${o.y - o.radius}px,0) rotate(${tilt}deg)`;
      const dimmed = covered(o.x, o.y, o.radius * .84, rects);
      if (dimmed !== o.dimmed) {
        o.dimmed = dimmed;
        o.el.style.opacity = dimmed ? ".1" : ".96";
      }
    }
    frame = requestAnimationFrame(tick);
  }

  function point(e) {
    pointer = { x: e.clientX, y: e.clientY, until: e.pointerType === "touch" ? performance.now() + 400 : Infinity };
  }
  function leave(e) { if (!e.relatedTarget && e.pointerType !== "touch") pointer = null; }
  function invalidate() { measureAt = Math.min(measureAt, performance.now() + 75); }
  function resize() {
    if (!items.length) return;
    // Mobile browser chrome changes height during scroll. Keep the current flight paths.
    if (Math.abs(width - innerWidth) > 80) populate();
    width = innerWidth;
    height = innerHeight;
    invalidate();
  }
  function sync() {
    cancelAnimationFrame(frame);
    if (motion.matches || document.hidden || layer.classList.contains("paused")) return;
    if (!items.length) populate();
    previous = performance.now();
    frame = requestAnimationFrame(tick);
  }
  const events = new AbortController();
  const options = { passive: true, capture: true, signal: events.signal };
  window.addEventListener("pointermove", point, options);
  window.addEventListener("pointerdown", point, options);
  window.addEventListener("pointerout", leave, options);
  window.addEventListener("resize", resize, options);
  window.addEventListener("scroll", invalidate, options);
  document.addEventListener("visibilitychange", sync, options);
  motion.addEventListener("change", sync, options);
  sync();
  return { sync, stop() { cancelAnimationFrame(frame); events.abort(); field.remove(); } };
}

function snowfall() {
  const flakes = document.createElement("div");
  flakes.className = "nova-snow";
  for (let i = 0; i < 44; i++) {
    const flake = document.createElement("i");
    const crystal = i % 8 === 0;
    if (crystal) flake.innerHTML = '<svg aria-hidden="true"><use href="/christmas.svg#flake"/></svg>';
    const seconds = 11 + i * 7 % 13;
    flake.style.left = (i * 37 % 101) + "%";
    flake.style.width = (crystal ? 11 + i % 7 : 2 + i % 4) + "px";
    flake.style.opacity = String(0.32 + (i * 11 % 46) / 100);
    flake.style.animationDuration = seconds + "s";
    flake.style.animationDelay = -((i * 43 + i * i * 7) % 101) / 101 * seconds + "s";
    flakes.append(flake);
  }
  return flakes;
}

export function mountChristmas(controls, hero) {
  if (!isChristmas() || document.querySelector(".nova-christmas")) return;
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = "/christmas.css";
  const layer = document.createElement("div");
  layer.className = "nova-christmas";
  layer.setAttribute("aria-hidden", "true");
  layer.inert = true;
  layer.hidden = true;
  let floating;
  layer.append(snowfall());

  const banner = document.createElement("a");
  banner.href = "/packages/";
  banner.className = "nova-christmas-offer";
  banner.innerHTML = `<span aria-hidden="true"><i class="nova-ornament" data-kind="fir"></i><i class="nova-ornament" data-kind="gift"></i></span>
    <span><small>Christmas offer · Ends 3 Jan</small><strong>Packages from ₹500</strong></span>
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>`;
  const pause = document.createElement("button");
  pause.className = "nova-snow-control";
  pause.type = "button";
  const key = "nova.pauseSnow";
  function setPaused(paused) {
    layer.classList.toggle("paused", paused);
    pause.textContent = paused ? "Resume Christmas effects" : "Pause Christmas effects";
    floating?.sync();
  }
  let paused = false;
  try { paused = localStorage.getItem(key) === "1"; } catch {}
  setPaused(paused);
  pause.onclick = () => {
    paused = !paused;
    setPaused(paused);
    try { localStorage.setItem(key, paused ? "1" : "0"); } catch {}
  };

  // The title can linger for several frames after scrolling starts. Hide the
  // offer on the first scroll, including playback, and restore it at the top.
  function updateOffer() {
    const hidden = window.scrollY > 0;
    if (banner.hidden !== hidden) banner.hidden = hidden;
  }

  // Only the floating decorations wait for the tour to release the page.
  const root = document.documentElement;
  function updateScene() {
    if (root.classList.contains("tour") && !root.classList.contains("released")) {
      floating?.stop();
      floating = undefined;
    } else {
      floating ??= drift(layer);
    }
  }
  const sceneObserver = hero ? new MutationObserver(updateScene) : null;
  css.onload = () => {
    if (!isChristmas()) return;
    layer.hidden = false;
    if (hero) {
      updateOffer();
      hero.append(banner);
      window.addEventListener("scroll", updateOffer, { passive: true });
      window.addEventListener("pageshow", updateOffer);
    }
    controls?.append(pause);
    sceneObserver?.observe(root, { attributeFilter: ["class"] });
    updateScene();
  };
  document.body.append(layer);
  document.head.append(css);

  let unsubscribe;
  function remove() {
    unsubscribe?.();
    css.onload = null;
    sceneObserver?.disconnect();
    window.removeEventListener("scroll", updateOffer);
    window.removeEventListener("pageshow", updateOffer);
    floating?.stop();
    layer.remove();
    banner.remove();
    pause.remove();
    css.remove();
  }
  unsubscribe = subscribe(() => { if (!isChristmas()) remove(); });
  return remove;
}
