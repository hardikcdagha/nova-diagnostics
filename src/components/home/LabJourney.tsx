"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import { CalendarCheck, MapPin } from "lucide-react";
import { Button } from "@/components/ds";
import { getDirectionsUrl } from "@/lib/utils";

/*
 * "Inside Nova": a walk from the front door to the microscope, scrubbed by
 * scroll. The frames come from tools/journey/build-frames.sh:
 *   /journey/v1/d/0001.webp …  16:9 frames for landscape screens
 *   /journey/v1/m/0001.webp …  4:3 crops for portrait screens
 *   /journey/v1/stills/1-7.webp  keyframe stills for reduced motion
 * Rebuilding the frames means a new folder (v2) and new numbers below, so
 * the year-long cache on /journey/* never serves a stale mix.
 */
const BASE = "/journey/v1";
const FRAME_COUNT = 346;
/** Frame index of each stop (keyframe), as printed by the build script. */
const STOP_FRAMES = [0, 57, 114, 171, 229, 286, 345];

const STOPS = [
  {
    title: "See what happens after you walk in",
    text: "Scroll to follow a sample from our door in Sector 14, Vashi, to the microscope.",
    alt: "The Nova Diagnostics shopfront in Sector 14, Vashi",
  },
  {
    title: "Reception",
    text: "We check your tests and any preparation, and register your visit.",
    alt: "The reception counter",
  },
  {
    title: "Sample collection",
    text: "Your sample is collected in the collection area, and each tube is labelled with your details.",
    alt: "The sample collection chair",
  },
  {
    title: "On to the lab",
    text: "Labelled samples go down the corridor to the lab.",
    alt: "The corridor leading to the lab",
  },
  {
    title: "Testing",
    text: "Your sample is run on the lab's analysers.",
    alt: "Analysers on the lab counter",
  },
  {
    title: "Review",
    text: "Our pathologist checks the results and signs every report.",
    alt: "The pathologist's desk with a microscope",
  },
  {
    title: "Under the microscope",
    text: "Some tests, like a blood smear, get a closer look under the microscope. Then your report comes to you on WhatsApp or email.",
    alt: "Blood cells seen under a microscope",
  },
] as const;

/*
 * The scroll timeline, in beats: a pause at each stop so its caption can be
 * read, and one beat of movement between stops.
 */
const MOVE = 1;
const HOLDS = STOP_FRAMES.map((_, i) => (i === 0 ? 0.6 : i === STOP_FRAMES.length - 1 ? 1.1 : 0.5));
const TOTAL_BEATS = HOLDS.reduce((a, b) => a + b, 0) + MOVE * (STOP_FRAMES.length - 1);
/** Scroll distance per beat, in small-viewport-height units. */
const SVH_PER_BEAT = 48;
/** Share of a move over which a caption fades out (start of the move) or in (end of it). */
const FADE = 0.3;

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

/** Where the timeline is at a beat: the frame to show and each caption's opacity. */
function timelineAt(beat: number) {
  const opacity = STOP_FRAMES.map(() => 0);
  let cursor = 0;
  for (let i = 0; i < STOP_FRAMES.length; i++) {
    const holdEnd = cursor + HOLDS[i];
    if (beat <= holdEnd || i === STOP_FRAMES.length - 1) {
      opacity[i] = 1;
      return { frame: STOP_FRAMES[i], opacity };
    }
    const moveEnd = holdEnd + MOVE;
    if (beat < moveEnd) {
      const t = (beat - holdEnd) / MOVE;
      opacity[i] = clamp(1 - t / FADE);
      opacity[i + 1] = clamp((t - (1 - FADE)) / FADE);
      return { frame: STOP_FRAMES[i] + t * (STOP_FRAMES[i + 1] - STOP_FRAMES[i]), opacity };
    }
    cursor = moveEnd;
  }
  return { frame: 0, opacity };
}

/**
 * Load order: the stops first, then ever finer passes, so any scroll position
 * soon has a nearby frame. The first COARSE frames (about a tenth of the
 * total) load as the section comes near; the rest only once the visitor
 * starts scrolling through it, so a quick look at the homepage stays light.
 */
const LOAD_ORDER = (() => {
  const seen = new Set<number>(STOP_FRAMES);
  const order: number[] = [...STOP_FRAMES];
  for (const step of [32, 16, 8, 4, 2, 1]) {
    for (let i = 0; i < FRAME_COUNT; i += step) {
      if (!seen.has(i)) {
        seen.add(i);
        order.push(i);
      }
    }
  }
  return order;
})();
/** Frames loaded up front: the stops plus every 8th frame. */
const COARSE = new Set([...STOP_FRAMES, ...Array.from({ length: Math.ceil(FRAME_COUNT / 8) }, (_, k) => k * 8)]).size;
/** With Data Saver on, stop after every 4th frame; blending covers the gaps. */
const SAVE_DATA = new Set([...STOP_FRAMES, ...Array.from({ length: Math.ceil(FRAME_COUNT / 4) }, (_, k) => k * 4)]).size;

const frameUrl = (set: "d" | "m", i: number) => `${BASE}/${set}/${String(i + 1).padStart(4, "0")}.webp`;

export function LabJourney() {
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const track = trackRef.current;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!track || !stage || !canvas || !ctx) return;
    // Reduced motion gets the still version instead (switched in CSS); load nothing.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const captions = Array.from(stage.querySelectorAll<HTMLElement>("[data-stop]"));
    const progressBar = stage.querySelector<HTMLElement>("[data-progress]");
    const posters = Array.from(stage.querySelectorAll<HTMLElement>("[data-poster]"));
    const portrait = window.matchMedia("(orientation: portrait)");

    let set: "d" | "m" = portrait.matches ? "m" : "d";
    let frames: (HTMLImageElement | null)[] = new Array(FRAME_COUNT).fill(null);
    let generation = 0;
    let near = false;
    let disposed = false;
    let frame = 0;
    let drawn = -1;
    let raf = 0;
    // Loading queue: LOAD_ORDER[next] is the next frame to fetch, up to limit.
    let next = 0;
    let limit = 0;
    let workers = 0;
    const saveData = Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);

    /** Load frames up to `upTo` in LOAD_ORDER, with at most four requests at a time. */
    const load = (upTo: number) => {
      limit = Math.max(limit, Math.min(upTo, saveData ? SAVE_DATA : FRAME_COUNT));
      const gen = generation;
      const worker = async () => {
        workers++;
        while (next < limit && gen === generation && !disposed) {
          const i = LOAD_ORDER[next++];
          const img = new window.Image();
          img.decoding = "async";
          img.src = frameUrl(set, i);
          try {
            await img.decode();
          } catch {
            continue; // A missing frame falls back to its nearest neighbour.
          }
          if (gen !== generation || disposed) break;
          frames[i] = img;
          // Redraw when this frame is needed now: the one shown, the one blended in, or nearer than what's drawn.
          const at = Math.floor(frame);
          if (drawn < 0 || i === at || i === at + 1 || Math.abs(i - frame) < Math.abs(drawn - frame)) schedule();
        }
        // Workers from before an orientation change don't count against the new set.
        if (gen === generation) workers--;
      };
      while (workers < 4 && next < limit) void worker();
    };

    /** The loaded frame nearest to i, or -1. */
    const nearest = (i: number) => {
      for (let d = 0; d < FRAME_COUNT; d++) {
        if (i - d >= 0 && frames[i - d]) return i - d;
        if (i + d < FRAME_COUNT && frames[i + d]) return i + d;
      }
      return -1;
    };

    const cover = (img: HTMLImageElement, alpha: number) => {
      const s = Math.max(canvas.width / img.naturalWidth, canvas.height / img.naturalHeight);
      const w = img.naturalWidth * s;
      const h = img.naturalHeight * s;
      ctx.globalAlpha = alpha;
      ctx.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
    };

    const draw = () => {
      const i = Math.min(FRAME_COUNT - 1, Math.floor(frame));
      const a = nearest(i);
      if (a < 0) return;
      cover(frames[a]!, 1);
      // Blend toward the next frame for in-between scroll positions.
      const t = frame - i;
      const b = frames[i + 1];
      if (a === i && t > 0.02 && b) cover(b, t);
      ctx.globalAlpha = 1;
      if (drawn < 0) for (const p of posters) p.style.opacity = "0";
      drawn = a;
    };

    const update = () => {
      raf = 0;
      const rect = track.getBoundingClientRect();
      const top = parseFloat(getComputedStyle(stage).top) || 0;
      const distance = rect.height - stage.offsetHeight;
      const progress = distance > 0 ? clamp((top - rect.top) / distance) : 0;
      // The visitor has started scrolling and the section is in view: fetch the rest of the frames.
      if (window.scrollY > 0 && rect.top < window.innerHeight * 0.5) load(FRAME_COUNT);
      const state = timelineAt(progress * TOTAL_BEATS);
      frame = state.frame;
      captions.forEach((el, k) => {
        const o = state.opacity[k];
        el.style.opacity = String(o);
        el.style.transform = `translateY(${(1 - o) * 12}px)`;
        el.style.pointerEvents = o > 0.5 ? "auto" : "none";
      });
      if (progressBar) progressBar.style.transform = `scaleX(${progress})`;
      draw();
    };

    const schedule = () => {
      if (!raf && !disposed) raf = requestAnimationFrame(update);
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(canvas.clientWidth * dpr);
      const h = Math.round(canvas.clientHeight * dpr);
      if (w && h && (canvas.width !== w || canvas.height !== h)) {
        canvas.width = w;
        canvas.height = h;
        drawn = -1;
        for (const p of posters) p.style.opacity = "";
      }
      schedule();
    };

    const onOrientation = () => {
      const nextSet = portrait.matches ? "m" : "d";
      if (nextSet === set) return;
      set = nextSet;
      generation++;
      frames = new Array(FRAME_COUNT).fill(null);
      next = 0;
      limit = 0;
      workers = 0;
      drawn = -1;
      for (const p of posters) p.style.opacity = "";
      if (near) load(COARSE);
      schedule();
    };

    const io = new IntersectionObserver(
      ([entry]) => {
        near = entry.isIntersecting;
        if (near) {
          load(COARSE);
          schedule();
        }
      },
      { rootMargin: "100% 0px" },
    );
    io.observe(track);
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const onScroll = () => {
      if (near) schedule();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    portrait.addEventListener("change", onOrientation);

    return () => {
      disposed = true;
      generation++;
      if (raf) cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      window.removeEventListener("scroll", onScroll);
      portrait.removeEventListener("change", onOrientation);
    };
  }, []);

  const last = STOPS.length - 1;

  return (
    <section aria-labelledby="journey-title" className="bg-ink-950 text-fg-inverse">
      {/* Scroll version */}
      <div
        ref={trackRef}
        className="relative motion-reduce:hidden"
        style={{ height: `calc(${TOTAL_BEATS * SVH_PER_BEAT}svh + 100svh - 4.5rem)` }}
      >
        <div
          ref={stageRef}
          className="sticky top-[4.5rem] flex h-[calc(100svh-4.5rem)] flex-col overflow-hidden landscape:block"
        >
          {/* Picture: 4:3 box on portrait screens, full bleed on landscape ones */}
          <div className="relative aspect-[4/3] w-full shrink-0 [@media(orientation:portrait)_and_(max-height:720px)]:aspect-[16/10] landscape:absolute landscape:inset-0 landscape:aspect-auto">
            {/* First frame, shown until the canvas draws. It's the first thing on the homepage, so it loads
                eagerly, and <picture> fetches only the version for this screen's orientation. */}
            <picture data-poster className="absolute inset-0 transition-opacity duration-300">
              <source media="(orientation: portrait)" srcSet={frameUrl("m", 0)} />
              <img src={frameUrl("d", 0)} alt="" fetchPriority="high" decoding="async" className="size-full object-cover" />
            </picture>
            <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 size-full" />
            {/* Keeps captions readable over bright frames */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 hidden bg-[linear-gradient(90deg,rgb(6_26_51/0.78)_0%,rgb(6_26_51/0.4)_36%,rgb(6_26_51/0)_62%),linear-gradient(0deg,rgb(6_26_51/0.5)_0%,rgb(6_26_51/0)_40%)] landscape:block"
            />
          </div>

          {/* Captions, stacked in one place; scroll fades them in and out */}
          <ol className="relative mx-auto w-full max-w-[1200px] flex-1 px-4 sm:px-6 lg:px-8 landscape:absolute landscape:inset-x-0 landscape:bottom-0 landscape:top-0 landscape:flex-none">
            {STOPS.map((stop, k) => (
              <li
                key={stop.title}
                data-stop={k}
                style={{ opacity: k === 0 ? 1 : 0, pointerEvents: k === 0 ? "auto" : "none" }}
                className="absolute inset-x-4 top-6 will-change-[opacity,transform] [@media(orientation:portrait)_and_(max-height:720px)]:top-4 focus-within:opacity-100! sm:inset-x-6 lg:inset-x-8 landscape:top-auto landscape:bottom-24 landscape:max-w-md lg:landscape:bottom-16"
              >
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-teal-300">
                  {k === 0 ? "Inside Nova" : `${k} of ${last}`}
                </p>
                {k === 0 ? (
                  <h2 id="journey-title" className="mt-2 text-balance font-display text-display-lg font-medium [@media(max-height:520px)]:text-2xl">
                    {stop.title}
                  </h2>
                ) : (
                  <h3 className="mt-2 font-display text-display-lg font-medium [@media(max-height:520px)]:text-2xl">{stop.title}</h3>
                )}
                <p className="mt-3 text-pretty text-base leading-7 text-ink-100 sm:text-lg sm:leading-8 [@media(max-height:520px)]:text-sm [@media(max-height:520px)]:leading-6">{stop.text}</p>
                {k === last ? <JourneyActions compact /> : null}
              </li>
            ))}
          </ol>

          {/* Progress */}
          <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 bg-white/10 portrait:hidden">
            <div data-progress className="h-full origin-left scale-x-0 bg-teal-400" />
          </div>
        </div>
      </div>

      {/* Still version for reduced motion */}
      <div className="hidden py-16 motion-reduce:block sm:py-24">
        <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-6 lg:px-8">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-teal-300">Inside Nova</p>
          <h2 className="mt-2 max-w-2xl text-balance font-display text-display-lg font-medium">{STOPS[0].title}</h2>
          <p className="mt-3 max-w-2xl text-lg leading-8 text-ink-100">Follow a sample from our door in Sector 14, Vashi, to the microscope.</p>
          <ol className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
            {STOPS.map((stop, k) => (
              <li key={stop.title}>
                <div className="relative aspect-video overflow-hidden rounded-lg bg-ink-900">
                  <Image src={`${BASE}/stills/${k + 1}.webp`} alt={stop.alt} fill unoptimized sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" className="object-cover" />
                </div>
                <h3 className="mt-4 font-semibold">{k === 0 ? "Our door" : stop.title}</h3>
                <p className="mt-1 text-[0.9375rem] leading-7 text-ink-200">{k === 0 ? "Sector 14, Vashi." : stop.text}</p>
              </li>
            ))}
          </ol>
          <JourneyActions />
        </div>
      </div>
    </section>
  );
}

/** On the narrowest phones only "Book a test" fits beside the caption (the bottom bar has Call and WhatsApp). */
function JourneyActions({ compact = false }: { compact?: boolean }) {
  return (
    <div className="mt-6 flex flex-wrap gap-3">
      <Button href="/book/" variant="inverse" icon={<CalendarCheck />}>
        Book a test
      </Button>
      <Button href={getDirectionsUrl()} variant="inverse-outline" icon={<MapPin />} className={compact ? "max-[359px]:hidden" : undefined}>
        Visit the lab
      </Button>
    </div>
  );
}
