import type { Profile } from "./scene/car";
import type { Drive } from "./scene/drive";

const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!;
const all = (q: string) => [...document.querySelectorAll<HTMLElement>(q)];
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const beam = $("#beam");
const crash = $("#crash");
const speed = $("#speed");
const moments = all("[data-moment]");
const rewind = $<HTMLButtonElement>("#rewind");
let drive: Drive | null = null;
let moment = "";

function sweep(back = false) {
  beam.classList.remove("on", "back");
  void beam.offsetWidth; // restarts the animation
  beam.classList.toggle("back", back);
  beam.classList.add("on");
}

/** Which text the crash shows at this point of the scroll */
function tell(p: number, kmh: number) {
  const next = p < 0.1 ? "before" : p < 0.66 ? "hit" : "after";
  if (next !== moment) {
    if (moment === "hit" && next === "after") sweep(true);
    moment = next;
    for (const m of moments) m.classList.toggle("on", m.dataset.moment === next);
    rewind.inert = next !== "hit";
  }
  const hit = p >= 0.27;
  crash.classList.toggle("over", hit);
  const now = String(Math.round(kmh));
  if (speed.textContent !== now) speed.textContent = now;
}

/** How much of the road shows behind the sections with pictures */
const calm = all("#game, #launcher");
const dim = $("#dim");
function shade() {
  const h = innerHeight;
  const on = calm.reduce((n, el) => {
    const r = el.getBoundingClientRect();
    return Math.max(n, Math.min(1, Math.max(0, (h * 0.95 - r.top) / (h * 0.6))) * Math.min(1, Math.max(0, (r.bottom - h * 0.25) / (h * 0.5))));
  }, 0);
  dim.style.opacity = String(on * 0.86);
}
addEventListener("scroll", shade, { passive: true });
addEventListener("resize", shade);
shade();

const place = () => (scrollY - crash.offsetTop) / (crash.offsetHeight - innerHeight);
tell(place(), 115);

for (const b of all("[data-profile]")) {
  b.addEventListener("click", () => {
    const name = b.dataset.profile as Profile;
    for (const o of all("[data-profile]")) o.setAttribute("aria-pressed", String(o === b));
    for (const o of all("[data-loads]")) o.classList.toggle("on", o.dataset.loads === name);
    drive?.profile(name);
  });
}

// Rewind: runs the page on through the part where time goes backwards
let running = 0;
function goBack() {
  const from = scrollY;
  const to = crash.offsetTop + (crash.offsetHeight - innerHeight) * 0.86;
  if (still) return scrollTo(0, to);
  const start = performance.now();
  const step = (t: number) => {
    const k = Math.min(1, (t - start) / 2600);
    scrollTo({ top: from + (to - from) * (k * k * (3 - 2 * k)), behavior: "instant" });
    if (k < 1) running = requestAnimationFrame(step);
  };
  cancelAnimationFrame(running);
  running = requestAnimationFrame(step);
}
for (const e of ["wheel", "touchstart", "pointerdown"]) addEventListener(e, () => cancelAnimationFrame(running), { passive: true });
rewind.addEventListener("click", goBack);
addEventListener("keydown", (e) => {
  if (e.key === "Backspace" && moment === "hit") goBack();
  else cancelAnimationFrame(running);
});

const [tip, repair] = [$("#tip"), $("#repair")];
if (matchMedia("(pointer: coarse)").matches) tip.textContent = "Tap the car";
repair.addEventListener("click", () => drive?.repair());

async function start() {
  try {
    const { createDrive } = await import("./scene/drive");
    drive = createDrive($<HTMLCanvasElement>("#road"), {
      still,
      onDamage(damaged) {
        tip.hidden = damaged;
        repair.hidden = !damaged;
      },
      onFrame: ({ crash: p, speed: kmh }) => tell(p, kmh),
    });
    await drive.ready;
    if (scrollY < innerHeight * 0.5) sweep();
    setTimeout(() => drive?.ignite(), still ? 0 : 420);
    for (const b of all(".go")) {
      for (const e of ["pointerenter", "focus"]) b.addEventListener(e, () => drive?.flash(true));
      for (const e of ["pointerleave", "blur"]) b.addEventListener(e, () => drive?.flash(false));
    }
  } catch {
    // No graphics support: a picture of the car takes its place
    document.documentElement.classList.add("no-road");
    tip.hidden = true;
    addEventListener("scroll", () => tell(place(), 115), { passive: true });
  }
}
void start();
