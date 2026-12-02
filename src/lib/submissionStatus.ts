import type { SubmissionStatus } from "@prisma/client";

// Label status kiriman (flowchart §12) — selalu warna + teks (PRD §8); `badge` = warna latar untuk badge
export const SUBMISSION_STATUS: Record<
  SubmissionStatus,
  { label: string; className: string; badge: string }
> = {
  NOT_STARTED: {
    label: "Belum Mengisi",
    className: "text-muted-foreground",
    badge: "bg-muted text-muted-foreground",
  },
  DRAFT: { label: "Draf", className: "text-amber-700", badge: "bg-amber-100 text-amber-800" },
  SUBMITTED: { label: "Terkirim", className: "text-green-700", badge: "bg-blue-100 text-blue-800" },
  NEEDS_REVISION: {
    label: "Perlu Revisi",
    className: "text-destructive",
    badge: "bg-orange-100 text-orange-800",
  },
  VERIFIED: {
    label: "Terverifikasi",
    className: "text-green-700",
    badge: "bg-green-100 text-green-800",
  },
  NOT_SUBMITTED: {
    label: "Tidak Mengisi",
    className: "text-destructive",
    badge: "bg-red-100 text-red-800",
  },
};
