import { describe, expect, it } from "vitest";
import {
  checkPusatHeader,
  duplicateAssignments,
  parsePusatRow,
  parseScoreNumber,
  parseStaticScore,
  pickCategory,
  PUSAT_COLUMNS,
  rankBy,
  suggestInstitution,
  type PusatRow,
} from "@/lib/staticScore";

// baris contoh `docs/data-contoh-iplm.xlsx`
const ROW = {
  sub_koleksi: 0.613,
  sub_sdm: 0.872,
  sub_pelayanan: 0.663,
  sub_pengelolaan: 0.71,
  dim_kepatuhan: 0.742,
  dim_kinerja: 0.686,
  Indeks_Dasar_0_100: 70.3,
  Indeks_Final_0_100: 34.85,
};

describe("parseScoreNumber", () => {
  it("angka, teks koma/titik, sel rumus, kosong", () => {
    expect(parseScoreNumber(0.5)).toBe(0.5);
    expect(parseScoreNumber("0,613")).toBe(0.613);
    expect(parseScoreNumber("70.3")).toBe(70.3);
    expect(parseScoreNumber("1.234,5")).toBe(1234.5);
    expect(parseScoreNumber({ result: 12 })).toBe(12);
    expect(parseScoreNumber("")).toBeNull();
    expect(parseScoreNumber(null)).toBeNull();
    expect(parseScoreNumber("abc")).toBeNaN();
  });
});

describe("parseStaticScore", () => {
  it("baris lengkap → skor", () => {
    expect(parseStaticScore(ROW)).toEqual({
      parts: { sub_koleksi: 0.613, sub_sdm: 0.872, sub_pelayanan: 0.663, sub_pengelolaan: 0.71, dim_kepatuhan: 0.742, dim_kinerja: 0.686 },
      indexScore: 70.3,
      finalScore: 34.85,
    });
  });
  it("semua kosong → null (dilewati); Indeks Final boleh kosong", () => {
    expect(parseStaticScore({ npp: "1" })).toBeNull();
    expect(parseStaticScore({ ...ROW, Indeks_Final_0_100: "" })).toMatchObject({ finalScore: null });
    expect(parseStaticScore({ ...ROW, Indeks_Final_0_100: 101 })).toBe("Indeks Final harus 0–100");
  });
  it("wajib, bukan angka, di luar rentang", () => {
    expect(parseStaticScore({ ...ROW, sub_sdm: "" })).toBe("SDM wajib diisi");
    expect(parseStaticScore({ ...ROW, dim_kinerja: "x" })).toBe("Kinerja bukan angka");
    expect(parseStaticScore({ ...ROW, sub_koleksi: 1.2 })).toBe("Koleksi harus 0–1");
    expect(parseStaticScore({ ...ROW, Indeks_Dasar_0_100: 101 })).toBe("Indeks Dasar harus 0–100");
  });
});

describe("checkPusatHeader", () => {
  it("header persis template pusat lolos; kolom kosong di ujung diabaikan", () => {
    expect(PUSAT_COLUMNS).toHaveLength(58);
    expect(checkPusatHeader([...PUSAT_COLUMNS, "", ""])).toBeNull();
  });
  it("kolom kurang / salah nama / salah urutan → gagal", () => {
    expect(checkPusatHeader(PUSAT_COLUMNS.slice(1))).toBe("Jumlah kolom 57, template pusat 58 kolom");
    const swapped = [...PUSAT_COLUMNS];
    [swapped[7], swapped[8]] = [swapped[8], swapped[7]];
    expect(checkPusatHeader(swapped)).toBe('Kolom ke-8 harus "sub_koleksi", di file "sub_sdm"');
  });
});

describe("parsePusatRow", () => {
  const base = { No: 1, nm_perpustakaan: "BIGAL", nm_instansi_lembaga: "SD NEGERI 8 PONTIANAK BARAT", npsn: 61717411, npp: 0, j_siswa: 659, data_dukung: " https://drive.google.com/x\n", ...ROW };
  it("baris lengkap → semua kolom bersih + skor", () => {
    const r = parsePusatRow(base);
    expect(Array.isArray(r) || r === null).toBe(false);
    const ok = r as { row: PusatRow; score: { indexScore: number } };
    expect(ok.row.data_dukung).toBe("https://drive.google.com/x");
    expect(ok.row.j_siswa).toBe(659);
    expect((parsePusatRow({ ...base, sub_sdm: "0,5" }) as { row: PusatRow }).row.sub_sdm).toBe(0.5);
    expect(ok.row.j_karyawan).toBeNull();
    expect(ok.score.indexScore).toBe(70.3);
  });
  it("baris kosong → null", () => {
    expect(parsePusatRow({ No: null, nm_perpustakaan: "  " })).toBeNull();
  });
  it("semua kesalahan dikumpulkan", () => {
    expect(parsePusatRow({ ...base, nm_perpustakaan: null, nm_instansi_lembaga: "", npsn: "3010-x", j_siswa: -1, sub_sdm: 2 })).toEqual([
      "nm_instansi_lembaga dan nm_perpustakaan kosong",
      "npsn harus angka",
      "j_siswa harus angka ≥ 0",
      "SDM harus 0–1",
    ]);
    expect(parsePusatRow({ No: 5, nm_perpustakaan: "X" })).toEqual(["nilai skor (sub_*, dim_*, Indeks_Dasar_0_100) kosong"]);
  });
});

describe("suggestInstitution", () => {
  const institutions = [
    { id: "a", npsn: "30105249", institutionName: "SMP Negeri 1", libraryName: "Perpus A" },
    { id: "b", npsn: null, institutionName: "SD  Negeri 8 Pontianak Barat", libraryName: "Bigal" },
    { id: "c", npsn: null, institutionName: "TBM Kembar", libraryName: "TBM Kembar" },
    { id: "d", npsn: null, institutionName: "TBM Kembar", libraryName: "TBM Kembar" },
  ];
  const row = (v: Partial<PusatRow>) => ({ npsn: null, nm_instansi_lembaga: null, nm_perpustakaan: null, ...v }) as PusatRow;
  it("NPSN dulu, lalu nama (spasi/huruf besar diabaikan); NPSN 0 diabaikan", () => {
    expect(suggestInstitution(row({ npsn: 30105249, nm_instansi_lembaga: "lain" }), institutions)).toBe("a");
    expect(suggestInstitution(row({ npsn: 0, nm_instansi_lembaga: "SD NEGERI 8 PONTIANAK BARAT" }), institutions)).toBe("b");
    expect(suggestInstitution(row({ nm_perpustakaan: "bigal" }), institutions)).toBe("b");
  });
  it("tidak ada / lebih dari satu kandidat → null (admin memilih)", () => {
    expect(suggestInstitution(row({ nm_instansi_lembaga: "SD Lain" }), institutions)).toBeNull();
    expect(suggestInstitution(row({ nm_instansi_lembaga: "TBM KEMBAR" }), institutions)).toBeNull();
  });
});

describe("duplicateAssignments", () => {
  it("lembaga yang sama dipilih dua kali → pesan", () => {
    expect(duplicateAssignments([{ line: 2, institutionId: "a" }, { line: 3, institutionId: "b" }, { line: 7, institutionId: "a" }])).toEqual([
      "Baris 7: lembaga yang sama sudah dipilih untuk baris 2",
    ]);
  });
});

describe("rankBy & pickCategory", () => {
  it("peringkat kompetisi 1,1,3 per kelompok", () => {
    const items = [
      { s: 80, g: "x" },
      { s: 90, g: "x" },
      { s: 90, g: "x" },
      { s: 10, g: "y" },
    ];
    const r = rankBy(items, (i) => i.s, (i) => i.g);
    expect(items.map((i) => r.get(i))).toEqual([3, 1, 1, 1]);
  });
  it("kategori sesuai rentang", () => {
    const cats = [
      { name: "Lolos", minScore: 70, maxScore: 100 },
      { name: "Belum", minScore: 0, maxScore: 69.99 },
    ];
    expect(pickCategory(cats, 70)?.name).toBe("Lolos");
    expect(pickCategory(cats, 69.5)?.name).toBe("Belum");
  });
});
