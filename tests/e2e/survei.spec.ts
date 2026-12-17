import "dotenv/config"; // CRON_SECRET untuk memanggil endpoint cron
import { test, expect, type Browser, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import { IPLM_COLUMNS } from "../../src/lib/report";
import { PUSAT_COLUMNS } from "../../src/lib/staticScore";

const TEST_PASSWORD = "KataSandiKuat!2026";

// state global (satu periode OPEN) — urut dalam file, dan project global-survei berjalan setelah global-periode
test.describe.configure({ mode: "serial", timeout: 150_000 });

async function fixture(page: Page, data: Record<string, unknown>) {
  return (await page.request.post("/api/test/fixtures", { data })).json();
}

async function login(page: Page, username: string) {
  await page.goto("/login");
  await page.getByLabel("NPP atau email").fill(username);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).toHaveURL(/\/portal\/beranda/);
}

async function freshPage(browser: Browser) {
  return (await browser.newContext()).newPage();
}

/** Jalankan aksi lalu tunggu autosave BARU selesai (bukan status "Tersimpan" lama yang sudah tampil). */
async function savedAfter(page: Page, act: () => Promise<void>) {
  const status = page.getByTestId("save-status");
  const before = await status.getAttribute("data-saved-at");
  await act();
  await expect.poll(() => status.getAttribute("data-saved-at")).not.toBe(before);
  await expect(status).toContainText("Tersimpan pukul");
}

/** Isi lalu tinggalkan isian (blur) supaya autosave & cek Blokir berjalan (FR-07.04, FR-07.06). */
async function answer(page: Page, label: string, value: string) {
  const input = page.getByLabel(label, { exact: true });
  await input.fill(value);
  await input.blur();
}

test("peserta: autosave, cek Blokir, ringkasan, kirim, terkunci, flag tahun lalu [FR-07.01-07.09, AC M07, AC M08]", async ({ page, browser }) => {
  const setup = await fixture(page, { action: "setup-open-survey", password: TEST_PASSWORD });
  expect(setup.error).toBeUndefined();
  const { username, periodName } = setup;

  // FR-07.01: beranda
  await login(page, username);
  await expect(page.getByText(periodName)).toBeVisible();
  await expect(page.getByText("Status: Belum Mengisi")).toBeVisible();
  await page.getByRole("link", { name: "Mulai mengisi" }).click();
  await page.waitForLoadState("networkidle"); // input terkontrol: mengetik sebelum hidrasi bisa ter-reset React

  // FR-07.03: soal khusus TBM tidak tampil untuk SD
  await expect(page.getByTestId("question-j_siswa")).toBeVisible();
  await expect(page.getByTestId("question-j_anggota_tbm")).toHaveCount(0);

  // FR-07.06: Blokir tampil setelah isian ditinggalkan (AC M06: judul 3.914, eksemplar 3.000)
  await savedAfter(page, async () => {
    await answer(page, "Jumlah judul *", "3914");
    await answer(page, "Jumlah eksemplar", "3000");
  });
  await expect(page.getByTestId("question-j_eksemplar")).toContainText("Harus diperbaiki: Eksemplar harus ≥ judul");
  // FR-07.07: format ribuan Indonesia setelah ditinggalkan
  await expect(page.getByLabel("Jumlah judul *", { exact: true })).toHaveValue("3.914");

  // AC M07: tutup browser lalu login lagi → jawaban tetap ada
  const again = await freshPage(browser);
  await login(again, username);
  await again.goto("/portal/survei");
  await expect(again.getByLabel("Jumlah judul *", { exact: true })).toHaveValue("3.914");
  await expect(again.getByLabel("Jumlah eksemplar", { exact: true })).toHaveValue("3.000");
  await expect(again.getByTestId("survey-progress")).toContainText("2 dari 3 soal");

  // AC M07: masih ada Blokir → Kirim nonaktif dan menunjuk soal yang salah (FR-07.08)
  await page.goto("/portal/survei/ringkasan");
  const issues = page.getByTestId("blocking-issues");
  await expect(issues).toContainText("Jumlah eksemplar: Eksemplar harus ≥ judul");
  await expect(issues).toContainText("Jumlah siswa: Wajib diisi");
  await expect(issues).toContainText("Bagian Koleksi: link bukti dukung wajib diisi");
  await expect(page.getByRole("button", { name: "Kirim survei" })).toBeDisabled();

  // perbaiki: eksemplar 8.000 (naik dari 2.292 tahun lalu → Flag, tidak memblokir)
  await issues.getByRole("link", { name: "Jumlah eksemplar" }).click();
  await page.waitForLoadState("networkidle");
  await savedAfter(page, async () => {
    await answer(page, "Jumlah eksemplar", "8000");
    await answer(page, "Jumlah siswa *", "120");
    await answer(page, "Link bukti dukung bagian Koleksi *", "https://drive.google.com/drive/folders/uji");
  });
  // FR-07.06: Flag tidak ditampilkan ke peserta sebelum kirim
  await expect(page.getByText("Naik/turun > 50% dari tahun lalu")).toHaveCount(0);

  // FR-07.09: kirim dengan konfirmasi + nama pengisi
  await page.goto("/portal/survei/ringkasan");
  await expect(page.getByTestId("blocking-issues")).toHaveCount(0);
  await expect(page.getByText("8.000")).toBeVisible();
  await page.getByLabel(/Saya menyatakan data yang diisi sudah benar/).check();
  await page.getByLabel("Nama pengisi").fill("Budi Santoso");
  await page.getByRole("button", { name: "Kirim survei" }).click();
  await expect(page.locator('p[role="status"]')).toContainText("Survei berhasil dikirim");

  // BR-10: terkunci setelah kirim
  await page.goto("/portal/survei");
  await expect(page.getByText("Survei sudah dikirim — jawaban terkunci")).toBeVisible();
  await expect(page.getByLabel("Jumlah judul *", { exact: true })).toBeDisabled();
  await page.goto("/portal/beranda");
  await expect(page.getByText("Status: Terkirim")).toBeVisible();

  // FR-08.01 + AC M08: flag tercatat; snapshot; jawaban terkunci; riwayat per akun (FR-05.07); tanda terima (FR-07.10)
  const state = await fixture(page, { action: "submission-state", username });
  expect(state.status).toBe("SUBMITTED");
  expect(state.openFlagCount).toBe(1);
  expect(state.flags).toEqual(["Naik/turun > 50% dari tahun lalu"]);
  expect(state.snapshots).toBe(1);
  expect(state.allLocked).toBe(true);
  expect(state.historyByUser).toBe(true);
  expect(state.receipts).toBe(1);
});

test("periode ditutup & tidak diperpanjang → isian bisa dilihat tapi tidak bisa diubah [FR-07.02, AC M07]", async ({ page }) => {
  const { username, periodName } = await fixture(page, { action: "setup-open-survey", password: TEST_PASSWORD });
  await login(page, username);
  await page.goto("/portal/survei");
  await page.waitForLoadState("networkidle");
  await savedAfter(page, () => answer(page, "Jumlah judul *", "10"));

  await fixture(page, { action: "expire-period", name: periodName, includeExtensions: true });
  await page.reload();
  await expect(page.getByText("Periode pengisian sudah ditutup")).toBeVisible();
  await expect(page.getByLabel("Jumlah judul *", { exact: true })).toHaveValue("10");
  await expect(page.getByLabel("Jumlah judul *", { exact: true })).toBeDisabled();
  await expect(page.getByRole("link", { name: "Lihat ringkasan & kirim" })).toHaveCount(0);

  // BR-12: cron menandai draf yang lewat tenggat sebagai Tidak Mengisi
  const cron = await page.request.get("/api/cron/period-status", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
  expect(cron.ok()).toBe(true);
  expect((await fixture(page, { action: "submission-state", username })).status).toBe("NOT_SUBMITTED");

  // bersihkan: arsipkan periode uji supaya tidak menahan slot OPEN
  await fixture(page, { action: "close-e2e-periods" });
});

async function loginAdmin(page: Page) {
  const { username } = await fixture(page, { action: "create-active-admin", role: "ADMIN", password: TEST_PASSWORD });
  await page.goto("/login");
  await page.getByLabel("NPP atau email").fill(username);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/);
}

async function submitSurvey(page: Page, name: string) {
  await page.goto("/portal/survei/ringkasan");
  await expect(page.getByTestId("blocking-issues")).toHaveCount(0);
  await page.getByLabel(/Saya menyatakan data yang diisi sudah benar/).check();
  await page.getByLabel("Nama pengisi").fill(name);
  await page.getByRole("button", { name: "Kirim survei" }).click();
  await expect(page.locator('p[role="status"]')).toContainText("Survei berhasil dikirim");
}

test("admin: flag ikon merah → minta revisi 2 soal → peserta revisi & kirim ulang → bandingkan versi → terima flag → verifikasi [FR-08.02-08.11, AC M08]", async ({ page, browser }) => {
  const { username } = await fixture(page, { action: "setup-open-survey", password: TEST_PASSWORD });
  await login(page, username);
  await page.goto("/portal/survei");
  await page.waitForLoadState("networkidle");
  await savedAfter(page, async () => {
    await answer(page, "Jumlah judul *", "3914");
    await answer(page, "Jumlah eksemplar", "8000"); // naik > 50% dari 2.292 → Flag
    await answer(page, "Jumlah siswa *", "120");
    await answer(page, "Link bukti dukung bagian Koleksi *", "https://drive.google.com/drive/folders/uji");
  });
  await submitSurvey(page, "Budi");

  // FR-08.02 + AC M08: kiriman dengan 1 flag dan ikon merah di daftar admin
  const admin = await freshPage(browser);
  await loginAdmin(admin);
  await admin.goto(`/admin/verifikasi?q=${username}`);
  const row = admin.getByRole("row", { name: /Perpus Survei/ });
  await expect(row.getByTestId("flag-count")).toContainText("1 flag");
  await row.getByRole("link").click();
  await expect(admin.getByTestId("review-j_eksemplar")).toContainText("Naik/turun > 50% dari tahun lalu");

  // FR-08.05: buka revisi untuk 2 soal dengan catatan
  await admin.getByText("Minta revisi", { exact: true }).click();
  await admin.getByLabel("Buka revisi Jumlah judul").check();
  await admin.getByLabel("Buka revisi Jumlah eksemplar").check();
  await admin.getByLabel("Catatan revisi Jumlah eksemplar").fill("Cek ulang buku induk");
  await admin.getByLabel("Catatan umum").fill("Mohon dicek kembali data koleksi");
  await admin.getByRole("button", { name: "Buka revisi & kirim email" }).click();
  await expect(admin.locator('p[role="status"]')).toContainText("Revisi dibuka untuk 2 soal");

  // AC M08: beranda banner revisi, 2 soal bisa diedit dengan catatan, soal lain terkunci
  await page.goto("/portal/beranda");
  await expect(page.getByTestId("revision-banner")).toContainText("Perlu revisi: 2 soal");
  await expect(page.getByTestId("revision-banner")).toContainText("Mohon dicek kembali data koleksi");
  await page.getByRole("link", { name: "Perbaiki soal revisi" }).click();
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("revision-note-j_eksemplar")).toContainText("Cek ulang buku induk");
  await expect(page.getByLabel("Jumlah siswa *", { exact: true })).toBeDisabled();
  await expect(page.getByTestId("question-j_siswa")).toContainText("Tidak perlu diubah");
  await savedAfter(page, async () => {
    await answer(page, "Jumlah judul *", "3500");
    await answer(page, "Jumlah eksemplar", "4000");
  });
  await submitSurvey(page, "Budi");

  // FR-08.10 + AC M08: versi 1 dan 2 berdampingan, nilai yang berubah disorot
  await admin.reload();
  const compare = admin.getByTestId("version-compare");
  await expect(compare.locator('tr[data-changed="true"]')).toHaveCount(2);
  await expect(compare.getByRole("row", { name: /Jumlah eksemplar/ })).toContainText("8.000");
  await expect(compare.getByRole("row", { name: /Jumlah eksemplar/ })).toContainText("4.000");
  await expect(compare.getByRole("row", { name: /Jumlah siswa/ })).toHaveAttribute("data-changed", "false");

  // FR-08.04: terima flag putaran baru dengan catatan; FR-08.11: verifikasi
  const flagRow = admin.getByTestId("review-j_eksemplar");
  await flagRow.getByLabel(/Catatan terima flag/).first().fill("Ada hibah buku tahun ini");
  await flagRow.getByRole("button", { name: "Terima" }).first().click();
  await expect(admin.locator('p[role="status"]')).toContainText("Flag ditandai Diterima");
  await admin.getByTitle("Verifikasi kiriman", { exact: true }).click();
  await admin.getByRole("button", { name: "Ya, verifikasi" }).click();
  await expect(admin.locator('p[role="status"]')).toContainText("Terverifikasi");

  const state = await fixture(page, { action: "submission-state", username });
  expect(state.status).toBe("VERIFIED");
  expect(state.openFlagCount).toBe(0);
  expect(state.snapshots).toBe(2);

  await fixture(page, { action: "close-e2e-periods" });
});

async function loginSuperAdmin(page: Page) {
  const { username } = await fixture(page, { action: "create-active-admin", role: "SUPER_ADMIN", password: TEST_PASSWORD });
  await page.goto("/login");
  await page.getByLabel("NPP atau email").fill(username);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard/);
}

async function fillAndSubmit(page: Page, v: { judul: string; eksemplar: string; siswa: string }) {
  await page.goto("/portal/survei");
  await page.waitForLoadState("networkidle");
  await savedAfter(page, async () => {
    await answer(page, "Jumlah judul *", v.judul);
    await answer(page, "Jumlah eksemplar", v.eksemplar);
    await answer(page, "Jumlah siswa *", v.siswa);
    await answer(page, "Link bukti dukung bagian Koleksi *", "https://drive.google.com/drive/folders/uji");
  });
  await submitSurvey(page, "Pengisi");
}

const flash = (page: Page) => page.locator('p[role="status"]');

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** File format pusat: header dari template yang diunduh + baris data (kolom lain kosong). */
async function pusatFile(header: string[], rows: Record<string, string | number>[]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  ws.addRow(header);
  rows.forEach((r, i) => ws.addRow(header.map((c) => (c === "No" ? i + 1 : r[c] ?? null))));
  return { name: "data-pusat.xlsx", mimeType: XLSX_MIME, buffer: Buffer.from(await wb.xlsx.writeBuffer()) };
}

async function checkFile(admin: Page, file: Awaited<ReturnType<typeof pusatFile>>) {
  await admin.waitForLoadState("networkidle");
  await admin.getByLabel("File data pusat (.xlsx)").setInputFiles(file);
  await admin.getByRole("button", { name: "Periksa file" }).click();
}

const IPLM_VALUES = { sub_koleksi: 0.613, sub_sdm: 0.872, sub_pelayanan: 0.663, sub_pengelolaan: 0.71, dim_kepatuhan: 0.742, dim_kinerja: 0.686 };

test("skoring statis: template pusat → impor (baris salah = gagal semua) → tinjau & cocokkan lembaga → simpan → tidak bisa diubah → publikasi [FR-09.08, FR-09.11]", async ({ page, browser }) => {
  const { username: a } = await fixture(page, { action: "setup-open-survey", password: TEST_PASSWORD });
  await login(page, a);
  await fillAndSubmit(page, { judul: "3914", eksemplar: "8000", siswa: "120" });
  const other = await freshPage(browser);
  const { username: b } = await fixture(other, { action: "create-active-participant", password: TEST_PASSWORD });
  await login(other, b);
  await fillAndSubmit(other, { judul: "1000", eksemplar: "2000", siswa: "400" });
  const nameA = `SD Survei ${a.slice(1)}`;
  const nameB = `SD E2E ${b.slice(4)}`;

  const admin = await freshPage(browser);
  await loginSuperAdmin(admin);
  await admin.goto("/admin/skoring");
  await expect(admin.getByRole("heading", { name: "Nilai yang berlaku (0)" })).toBeVisible();

  // template = header persis file pusat (58 kolom), tidak bergantung periode
  const [download] = await Promise.all([admin.waitForEvent("download"), admin.getByRole("link", { name: "Unduh template pusat" }).click()]);
  const template = new ExcelJS.Workbook();
  await template.xlsx.readFile((await download.path())!);
  const header = (template.worksheets[0].getRow(1).values as unknown[]).slice(1).map(String);
  expect(header).toEqual([...PUSAT_COLUMNS]);
  expect(template.worksheets[0].rowCount).toBe(1);

  const rowOf = (name: string, extra: Record<string, string | number>) => ({ nm_instansi_lembaga: name, nm_perpustakaan: `Perpus ${name}`, npp: 61710313, npsn: 0, j_siswa: 120, j_karyawan: 7, data_dukung: "https://drive.google.com/x", ...IPLM_VALUES, ...extra });

  // header salah → gagal
  await checkFile(admin, await pusatFile(header.slice(1), [rowOf(nameA, { Indeks_Dasar_0_100: 85 })]));
  await expect(admin.getByTestId("import-problems")).toContainText("Header tidak sesuai template pusat: Jumlah kolom 57");

  // satu baris salah → seluruh impor gagal, tidak ada tinjauan
  await checkFile(admin, await pusatFile(header, [rowOf(nameA, { Indeks_Dasar_0_100: 85 }), rowOf(nameB, { sub_sdm: 2, Indeks_Dasar_0_100: 40 })]));
  await expect(admin.getByTestId("import-problems")).toContainText("Baris 3: SDM harus 0–1");
  await expect(admin.getByTestId("import-review")).toHaveCount(0);

  // file benar → tinjau: A & B diusulkan dari nama, baris tak dikenal wajib dipilih/dilewati
  await checkFile(
    admin,
    await pusatFile(header, [
      rowOf(nameA, { Indeks_Dasar_0_100: 85, Indeks_Final_0_100: 34.85 }),
      rowOf(nameB, { sub_sdm: "0,5", Indeks_Dasar_0_100: 40 }),
      rowOf("Sekolah Tidak Ada Di LibCon", { Indeks_Dasar_0_100: 50 }),
    ]),
  );
  const review = admin.getByTestId("import-review");
  await expect(review.getByLabel("Lembaga LibCon untuk baris 2")).toHaveValue(new RegExp(nameA));
  await expect(review.getByLabel("Lembaga LibCon untuk baris 3")).toHaveValue(new RegExp(nameB));
  await expect(review.getByLabel("Lembaga LibCon untuk baris 4")).toHaveValue("");
  await expect(admin.getByRole("button", { name: "Simpan data pusat" })).toBeDisabled();
  await review.getByLabel("Lembaga LibCon untuk baris 4").fill("— Lewati baris ini —");
  await admin.getByRole("button", { name: "Simpan data pusat" }).click();
  await expect(flash(admin)).toContainText("2 baris data pusat disimpan. 1 baris dilewati.");
  await admin.reload();
  const scores = admin.getByTestId("official-scores");
  const rowA = scores.locator("tr", { hasText: "Perpus Survei" });
  const rowB = scores.locator("tr", { hasText: "Perpus E2E" });
  await expect(rowA).toContainText("85,00");
  await expect(rowA).toContainText("34,85"); // Indeks Final ditampilkan
  await expect(rowA).toContainText("Lolos Nasional");
  await expect(rowB).toContainText("40,00");
  await expect(rowB).toContainText("Belum Lolos");
  await expect(rowB.getByRole("cell").first()).toHaveText("2");

  // nilai pusat final: tidak ada ubah manual, impor ulang lembaga yang sama ditolak
  await expect(scores.getByRole("link", { name: "Ubah nilai" })).toHaveCount(0);
  await checkFile(admin, await pusatFile(header, [rowOf(nameA, { Indeks_Dasar_0_100: 10 })]));
  await expect(review.getByLabel("Lembaga LibCon untuk baris 2")).toHaveValue("— Lewati baris ini —");
  await expect(review).toContainText("sudah punya nilai pusat (tidak bisa diubah)");
  await admin.reload();
  await expect(rowA).toContainText("85,00");

  // FR-12.01: sebelum publikasi peserta hanya melihat "sedang diproses"
  await page.goto("/portal/skor-saya");
  await expect(page.getByTestId("score-pending")).toBeVisible();
  await expect(page.getByTestId("my-index")).toHaveCount(0);

  // FR-09.11: publikasi
  await admin.waitForLoadState("networkidle");
  await admin.getByTitle("Publikasikan skor", { exact: true }).click();
  await admin.getByRole("button", { name: "Ya, publikasikan" }).click();
  await expect(flash(admin)).toContainText("dipublikasikan ke 2 lembaga");

  // M11: AC filter "jenis SD dan skor ≥ 70" → hanya kiriman SD dengan skor ≥ 70 (default periode = periode OPEN uji)
  await admin.goto("/admin/report");
  await admin.waitForLoadState("networkidle");
  const ranking = admin.getByTestId("ranking");
  await expect(ranking.getByRole("row", { name: /Perpus E2E/ })).toBeVisible();
  await admin.getByLabel("Sekolah Dasar").check();
  await expect(admin).toHaveURL(/jenis=/);
  await admin.waitForLoadState("networkidle"); // auto-submit filter butuh hidrasi halaman baru
  await admin.getByLabel("Rentang skor").selectOption("lolos");
  await expect(admin).toHaveURL(/skor=lolos/);
  await expect(ranking.getByRole("row", { name: /Perpus Survei/ })).toContainText("85,00");
  await expect(ranking.getByRole("row", { name: /Perpus E2E/ })).toHaveCount(0);

  // FR-11.05 + AC M11: Excel kolom & urutan IPLM; FR-11.07 ekspor tercatat dengan jumlah baris
  const [xlsx] = await Promise.all([admin.waitForEvent("download"), admin.getByRole("link", { name: "Ekspor Excel (format IPLM)" }).click()]);
  const iplmWb = new ExcelJS.Workbook();
  await iplmWb.xlsx.readFile((await xlsx.path())!);
  const iplm = iplmWb.getWorksheet("Data")!;
  expect((iplm.getRow(1).values as unknown[]).slice(1)).toEqual([...IPLM_COLUMNS]);
  expect(iplm.rowCount).toBe(2);
  expect(iplm.getRow(2).getCell(IPLM_COLUMNS.indexOf("nm_perpustakaan") + 1).value).toMatch(/Perpus Survei/);
  expect(iplm.getRow(2).getCell(IPLM_COLUMNS.indexOf("sub_koleksi") + 1).value).toBe(0.613);
  expect(iplm.getRow(2).getCell(IPLM_COLUMNS.indexOf("Indeks_Final_0_100") + 1).value).toBe(34.85);
  expect(iplm.getRow(2).getCell(IPLM_COLUMNS.indexOf("j_judul_koleksi_tercetak") + 1).value ?? null).toBeNull(); // kode soal uji bukan kode IPLM
  expect(iplm.getRow(2).getCell(IPLM_COLUMNS.indexOf("j_karyawan") + 1).value).toBe(7); // dari baris file pusat yang diimpor
  const exportLog = await fixture(page, { action: "latest-activity", activity: "EXPORT_REPORT" });
  expect(exportLog.metadata).toMatchObject({ kind: "excel-iplm", rowCount: 1, filter: { skor: "lolos" } });
  const [zip] = await Promise.all([admin.waitForEvent("download"), admin.getByRole("link", { name: "Rapor semua lembaga (ZIP)" }).click()]);
  expect(zip.suggestedFilename()).toMatch(/\.zip$/);

  // FR-12.02/12.04: setelah publikasi peserta melihat indeks, kategori, rincian & bisa unduh rapor
  await page.goto("/portal/skor-saya");
  await expect(page.getByTestId("my-index")).toHaveText("85,00");
  await expect(page.getByTestId("my-final-index")).toHaveText("34,85");
  await expect(page.getByText("Lolos Nasional").first()).toBeVisible();
  const [rapor] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Unduh rapor PDF" }).click()]);
  expect(rapor.suggestedFilename()).toMatch(/^rapor-.*\.pdf$/);
  expect((await fixture(page, { action: "latest-activity", activity: "DOWNLOAD_RAPOR" })).description).toContain("Unduh rapor");

  await fixture(page, { action: "close-e2e-periods" });
});

test("monitoring: kartu & filter, reminder massal tercatat, cron H-1 hanya Draf & maks sekali sehari, ekspor CSV, timeline [FR-10.01-10.07, AC M10]", async ({ page, browser }) => {
  const { username: a, periodName } = await fixture(page, { action: "setup-open-survey", password: TEST_PASSWORD });
  await login(page, a);
  await page.goto("/portal/survei");
  await page.waitForLoadState("networkidle");
  await savedAfter(page, () => answer(page, "Jumlah judul *", "10")); // A = Draf
  const other = await freshPage(browser);
  const { username: c } = await fixture(other, { action: "create-active-participant", password: TEST_PASSWORD });
  await login(other, c);
  await fillAndSubmit(other, { judul: "1000", eksemplar: "2000", siswa: "400" }); // C = Terkirim

  // FR-10.01: kartu memfilter tabel
  const admin = await freshPage(browser);
  await loginAdmin(admin);
  await admin.goto("/admin/dashboard");
  await admin.getByLabel("Periode").selectOption({ label: periodName });
  await admin.getByRole("button", { name: "Tampilkan" }).click();
  await expect(admin.getByTestId("card-Draf")).toContainText("1");
  await expect(admin.getByTestId("card-Terkirim")).toContainText("1");
  await admin.getByTestId("card-Draf").click();
  await expect(admin).toHaveURL(/status=DRAFT/);
  await expect(admin.getByRole("link", { name: /Perpus Survei/ })).toBeVisible();
  await expect(admin.getByRole("link", { name: /Perpus E2E/ })).toHaveCount(0);
  const periodId = new URL(admin.url()).searchParams.get("periode")!;

  // FR-10.04 + AC M10: kirim reminder ke lembaga terpilih, tercatat di activity_logs dengan jumlah penerima
  await admin.getByLabel(/Pilih Perpus Survei/).check();
  await admin.getByRole("button", { name: "Kirim reminder" }).click();
  await expect(admin.locator('p[role="status"]')).toContainText("Reminder dikirim ke 1 lembaga (1 email)");
  const activity = await fixture(page, { action: "latest-activity", activity: "SEND_BULK_REMINDER" });
  expect(activity.description).toContain("1 penerima");

  // AC M10: cron H-1 → Draf dikirimi, Terkirim tidak; FR-10.06: A sudah dikirimi hari ini → tidak dobel
  const cron = await page.request.get("/api/cron/reminders", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
  expect(cron.status()).toBe(200);
  const countA = await fixture(page, { action: "email-count", username: a, key: "REMINDER_DEADLINE" });
  const countC = await fixture(page, { action: "email-count", username: c, key: "REMINDER_DEADLINE" });
  expect(countA.count).toBe(1);
  expect(countC.count).toBe(0);

  // FR-10.04: ekspor daftar
  const csv = await admin.request.get(`/admin/dashboard/ekspor?periode=${periodId}&status=DRAFT`);
  expect(csv.headers()["content-type"]).toContain("text/csv");
  const text = await csv.text();
  expect(text).toContain("Nama perpustakaan");
  expect(text).toContain("Perpus Survei");
  expect(text).not.toContain("Perpus E2E");

  // FR-10.07: timeline aktivitas lembaga
  await admin.goto(`/admin/peserta/${countA.institutionId}`);
  await expect(admin.getByTestId("timeline")).toContainText("Login");
  await expect(admin.getByTestId("timeline")).toContainText("Email reminder deadline");
  await expect(admin.getByTestId("timeline")).toContainText("Terakhir menyimpan isian");

  await fixture(page, { action: "close-e2e-periods" });
});