import type { ReactNode } from "react";
import { AuthFrame } from "@/components/auth/auth-frame";

/** Halaman publik (login, aktivasi, lupa/reset password) gaya Rubick: sisi kiri biru dengan identitas, kanan form. */
export default function PublicLayout({ children }: { children: ReactNode }) {
  return <AuthFrame>{children}</AuthFrame>;
}
