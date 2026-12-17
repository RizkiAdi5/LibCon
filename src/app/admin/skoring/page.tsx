import { prisma } from "@/lib/db/client";
import { requireRole } from "@/lib/auth/guard";
import { formatWib } from "@/lib/date";
import { loadReportRows } from "@/lib/reportData";
import { scoresPublished } from "@/lib/submissionReview";
import { PUSAT_COLUMNS, SCORE_PARTS } from "@/lib/staticScore";
import { currentScorePeriod } from "@/lib/scoringData";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { FlashMessage } from "@/components/flash-message";
import { ConfirmAction } from "@/components/confirm-action";
import { publishScoresAction, unpublishScoresAction } from "./actions";
import { ImportScoresForm } from "./import-form";

const fmt2 = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmt3 = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const pill = "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium";

/**
 * Skor = nilai dari penilaian pusat (format IPLM), diimpor dari Excel; setelah tersimpan tidak bisa diubah.
 * Tidak ada rumus di LibCon; kategori dari nilai kelulusan periode, peringkat diurutkan otomatis.
 */
export default async function SkoringPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const sp = await searchParams;
  const period = await currentScorePeriod();

  if (!period) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">Skoring</h1>
        <div className="box text-muted-foreground max-w-5xl text-sm">Belum ada periode.</div>
      </div>
    );
  }

  const [rows, runs, institutions] = await Promise.all([
    loadReportRows([period.id]),
    prisma.scoreRun.findMany({ where: { scheme: { periodId: period.id } }, include: { triggeredBy: true }, orderBy: { createdAt: "desc" }, take: 20 }),
    prisma.institution.findMany({ where: { deletedAt: null }, select: { id: true, libraryName: true, institutionName: true, npsn: true }, orderBy: { libraryName: "asc" } }),
  ]);
  // label datalist harus unik supaya teks pilihan bisa dipetakan kembali ke id
  const seen = new Set<string>();
  // lembaga yang sudah punya nilai pusat tidak bisa dipilih lagi (nilai pusat tidak bisa diubah)
  const scoredIds = new Set(rows.filter((r) => r.score?.source).map((r) => r.institutionId));
  const options = institutions.filter((i) => !scoredIds.has(i.id)).map((i) => {
    let label = `${i.institutionName}${i.libraryName !== i.institutionName ? ` — ${i.libraryName}` : ""}${i.npsn ? ` (NPSN ${i.npsn})` : ""}`;
    if (seen.has(label)) label = `${label} #${i.id.slice(0, 8)}`;
    seen.add(label);
    return { id: i.id, label };
  });
  const scored = rows.filter((r) => r.score).sort((a, b) => (a.score!.rankOverall ?? 0) - (b.score!.rankOverall ?? 0));
  const published = scoresPublished(period);
  const superAdmin = user.role === "SUPER_ADMIN";

  return (
    <div className="max-w-6xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Skoring</h1>
        <p className="text-muted-foreground text-sm">
          Nilai diambil dari hasil penilaian pusat (format IPLM) lewat impor Excel dan tidak bisa diubah; lulus/tidak ditentukan Indeks Dasar terhadap nilai kelulusan periode ({fmt2.format(Number(period.passingScore))}).
        </p>
      </div>
      <FlashMessage ok={sp.ok} error={sp.error} />

      <p className="text-sm">
        Data dicatat pada periode <span className="font-medium">{period.name}</span> (penanda waktu input).
      </p>

      <section className="box">
        <div className="space-y-2">
          <h2 className="font-semibold">Impor data pusat (Excel)</h2>
          <p className="text-muted-foreground text-sm">
            File harus persis format penilaian pusat ({PUSAT_COLUMNS.length} kolom, mulai kolom No). Satu baris yang salah membuat seluruh impor gagal. Setelah file lolos pemeriksaan, cocokkan setiap baris dengan lembaga di LibCon sebelum disimpan. Nilai yang sudah tersimpan tidak bisa diubah.
          </p>
          <a href="/admin/skoring/template" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Unduh template pusat
          </a>
          <ImportScoresForm institutions={options} />
        </div>
</section>

      {superAdmin && (
        <section className="box flex flex-wrap items-start gap-3">
          <p className="text-sm">
            Publikasi:{" "}
            {published ? <span className="text-green-700">dipublikasikan {formatWib(period.scoresPublishedAt!)}</span> : <span>belum dipublikasikan</span>}
          </p>
          {scored.length > 0 && !published && (
            <ConfirmAction
              action={publishScoresAction}
              fields={{ periodId: period.id }}
              label="Publikasikan skor"
              confirmLabel="Ya, publikasikan"
              impact={`Skor ${scored.length} lembaga tampil di portal peserta dan email pemberitahuan dikirim ke semua akun lembaga itu.`}
            />
          )}
          {published && (
            <details>
              <summary className="text-destructive cursor-pointer text-sm underline">Tarik publikasi</summary>
              <form action={unpublishScoresAction} className="border-destructive/50 mt-2 w-80 space-y-2 rounded-md border p-3">
                <input type="hidden" name="periodId" value={period.id} />
                <Label htmlFor="reason">Alasan penarikan</Label>
                <textarea id="reason" name="reason" required className="min-h-12 w-full rounded-md border p-2 text-sm" />
                <Button type="submit" variant="destructive" size="sm">
                  Tarik publikasi
                </Button>
              </form>
            </details>
          )}
        </section>
      )}

      <section className="box space-y-2">
        <h2 className="font-semibold">Nilai yang berlaku ({scored.length})</h2>
        {scored.length === 0 ? (
          <p className="text-muted-foreground text-sm">Belum ada nilai untuk periode ini.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="official-scores">
              <thead>
                <tr>
                  <th>Peringkat</th>
                  <th>Lembaga</th>
                  {SCORE_PARTS.map((p) => (
                    <th key={p.code}>{p.name}</th>
                  ))}
                  <th>Indeks Dasar</th>
                  <th>Indeks Final</th>
                  <th>Kategori</th>
                  <th>Per jenis</th>
                  <th>Per kecamatan</th>
                </tr>
              </thead>
              <tbody>
                {scored.map((r) => {
                  const s = r.score!;
                  return (
                    <tr key={r.institutionId}>
                      <td>{s.rankOverall}</td>
                      <td>
                        {r.libraryName}
                        <span className="text-muted-foreground block text-xs">{r.npp || r.npsn}</span>
                      </td>
                      {SCORE_PARTS.map((p) => (
                        <td key={p.code} className="tabular-nums">
                          {s.nodes[p.code] === undefined ? "–" : fmt3.format(s.nodes[p.code])}
                        </td>
                      ))}
                      <td className="font-medium tabular-nums">{fmt2.format(s.indexScore)}</td>
                      <td className="tabular-nums">{s.finalScore == null ? "–" : fmt2.format(s.finalScore)}</td>
                      <td>
                        {s.categoryName && (
                          <span className={pill} style={{ background: s.categoryColor ?? "#64748b", color: "white" }}>
                            {s.categoryName}
                          </span>
                        )}
                      </td>
                      <td>
                        {s.rankInType} ({r.typeCode})
                      </td>
                      <td>
                        {s.rankInDistrict} ({r.districtName})
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="box space-y-2">
        <h2 className="font-semibold">Riwayat impor</h2>
        {runs.length === 0 && <p className="text-muted-foreground text-sm">Belum ada.</p>}
        <ul className="divide-y text-sm [&>li]:py-1.5">
          {runs.map((r) => (
            <li key={r.id}>
              {formatWib(r.createdAt)} · {r.submissionCount} lembaga · oleh {r.triggeredBy.fullName}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
