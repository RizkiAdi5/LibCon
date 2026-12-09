/**
 * Impor data awal IPLM 2025 ke DB uji lokal (bukan produksi).
 * Input: JSON hasil ekspor Excel (kolom A–G = master lembaga, AD–BE = isian kuesioner).
 * Jalankan: DATABASE_URL=... IMPORT_SUPER_ADMIN_PASSWORD=... IMPORT_DEFAULT_PASSWORD=... npx tsx scripts/import-iplm-2025.ts <file.json>
 *
 * Akun peserta: username = nama sekolah, password = DEFAULT_PASSWORD (sama untuk semua, uji lokal).
 * shortcut: password default tidak dicek kebijakan password & tanpa wajib ganti — hanya untuk uji lokal, jangan dipakai di produksi.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { prisma } from "../src/lib/db/client";
import { withDb } from "../src/lib/db/withDb";
import { runWithRequestContext } from "../src/lib/db/requestContext";
import { SYSTEM_USER_ID } from "../src/lib/auth/constants";
import { hashPassword } from "../src/lib/auth/password";
import { IPLM_SUBDIMENSIONS } from "../src/lib/formula/iplmPreset";

type Row = {
  no: number;
  libraryName: string;
  institutionName: string;
  jenis: "sekolah" | "umum" | "khusus";
  subSekolah: string | null;
  answers: Record<string, number | null>;
};

// password tidak ditulis di repo — isi lewat env (.env lokal)
function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Env ${name} wajib diisi`);
  return value;
}
// kosong = Super Admin yang ada tidak diubah (DB live)
const SUPER_ADMIN_PASSWORD = process.env.IMPORT_SUPER_ADMIN_PASSWORD;
const DEFAULT_PASSWORD = requiredEnv("IMPORT_DEFAULT_PASSWORD");
const PERIOD_NAME = "IPLM 2025 (data awal)";

function label(code: string) {
  const text = code
    .replace(/^j_/, "jumlah ")
    .replace(/^tambah_/, "penambahan ")
    .replace(/_/g, " ")
    .replace(/\bperpus\b/g, "perpustakaan")
    .replace(/\b(tik|pkb|bos)\b/g, (m) => m.toUpperCase());
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function emailFor(no: number) {
  return `peserta${String(no).padStart(3, "0")}@libcon.test`; // data tidak memuat email; .test tidak pernah terkirim
}

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("Pakai: tsx scripts/import-iplm-2025.ts <file.json>");
  const { contentCodes, rows } = JSON.parse(readFileSync(file, "utf8")) as { contentCodes: string[]; rows: Row[] };

  await runWithRequestContext(
    { userId: SYSTEM_USER_ID, requestId: randomUUID(), ip: null, userAgent: null, source: "IMPORT" },
    async () => {
      // impor tidak idempoten — tolak dijalankan dua kali
      if (await prisma.surveyPeriod.findFirst({ where: { name: PERIOD_NAME } })) throw new Error(`Periode "${PERIOD_NAME}" sudah ada, impor dibatalkan`);

      // 1. Super Admin dari seed → aktif dengan password (hanya bila env diisi)
      if (SUPER_ADMIN_PASSWORD) {
        const superHash = await hashPassword(SUPER_ADMIN_PASSWORD);
        await withDb(async (tx) => {
          const sa = await tx.user.findFirstOrThrow({ where: { role: "SUPER_ADMIN" } });
          await tx.user.update({
            where: { id: sa.id },
            data: { username: "superadmin", passwordHash: superHash, status: "ACTIVE", activatedAt: new Date(), passwordChangedAt: new Date() },
          });
        });
      }

      // 2. Jenis peserta (kolom G). Sekolah dipecah SD/SMP memakai sub jenis perpustakaan sekolah.
      const types = await withDb(async (tx) => {
        const upsert = (code: string, name: string, sortOrder: number) =>
          tx.institutionType.upsert({ where: { code }, update: {}, create: { code, name, sortOrder, createdBy: SYSTEM_USER_ID } });
        return {
          SD: await upsert("SD", "Sekolah Dasar", 1),
          SMP: await upsert("SMP", "Sekolah Menengah Pertama", 2),
          UMUM: await upsert("UMUM", "Perpustakaan Umum", 4),
          KHUSUS: await upsert("KHUSUS", "Perpustakaan Khusus", 5),
        };
      });
      const typeOf = (r: Row) =>
        r.jenis === "umum" ? types.UMUM : r.jenis === "khusus" ? types.KHUSUS : /SMP/i.test(r.subSekolah ?? "") ? types.SMP : types.SD;

      // 3. Periode + kuesioner terbit (soal = kolom AD–BE, kode = nama kolom IPLM)
      const { period, questionIds } = await withDb(async (tx) => {
        const now = new Date();
        const period = await tx.surveyPeriod.create({
          data: { name: PERIOD_NAME, year: 2025, opensAt: now, closesAt: new Date("2026-12-31T16:59:00Z"), status: "OPEN", createdBy: SYSTEM_USER_ID },
        });
        const q = await tx.questionnaire.create({
          data: { periodId: period.id, title: "Kuesioner IPLM 2025", status: "PUBLISHED", publishedAt: now, publishedById: SYSTEM_USER_ID, createdBy: SYSTEM_USER_ID },
        });
        const grouped = new Set<string>(IPLM_SUBDIMENSIONS.flatMap((s) => s.indicators));
        const groups = [
          ...IPLM_SUBDIMENSIONS.map((s) => ({ code: s.code, title: s.name, codes: s.indicators.filter((c) => contentCodes.includes(c)) })),
          { code: "lainnya", title: "Lainnya", codes: contentCodes.filter((c) => !grouped.has(c)) },
        ].filter((g) => g.codes.length);
        const questionIds: Record<string, string> = {};
        for (const [si, g] of groups.entries()) {
          const section = await tx.section.create({ data: { questionnaireId: q.id, code: g.code, title: g.title, sortOrder: si, createdBy: SYSTEM_USER_ID } });
          for (const [qi, code] of g.codes.entries()) {
            const question = await tx.question.create({
              data: {
                questionnaireId: q.id,
                sectionId: section.id,
                code,
                label: label(code),
                type: code.includes("anggaran") ? "CURRENCY" : "INTEGER",
                config: {},
                sortOrder: qi,
                createdBy: SYSTEM_USER_ID,
              },
            });
            questionIds[code] = question.id;
          }
        }
        return { period, questionIds };
      });

      // 4. Lembaga + akun utama + kiriman Draf berisi jawaban
      const report: string[] = ["no\tusername\temail\tpassword\tjenis"];
      const password = DEFAULT_PASSWORD;
      const passwordHash = await hashPassword(password);
      for (const r of rows) {
        const seq = String(r.no).padStart(3, "0");
        const email = emailFor(r.no);
        const type = typeOf(r);
        await withDb(async (tx) => {
          const now = new Date();
          const institution = await tx.institution.create({
            data: {
              institutionName: r.institutionName,
              libraryName: r.libraryName ?? r.institutionName,
              typeId: type.id,
              officialEmail: email,
              profileCompletedAt: now, // langsung bisa dipakai uji tanpa gerbang onboarding
              createdBy: SYSTEM_USER_ID,
            },
          });
          await tx.user.create({
            data: {
              role: "PARTICIPANT",
              institutionId: institution.id,
              username: r.institutionName,
              email,
              fullName: r.institutionName,
              passwordHash,
              passwordChangedAt: now,
              mustChangePassword: false,
              status: "ACTIVE",
              activatedAt: now,
              isPrimary: true,
              createdBy: SYSTEM_USER_ID,
            },
          });
          const submission = await tx.submission.create({
            data: { periodId: period.id, institutionId: institution.id, status: "DRAFT", progressPct: 100, lastSavedAt: now, createdBy: SYSTEM_USER_ID },
          });
          await tx.answer.createMany({
            data: contentCodes
              .filter((c) => r.answers[c] != null)
              .map((c) => ({ submissionId: submission.id, questionId: questionIds[c], valueNumber: r.answers[c]!, createdBy: SYSTEM_USER_ID })),
          });
        });
        report.push(`${seq}\t${r.institutionName}\t${email}\t${password}\t${type.code}`);
      }
      console.log(report.join("\n"));
    },
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
