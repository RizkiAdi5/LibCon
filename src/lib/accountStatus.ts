import type { UserStatus } from "@prisma/client";

// Prinsip UX PRD §8: status selalu warna + teks
export const ACCOUNT_STATUS: Record<
  UserStatus,
  { label: string; className: string; badge: string }
> = {
  PENDING_ACTIVATION: {
    label: "Belum aktivasi",
    className: "text-amber-700",
    badge: "bg-amber-100 text-amber-800",
  },
  ACTIVE: { label: "Aktif", className: "text-green-700", badge: "bg-green-100 text-green-800" },
  DISABLED: {
    label: "Dinonaktifkan",
    className: "text-destructive",
    badge: "bg-red-100 text-red-800",
  },
};

/** Kelas dasar badge status (warna dari `ACCOUNT_STATUS[x].badge`). */
export const STATUS_PILL =
  "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium";
