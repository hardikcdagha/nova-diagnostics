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
function art(name, className = "") {
  return `<svg class="nova-festive-art ${className}" aria-hidden="true" focusable="false"><use href="/christmas.svg#${name}"/></svg>`;
}

function snowfall() {
  const flakes = document.createElement("div");
  flakes.className = "nova-snow";
  for (let i = 0; i < 44; i++) {
    const flake = document.createElement("i");
    const crystal = i % 8 === 0;
    if (crystal) flake.innerHTML = art("flake");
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
  layer.innerHTML = art("tree", "spruce-left") + art("tree", "spruce-right") +
    art("ornament", "gold-bauble") + art("gift", "parcel") + art("cane", "candy");
  layer.append(snowfall());

  const banner = document.createElement("a");
  banner.href = "/packages/";
  banner.className = "nova-christmas-offer";
  banner.innerHTML = `<span aria-hidden="true">${art("tree")}${art("gift")}</span>
    <span><small>Christmas offer · Ends 3 Jan</small><strong>Packages from ₹500</strong></span>
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>`;
  const pause = document.createElement("button");
  pause.className = "nova-snow-control";
  pause.type = "button";
  const key = "nova.pauseSnow";
  function setPaused(paused) {
    layer.classList.toggle("paused", paused);
    pause.textContent = paused ? "Resume snowfall" : "Pause snowfall";
  }
  let paused = false;
  try { paused = localStorage.getItem(key) === "1"; } catch {}
  setPaused(paused);
  pause.onclick = () => {
    paused = !paused;
    setPaused(paused);
    try { localStorage.setItem(key, paused ? "1" : "0"); } catch {}
  };

  css.onload = () => {
    if (!isChristmas()) return;
    layer.hidden = false;
    hero?.append(banner);
    controls?.append(pause);
  };
  document.body.append(layer);
  document.head.append(css);

  let unsubscribe;
  function remove() {
    unsubscribe?.();
    css.onload = null;
    layer.remove();
    banner.remove();
    pause.remove();
    css.remove();
  }
  unsubscribe = subscribe(() => { if (!isChristmas()) remove(); });
  return remove;
}
