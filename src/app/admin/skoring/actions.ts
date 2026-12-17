"use server";

import ExcelJS from "exceljs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/client";
import { withDb } from "@/lib/db/withDb";
import { requireRole, runAsUser } from "@/lib/auth/guard";
import { currentScorePeriod, saveStaticScores } from "@/lib/scoringData";
import {
  checkPusatHeader,
  duplicateAssignments,
  parsePusatRow,
  PUSAT_COLUMNS,
  suggestInstitution,
  type PusatRow,
  type StaticScore,
} from "@/lib/staticScore";


import { sendTemplateEmail } from "@/lib/email/send";

const PATH = "/admin/skoring";
const MAX_FILE_BYTES = 900 * 1024; // batas body server action Next 1 MB

function backTo(params: Record<string, string>, path = PATH): never {
  revalidatePath(PATH);
  redirect(`${path}?${new URLSearchParams(params)}`);
}

async function findPeriod(periodId: unknown) {
  const id = z.uuid().safeParse(periodId);
  if (!id.success) return null;
  return prisma.surveyPeriod.findFirst({ where: { id: id.data, deletedAt: null } });
}

/** Sel Excel → nilai mentah: angka tetap angka, sel rumus pakai hasilnya, sisanya teks tampilan. */
function cellValue(cell: ExcelJS.Cell): unknown {
  const v = cell.value;
  if (typeof v === "number") return v;
  if (v && typeof v === "object" && "result" in v) return v.result;
  return cell.text;
}

/**
 * Lembaga yang sudah punya nilai PUSAT berlaku di periode — tidak bisa diubah. Skor sisa mesin rumus lama
 * (source_row kosong) boleh ditimpa satu kali oleh data pusat.
 */
async function scoredInstitutions(periodId: string) {
  const rows = await prisma.submission.findMany({
    where: { periodId, submissionScores: { some: { isCurrent: true, sourceRow: { not: Prisma.DbNull } } } },
    select: { institutionId: true },
  });
  return new Set(rows.map((r) => r.institutionId));
}

const activeInstitutions = () =>
  prisma.institution.findMany({ where: { deletedAt: null }, select: { id: true, npsn: true, institutionName: true, libraryName: true } });

/** `scoredMatch`: usulan lembaga sudah punya nilai pusat (tidak bisa diubah) → baris dilewati bawaan. */
export type ReviewRow = { line: number; row: PusatRow; suggestion: string | null; scoredMatch?: string };
export type ImportState = { ok?: string; error?: string; problems?: string[]; review?: { fileName: string; rows: ReviewRow[] } };

const failed = (problems: string[]): ImportState => ({
  error: `Impor gagal: ${problems.length} kesalahan. Tidak ada data yang disimpan — perbaiki file lalu upload ulang.`,
  problems: problems.slice(0, 200),
});

/**
 * Langkah 1: baca file pusat (lembar pertama), cek header persis template pusat & setiap baris.
 * Satu kesalahan = seluruh impor gagal. Lolos → daftar baris + usulan lembaga untuk ditinjau admin; belum ada yang disimpan.
 */
export async function previewImportAction(_prev: ImportState, formData: FormData): Promise<ImportState> {
  await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Pilih file Excel (.xlsx)" };
  if (file.size > MAX_FILE_BYTES) return { error: "File terlalu besar (maks. 900 KB)." };

  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(await file.arrayBuffer());
  } catch {
    return { error: "File tidak bisa dibaca. Pastikan formatnya .xlsx." };
  }
  const ws = wb.worksheets[0];
  if (!ws) return { error: "File tidak berisi lembar data." };
  const header: string[] = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => (header[col - 1] = cell.text));
  const headerProblem = checkPusatHeader(Array.from(header, (h) => h ?? ""));
  if (headerProblem) return failed([`Header tidak sesuai template pusat: ${headerProblem}`]);

  const rows: ReviewRow[] = [];
  const problems: string[] = [];
  const [institutions, period] = await Promise.all([activeInstitutions(), currentScorePeriod()]);
  if (!period) return { error: "Belum ada periode. Buat periode dulu di menu Periode." };
  const locked = await scoredInstitutions(period.id);
  const nameOf = new Map(institutions.map((i) => [i.id, i.institutionName]));
  ws.eachRow((excelRow, line) => {
    if (line === 1) return;
    const parsed = parsePusatRow(Object.fromEntries(PUSAT_COLUMNS.map((c, i) => [c, cellValue(excelRow.getCell(i + 1))])));
    if (parsed === null) return;
    if (Array.isArray(parsed)) problems.push(...parsed.map((p) => `Baris ${line}: ${p}`));
    else {
      const suggestion = suggestInstitution(parsed.row, institutions);
      if (suggestion && locked.has(suggestion)) rows.push({ line, row: parsed.row, suggestion: null, scoredMatch: nameOf.get(suggestion) });
      else rows.push({ line, row: parsed.row, suggestion });
    }
  });
  if (problems.length) return failed(problems);
  if (rows.length === 0) return { error: "File tidak berisi baris data." };
  return { review: { fileName: file.name, rows } };
}

const confirmSchema = z.object({
  fileName: z.string().max(300),
  items: z.array(z.object({ line: z.number().int(), row: z.record(z.string(), z.unknown()), institutionId: z.union([z.uuid(), z.literal("skip")]) })).min(1).max(5000),
});

/** Langkah 2: simpan baris yang sudah dipetakan admin. Data dinilai ulang di server; satu kesalahan = gagal semua. */
export async function confirmImportAction(_prev: ImportState, formData: FormData): Promise<ImportState> {
  const user = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  let payload: unknown;
  try {
    payload = JSON.parse(String(formData.get("payload") ?? ""));
  } catch {
    return { error: "Data tinjauan tidak valid. Upload ulang file." };
  }
  const parsed = confirmSchema.safeParse(payload);
  if (!parsed.success) return { error: "Data tinjauan tidak valid. Upload ulang file." };
  const period = await currentScorePeriod();
  if (!period) return { error: "Belum ada periode. Buat periode dulu di menu Periode." };

  const institutions = new Set((await activeInstitutions()).map((i) => i.id));
  const problems: string[] = [];
  const entries: { institutionId: string; score: StaticScore; sourceRow: PusatRow }[] = [];
  for (const item of parsed.data.items) {
    if (item.institutionId === "skip") continue;
    const row = parsePusatRow(item.row);
    if (row === null || Array.isArray(row)) problems.push(`Baris ${item.line}: ${row === null ? "kosong" : row.join(", ")}`);
    else if (!institutions.has(item.institutionId)) problems.push(`Baris ${item.line}: lembaga tidak ditemukan`);
    else entries.push({ institutionId: item.institutionId, score: row.score, sourceRow: row.row });
  }
  problems.push(...duplicateAssignments(parsed.data.items.filter((i) => i.institutionId !== "skip")));
  // nilai pusat final: lembaga yang sudah punya nilai di periode ini tidak bisa ditimpa
  const locked = await scoredInstitutions(period.id);
  for (const item of parsed.data.items) {
    if (locked.has(item.institutionId)) problems.push(`Baris ${item.line}: lembaga sudah punya nilai pusat di periode ini, tidak bisa diubah`);
  }
  if (problems.length) return failed(problems);
  if (entries.length === 0) return { error: "Semua baris dilewati, tidak ada yang disimpan." };

  await runAsUser(user, () =>
    withDb(async (tx) => {
      await saveStaticScores(tx, period.id, entries, user.id);
      await tx.activityLog.create({
        data: {
          userId: user.id,
          actorRole: user.role,
          activity: "RUN_SCORING",
          entityType: "survey_period",
          entityId: period.id,
          description: `Impor data pusat: ${entries.length} lembaga`,
          metadata: { fileName: parsed.data.fileName, count: entries.length, skipped: parsed.data.items.length - entries.length },
        },
      });
    }),
  );
  revalidatePath(PATH);
  const skipped = parsed.data.items.length - entries.length;
  return { ok: `${entries.length} baris data pusat disimpan.${skipped ? ` ${skipped} baris dilewati.` : ""}` };
}

/** FR-09.11 + BR-16: publikasikan skor periode (Super Admin) + email ke semua akun lembaga yang punya skor. */
export async function publishScoresAction(formData: FormData) {
  const user = await requireRole(["SUPER_ADMIN"]);
  const period = await findPeriod(formData.get("periodId"));
  if (!period) backTo({ error: "Periode tidak ditemukan" });
  const scored = await prisma.submissionScore.findMany({
    where: { isCurrent: true, submission: { periodId: period.id } },
    include: { submission: { include: { institution: { include: { users: { where: { deletedAt: null, status: "ACTIVE" } } } } } } },
  });
  if (scored.length === 0) backTo({ error: "Belum ada nilai. Impor data pusat dulu." });

  await runAsUser(user, () =>
    withDb(async (tx) => {
      await tx.surveyPeriod.update({ where: { id: period.id }, data: { scoresPublishedAt: new Date(), scoresPublishedById: user.id, updatedBy: user.id } });
      await tx.activityLog.create({
        data: { userId: user.id, actorRole: user.role, activity: "PUBLISH_SCORES", entityType: "survey_period", entityId: period.id, description: `Publikasi skor ${period.name}` },
      });
    }),
  );

  // email di luar transaksi: publikasi tetap berlaku walau sebagian email gagal
  let failed = 0;
  for (const s of scored) {
    for (const account of s.submission.institution.users) {
      try {
        await runAsUser(user, () =>
          withDb((tx) =>
            sendTemplateEmail(tx, {
              key: "SCORE_PUBLISHED",
              to: account.email,
              variables: { nama_lembaga: s.submission.institution.libraryName, periode: period.name },
              createdBy: user.id,
              userId: account.id,
              institutionId: s.submission.institutionId,
              relatedType: "survey_period",
              relatedId: period.id,
            }),
          ),
        );
      } catch (error) {
        console.error("[skoring] email publikasi gagal", error);
        failed++;
      }
    }
  }
  backTo({ ok: `Skor ${period.name} dipublikasikan ke ${scored.length} lembaga.${failed ? ` ${failed} email gagal dikirim.` : ""}` });
}

/** FR-09.11: tarik kembali publikasi dengan alasan. */
export async function unpublishScoresAction(formData: FormData) {
  const user = await requireRole(["SUPER_ADMIN"]);
  const period = await findPeriod(formData.get("periodId"));
  if (!period) backTo({ error: "Periode tidak ditemukan" });
  const reason = z.string().trim().min(1, "Alasan penarikan wajib diisi").max(1000).safeParse(formData.get("reason") ?? "");
  if (!reason.success) backTo({ error: reason.error.issues[0].message });

  await runAsUser(user, () =>
    withDb((tx) =>
      tx.surveyPeriod.update({
        where: { id: period.id },
        data: { scoresUnpublishedAt: new Date(), scoresUnpublishedById: user.id, scoresUnpublishReason: reason.data, updatedBy: user.id },
      }),
    ),
  );
  backTo({ ok: "Publikasi skor ditarik. Skor tidak lagi tampil ke peserta." });
}
