import type { ReactNode } from "react";
import Image from "next/image";

/**
 * Kerangka halaman publik: panel biru (identitas) + panel form. Dipakai layout publik DAN overlay
 * animasi split (split-transition.tsx) supaya posisinya identik piksel demi piksel.
 * ≤ 900px bertumpuk: biru di atas, form di bawah.
 */
export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div data-auth-frame className="grid min-h-screen grid-rows-[auto_1fr] bg-background min-[901px]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] min-[901px]:grid-rows-none">
      <section
        data-split-panel="a"
        className="relative flex flex-col overflow-hidden bg-brand px-6 py-6 text-white min-[901px]:min-h-screen min-[901px]:px-[60px] min-[901px]:py-10"
      >
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-3">
            <Image src="/logo-libcon.png" alt="" width={44} height={33} className="brightness-0 invert" priority />
            <span className="text-xl font-medium tracking-wide">LibCon</span>
          </div>
          <span aria-hidden className="h-9 w-px bg-white/40" />
          <span className="flex h-11 items-center rounded-[6px] bg-white px-2">
            <Image src="/logo-disperpusip.png" alt="Pemerintah Kota Pontianak — DISPERPUSIP" width={147} height={36} className="h-9 w-auto" />
          </span>
        </div>
        <div className="mt-6 max-w-md space-y-3 min-[901px]:my-auto min-[901px]:space-y-4">
          <h1 className="text-2xl leading-snug font-medium text-white min-[901px]:text-3xl">
            Lomba Perpustakaan Terbaik
            <br />
            Kota Pontianak
          </h1>
          <p className="text-sm text-white/75 min-[901px]:text-base">
            Daftarkan lembaga, isi survei, pantau verifikasi, dan lihat hasil penilaian di satu tempat.
          </p>
        </div>
        <p className="mt-6 text-xs text-white/70">Diselenggarakan oleh Dinas Perpustakaan dan Kearsipan Kota Pontianak</p>
        {/* ornamen lingkaran lembut seperti latar template */}
        <div aria-hidden className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full bg-white/5" />
        <div aria-hidden className="pointer-events-none absolute -bottom-32 left-1/3 size-96 rounded-full bg-white/5" />
      </section>
      <div data-split-panel="b" data-login-right className="flex flex-col bg-background">
        {children}
      </div>
    </div>
  );
}
