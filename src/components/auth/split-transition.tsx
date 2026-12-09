"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { logoutAction } from "@/lib/auth/actions";
import { AuthFrame } from "./auth-frame";
import { LoginCard } from "@/app/(public)/login/login-card";

/**
 * Animasi "split screen": login sukses → panel login terbelah di garis sambungan dan dashboard
 * muncul dari baliknya; logout → kebalikannya. Overlay dipasang di root layout supaya tetap
 * ter-mount saat route berganti (login → dashboard), sementara data dashboard di-fetch di baliknya.
 * Durasi diatur lewat variabel CSS `--split-*` di globals.css.
 */

type Job = { id: number; kind: "login"; html: string; to: string } | { id: number; kind: "logout" };

let job: Job | null = null;
let nextId = 1;
const listeners = new Set<() => void>();
const setJob = (next: Job | null) => {
  job = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const isSplitBusy = () => job !== null;
export const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Durasi dari variabel CSS (`--split-shine` → ms). */
export function splitMs(name: string): number {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const n = parseFloat(raw);
  return Number.isFinite(n) ? (raw.endsWith("ms") ? n : n * 1000) : 0;
}

/** Login sukses: `html` = salinan statis isi panel form (tombol "Berhasil"), `to` = halaman tujuan. */
export function startLoginSplit(html: string, to: string) {
  if (!job) setJob({ id: nextId++, kind: "login", html, to });
}

export function startLogoutClose() {
  if (!job) setJob({ id: nextId++, kind: "logout" });
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** Angka statistik [data-countup] naik dari 0 (ease-out cubic), lalu kembali ke teks asli persis. */
function countUp(duration: number) {
  const fmt = new Intl.NumberFormat("id-ID");
  document.querySelectorAll<HTMLElement>("[data-app-shell] [data-countup]").forEach((el) => {
    const original = el.textContent ?? "";
    const target = Number(original.replace(/\./g, "").replace(",", "."));
    if (!Number.isFinite(target) || target === 0) return;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      if (t >= 1) {
        el.textContent = original;
        return;
      }
      el.textContent = fmt.format(Math.round(target * (1 - Math.pow(1 - t, 3))));
      requestAnimationFrame(tick);
    };
    el.textContent = "0";
    requestAnimationFrame(tick);
  });
}

export function SplitTransition() {
  const current = useSyncExternalStore(subscribe, () => job, () => null);
  const pathname = usePathname();
  const router = useRouter();
  const overlayRef = useRef<HTMLDivElement>(null);
  const seamRef = useRef<HTMLDivElement>(null);
  const pathRef = useRef(pathname);
  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    if (!current) return;
    let cancelled = false;
    const overlay = overlayRef.current!;
    const seam = seamRef.current!;

    // tunggu route berganti (navigasi selesai & halaman baru ter-render di balik overlay)
    const waitForPath = (ok: (p: string) => boolean, timeout: number) =>
      new Promise<void>((resolve) => {
        const started = performance.now();
        const check = () => (cancelled || ok(pathRef.current) || performance.now() - started > timeout ? resolve() : setTimeout(check, 50));
        check();
      });

    const placeSeam = () => {
      const panel = overlay.querySelector<HTMLElement>('[data-split-panel="a"]')!.getBoundingClientRect();
      const vertical = window.innerWidth > 900;
      seam.className = `split-seam ${vertical ? "is-vertical" : "is-horizontal"}`;
      seam.style.left = vertical ? `${panel.right}px` : "";
      seam.style.top = vertical ? "" : `${panel.bottom}px`;
    };

    const finish = () => {
      if (cancelled) return;
      setJob(null);
    };

    async function runLogin(to: string) {
      const from = pathRef.current;
      placeSeam();
      router.push(to);
      await nextFrame();
      seam.classList.add("is-visible");
      await Promise.all([wait(splitMs("--split-seam")), waitForPath((p) => p !== from, 20_000)]);
      if (cancelled) return;

      // panel terbelah + dashboard muncul + kartu masuk bertahap
      const root = document.documentElement;
      const cards = document.querySelectorAll<HTMLElement>(
        "[data-app-shell] main :is(.box, .rounded-md.border):not(:is(.box, .rounded-md.border) *)",
      );
      cards.forEach((el, i) => el.style.setProperty("--split-i", String(i)));
      root.classList.add("split-reveal");
      overlay.classList.add("is-open");
      seam.classList.add("is-fading");
      countUp(splitMs("--split-count"));

      await wait(Math.max(splitMs("--split-open"), splitMs("--split-rise")));
      finish();
      document.querySelector<HTMLElement>("[data-app-shell] main")?.focus({ preventScroll: true });

      const cardsEnd = splitMs("--split-card-delay") + cards.length * splitMs("--split-card-step") + splitMs("--split-card");
      await wait(Math.max(0, cardsEnd - splitMs("--split-open")));
      root.classList.remove("split-reveal");
      cards.forEach((el) => el.style.removeProperty("--split-i"));
    }

    async function runLogout() {
      // mulai dari posisi terbuka tanpa transisi, lalu menutup
      overlay.classList.add("is-open", "no-transition");
      void overlay.offsetWidth;
      await nextFrame();
      overlay.classList.remove("no-transition");
      await nextFrame();
      overlay.classList.remove("is-open");
      const loggedOut = logoutAction().catch(() => router.push("/login")); // gagal di tengah jalan → tetap ke halaman login
      await Promise.all([wait(splitMs("--split-open")), loggedOut, waitForPath((p) => p === "/login", 15_000)]);
      finish();
      document.querySelector<HTMLElement>("#identifier")?.focus();
    }

    if (current.kind === "login") void runLogin(current.to);
    else void runLogout();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- satu run per job
  }, [current?.id]);

  if (!current) return null;
  return (
    <div ref={overlayRef} className="split-overlay" aria-hidden inert>
      <AuthFrame>
        {current.kind === "login" ? <div className="contents" dangerouslySetInnerHTML={{ __html: current.html }} /> : <LoginCard />}
      </AuthFrame>
      <div ref={seamRef} className="split-seam" />
    </div>
  );
}
