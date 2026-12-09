"use client";

import type { FormEvent } from "react";
import { LogOut } from "lucide-react";
import { logoutAction } from "@/lib/auth/actions";
import { isSplitBusy, prefersReducedMotion, startLogoutClose } from "./split-transition";

/** Tombol Keluar: logout asli + animasi panel login menutup (tanpa JS / reduced motion → form biasa). */
export function LogoutButton() {
  function onSubmit(e: FormEvent) {
    if (isSplitBusy()) {
      e.preventDefault();
      return;
    }
    if (prefersReducedMotion()) return;
    e.preventDefault();
    startLogoutClose();
  }

  return (
    <form action={logoutAction} onSubmit={onSubmit}>
      <button type="submit" className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-card hover:text-foreground">
        <LogOut className="size-4" aria-hidden />
        Keluar
      </button>
    </form>
  );
}
