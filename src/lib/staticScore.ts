import { IPLM_COLUMNS } from "./report";

/**
 * Skor statis dari penilaian pusat (Perpusnas, format IPLM). Tidak ada rumus di LibCon:
 * admin menginput atau mengimpor nilai yang sudah jadi, LibCon hanya menyimpan,
 * memberi kategori (nilai kelulusan periode) & peringkat, lalu menampilkannya.
 * Nama kolom = nama kolom `docs/data-contoh-iplm.xlsx` / ekspor IPLM (`IPLM_COLUMNS`).
 */

export const SCORE_PARTS = [
  { code: "sub_koleksi", name: "Koleksi", level: "SUBDIMENSION" },
  { code: "sub_sdm", name: "SDM", level: "SUBDIMENSION" },
  { code: "sub_pelayanan", name: "Pelayanan", level: "SUBDIMENSION" },
  { code: "sub_pengelolaan", name: "Pengelolaan", level: "SUBDIMENSION" },
  { code: "dim_kepatuhan", name: "Kepatuhan", level: "DIMENSION" },
  { code: "dim_kinerja", name: "Kinerja", level: "DIMENSION" },
] as const;
export type ScorePartCode = (typeof SCORE_PARTS)[number]["code"];

/** Kode node skema statis untuk indeks; nilai disimpan di submission_scores.index_score & detail node. */
export const INDEX_CODE = "indeks_dasar";
export const FINAL_CODE = "indeks_final";
export const INDEX_COLUMN = "Indeks_Dasar_0_100";
export const FINAL_COLUMN = "Indeks_Final_0_100";

/** Header persis file penilaian pusat (`data awal IPLM 2025.xlsx`): kolom "No" lalu 57 kolom IPLM. */
export const PUSAT_COLUMNS = ["No", ...IPLM_COLUMNS] as const;
export type PusatColumn = (typeof PUSAT_COLUMNS)[number];
export type PusatRow = Record<PusatColumn, string | number | null>;

/**
 * Pengelompokan kolom j_* / tambah_* IPLM per subdimensi (urutan kolom file contoh) — dipakai
 * skrip impor data awal untuk menyusun bagian kuesioner, bukan untuk menghitung skor.
 */
export const IPLM_SUBDIMENSIONS = [
  {
    code: "sub_koleksi",
    name: "Koleksi",
    indicators: [
      "j_judul_koleksi_tercetak",
      "j_eksemplar_koleksi_tercetak",
      "j_judul_koleksi_digital",
      "j_eksemplar_koleksi_digital",
      "tambah_judul_koleksi_tercetak",
      "tambah_eksemplar_koleksi_tercetak",
      "tambah_judul_koleksi_digital",
      "tambah_eksemplar_koleksi_digital",
      "j_anggaran_koleksi",
    ],
  },
  { code: "sub_sdm", name: "SDM", indicators: ["j_tenaga_ilmu_perpus", "j_tenaga_nonilmu_perpus", "j_tenaga_pkb", "j_anggaran_diklat_perpus"] },
  {
    code: "sub_pelayanan",
    name: "Pelayanan",
    indicators: [
      "j_peserta_budaya_baca",
      "j_pemustaka_luring_daring",
      "j_pemustaka_fasilitas_tik",
      "j_judul_koleksi_tercetak_termanfaat",
      "j_eksemplar_koleksi_tercetak_termanfaat",
      "j_judul_koleksi_digital_termanfaat",
      "j_eksemplar_koleksi_digital_termanfaat",
      "j_kegiatan_budaya_baca_peningkatan_literasi",
    ],
  },
  {
    code: "sub_pengelolaan",
    name: "Pengelolaan",
    indicators: ["j_kerjasama_pengembangan_perpus", "j_variasi_layanan", "j_kebijakan_prosedur_pelayanan", "j_anggaran_peningkatan_pelayanan", "j_perda_perpus"],
  },
] as const;

export type StaticScore = {
  parts: Record<ScorePartCode, number>;
  indexScore: number;
  /** hanya ditampilkan; kelulusan memakai indexScore (Indeks Dasar) */
  finalScore: number | null;
};

/** Angka dari sel Excel/form: number apa adanya, teks gaya Indonesia ("0,613", "1.234,5") atau titik desimal. */
export function parseScoreNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  if (typeof value === "object" && "result" in value) return parseScoreNumber((value as { result: unknown }).result); // sel rumus Excel
  const text = String(value).trim();
  if (text === "") return null;
  const normalized = text.includes(",") ? text.replace(/\./g, "").replace(",", ".") : text;
  return /^-?\d+(\.\d+)?$/.test(normalized) ? Number(normalized) : NaN;
}

const LABEL: Record<string, string> = Object.fromEntries([...SCORE_PARTS.map((p) => [p.code, p.name]), [INDEX_COLUMN, "Indeks Dasar"], [FINAL_COLUMN, "Indeks Final"]]);

/**
 * Nilai per kolom → skor tervalidasi. Subdimensi & dimensi 0–1, indeks 0–100; Indeks Final boleh kosong & hanya ditampilkan — kelulusan dari Indeks Dasar.
 * Semua sel nilai kosong → `null` (baris dilewati). Error → pesan.
 */
export function parseStaticScore(cells: Record<string, unknown>): StaticScore | null | string {
  const codes = [...SCORE_PARTS.map((p) => p.code), INDEX_COLUMN, FINAL_COLUMN];
  const values = Object.fromEntries(codes.map((c) => [c, parseScoreNumber(cells[c])]));
  if (codes.every((c) => values[c] === null)) return null;
  for (const c of codes) {
    const v = values[c];
    if (v === null) {
      if (c === FINAL_COLUMN) continue;
      return `${LABEL[c]} wajib diisi`;
    }
    if (Number.isNaN(v)) return `${LABEL[c]} bukan angka`;
    const max = c === INDEX_COLUMN || c === FINAL_COLUMN ? 100 : 1;
    if (v < 0 || v > max) return `${LABEL[c]} harus 0–${max}`;
  }
  return {
    parts: Object.fromEntries(SCORE_PARTS.map((p) => [p.code, values[p.code]!])) as Record<ScorePartCode, number>,
    indexScore: Math.round(values[INDEX_COLUMN]! * 100) / 100, // kolom index_score DECIMAL(6,2)
    finalScore: values[FINAL_COLUMN],
  };
}

/** Header baris 1 harus sama persis (urutan & nama) dengan template pusat. */
export function checkPusatHeader(header: string[]): string | null {
  const got = header.map((h) => h.trim());
  while (got.length && got[got.length - 1] === "") got.pop();
  if (got.length !== PUSAT_COLUMNS.length) return `Jumlah kolom ${got.length}, template pusat ${PUSAT_COLUMNS.length} kolom`;
  const wrong = PUSAT_COLUMNS.findIndex((c, i) => got[i] !== c);
  return wrong === -1 ? null : `Kolom ke-${wrong + 1} harus "${PUSAT_COLUMNS[wrong]}", di file "${got[wrong]}"`;
}

const COUNT_COLUMN = /^(j|tambah)_/;
const DIGIT_COLUMNS = new Set<string>(["No", "npsn", "npp", "kontak_wa"]);

function cleanCell(value: unknown): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return value;
  const text = String(value).trim();
  return text === "" ? null : text;
}

/**
 * Satu baris file pusat → baris bersih (semua kolom) + skor, atau daftar kesalahan.
 * Baris yang semua selnya kosong → null (baris kosong di akhir lembar dilewati).
 */
export function parsePusatRow(cells: Record<string, unknown>): { row: PusatRow; score: StaticScore } | null | string[] {
  const row = Object.fromEntries(PUSAT_COLUMNS.map((c) => [c, cleanCell(cells[c])])) as PusatRow;
  if (PUSAT_COLUMNS.every((c) => row[c] === null)) return null;
  const problems: string[] = [];
  if (row.nm_instansi_lembaga === null && row.nm_perpustakaan === null) problems.push("nm_instansi_lembaga dan nm_perpustakaan kosong");
  for (const c of PUSAT_COLUMNS) {
    const v = row[c];
    if (v === null) continue;
    if (DIGIT_COLUMNS.has(c) && !/^\d+$/.test(String(v))) problems.push(`${c} harus angka`);
    if (COUNT_COLUMN.test(c)) {
      const n = parseScoreNumber(v);
      if (n === null || Number.isNaN(n) || n < 0) problems.push(`${c} harus angka ≥ 0`);
      else row[c] = n;
    }
  }
  const score = parseStaticScore(row);
  if (score === null) problems.push("nilai skor (sub_*, dim_*, Indeks_Dasar_0_100) kosong");
  else if (typeof score === "string") problems.push(score);
  if (problems.length) return problems;
  const ok = score as StaticScore;
  // kolom skor disimpan sebagai angka (teks "0,5" dari Excel → 0.5)
  for (const p of SCORE_PARTS) row[p.code] = ok.parts[p.code];
  row[INDEX_COLUMN] = parseScoreNumber(row[INDEX_COLUMN]);
  row[FINAL_COLUMN] = ok.finalScore;
  return { row, score: ok };
}

const normName = (s: string | number | null | undefined) => String(s ?? "").trim().replace(/\s+/g, " ").toUpperCase();
const realNpsn = (v: string | number | null) => (v === null || /^0+$/.test(String(v)) ? null : String(v)); // pusat memakai 0 untuk "tidak ada"

/**
 * Usulan lembaga LibCon untuk satu baris pusat: NPSN (bila bukan kosong/0), lalu nama lembaga/perpustakaan
 * yang sama persis (huruf besar/kecil & spasi diabaikan). NPP pusat TIDAK dipakai: tidak unik di data pusat.
 * Hanya usulan — admin memeriksa & menetapkan pilihan sebelum disimpan.
 */
export function suggestInstitution(row: PusatRow, institutions: { id: string; npsn: string | null; institutionName: string; libraryName: string }[]): string | null {
  const npsn = realNpsn(row.npsn);
  if (npsn) {
    const hit = institutions.find((i) => i.npsn === npsn);
    if (hit) return hit.id;
  }
  const names = [normName(row.nm_instansi_lembaga), normName(row.nm_perpustakaan)].filter(Boolean);
  const byName = institutions.filter((i) => names.includes(normName(i.institutionName)) || names.includes(normName(i.libraryName)));
  return byName.length === 1 ? byName[0].id : null;
}

/** Semua baris yang dipetakan admin: tiap lembaga hanya sekali. */
export function duplicateAssignments(items: { line: number; institutionId: string }[]): string[] {
  const seen = new Map<string, number>();
  const problems: string[] = [];
  for (const { line, institutionId } of items) {
    if (seen.has(institutionId)) problems.push(`Baris ${line}: lembaga yang sama sudah dipilih untuk baris ${seen.get(institutionId)}`);
    else seen.set(institutionId, line);
  }
  return problems;
}

/** Peringkat kompetisi (1, 1, 3) per kelompok, skor tertinggi = 1. */
export function rankBy<T>(items: T[], score: (t: T) => number, group: (t: T) => string = () => ""): Map<T, number> {
  const ranks = new Map<T, number>();
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(group(item), [...(groups.get(group(item)) ?? []), item]);
  for (const list of groups.values()) {
    const sorted = [...list].sort((a, b) => score(b) - score(a));
    sorted.forEach((item, i) => ranks.set(item, i > 0 && score(item) === score(sorted[i - 1]) ? ranks.get(sorted[i - 1])! : i + 1));
  }
  return ranks;
}

export function pickCategory<T extends { minScore: number; maxScore: number }>(categories: T[], score: number): T | null {
  return categories.find((c) => score >= c.minScore && score <= c.maxScore) ?? null;
}
