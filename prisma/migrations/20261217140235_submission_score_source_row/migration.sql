-- Tahap 22: salinan utuh baris Excel penilaian pusat (impor skor statis).
-- Dibuat --create-only; DROP *_by_fkey & drop/add institutions_region_id_fkey hasil drift Prisma dihapus manual.
ALTER TABLE "submission_scores" ADD COLUMN "source_row" JSONB;
