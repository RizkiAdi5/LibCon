import Link from "next/link";
import { prisma } from "@/lib/db/client";
import { requireRole } from "@/lib/auth/guard";
import { pickPortalPeriod } from "@/lib/answers";
import { MONITORING_STATUS, type MonitoringStatus } from "@/lib/monitoring";
import { applyReportFilter, filterToQuery, parseReportFilter, type ReportRow } from "@/lib/report";
import { loadReportRows } from "@/lib/reportData";
import { Button, buttonVariants } from "@/components/ui/button";
import { ActionIcon, IconOnly } from "@/components/action-icon";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FlashMessage } from "@/components/flash-message";
import { cn } from "@/lib/utils";
import { deleteFilterAction, saveFilterAction } from "./actions";
import { AutoSubmitForm } from "./auto-submit-form";
import { ReportCharts } from "./charts";

const fmt2 = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmt3 = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const RANK_VIEWS = {
  keseluruhan: "Keseluruhan",
  jenis: "Per jenis",
  kecamatan: "Per kecamatan",
} as const;
type RankView = keyof typeof RANK_VIEWS;
const pill = "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium";
const toggle = buttonVariants({
  variant: "outline",
  size: "sm",
  className: "cursor-pointer list-none",
});
const selectClass = "h-9 w-full rounded-md border px-2 text-sm";

function CheckGroup({
  name,
  legend,
  options,
  selected,
}: {
  name: string;
  legend: string;
  options: { value: string; label: string }[];
  selected: string[];
}) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">{legend}</legend>
      {options.length === 0 ? (
        <p className="text-muted-foreground text-sm">–</p>
      ) : (
        <div className="flex max-h-32 flex-col gap-1.5 overflow-y-auto text-sm">
          {options.map((o) => (
            <label key={o.value} className="flex items-center gap-2">
              <input
                type="checkbox"
                name={name}
                value={o.value}
                defaultChecked={selected.includes(o.value)}
                className="accent-brand size-4"
              />
              {o.label}
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

function MultiSelect({
  id,
  label,
  options,
  selected,
}: {
  id: string;
  label: string;
  options: { id: string; name: string }[];
  selected: string[];
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        name={id}
        multiple
        defaultValue={selected}
        className="h-28 w-full rounded-md border p-1 text-sm"
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </div>
  );
}

/** M11 Report: FR-11.01 filter (+ simpan/bagikan), FR-11.02 ranking, FR-11.03/11.04 grafik & analitik, FR-11.05–11.07 ekspor. */
export default async function ReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const sp = await searchParams;
  const filter = parseReportFilter(sp);
  const view: RankView =
    typeof sp.ranking === "string" && sp.ranking in RANK_VIEWS
      ? (sp.ranking as RankView)
      : "keseluruhan";

  const [periods, districts, villages, types, saved] = await Promise.all([
    prisma.surveyPeriod.findMany({
      where: { deletedAt: null },
      orderBy: [{ year: "desc" }, { opensAt: "desc" }],
    }),
    prisma.region.findMany({
      where: { level: "DISTRICT", deletedAt: null },
      orderBy: { name: "asc" },
    }),
    prisma.region.findMany({
      where: { level: "VILLAGE", deletedAt: null },
      orderBy: { name: "asc" },
    }),
    prisma.institutionType.findMany({
      where: { deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
    prisma.savedReportFilter.findMany({
      where: { deletedAt: null, OR: [{ userId: user.id }, { isShared: true }] },
      include: { user: { select: { fullName: true } } },
      orderBy: { name: "asc" },
    }),
  ]);
  if (filter.periode.length === 0) {
    const fallback =
      pickPortalPeriod(
        periods.filter((p) => p.status !== "ARCHIVED"),
        new Date(),
      ) ?? periods[0];
    if (fallback) filter.periode = [fallback.id];
  }
  const categories = await prisma.scoreCategory.findMany({
    where: {
      deletedAt: null,
      scheme: { periodId: { in: filter.periode }, status: "ACTIVE", deletedAt: null },
    },
    orderBy: { minScore: "desc" },
  });

  const allRows = await loadReportRows(filter.periode);
  const rows = applyReportFilter(allRows, filter);
  const scored = rows.filter(
    (r): r is ReportRow & { score: NonNullable<ReportRow["score"]> } => !!r.score,
  );
  const nodeCols = [
    ...new Map(scored.flatMap((r) => Object.entries(r.score.nodeInfo ?? {}))).entries(),
  ].sort(([a, x], [b, y]) =>
    x.level === y.level ? a.localeCompare(b) : x.level === "DIMENSION" ? -1 : 1,
  );
  const rankKey =
    view === "jenis" ? "rankInType" : view === "kecamatan" ? "rankInDistrict" : "rankOverall";
  const groupKey = (r: ReportRow) =>
    `${r.periodName}${view === "jenis" ? ` · ${r.typeName}` : view === "kecamatan" ? ` · Kec. ${r.districtName}` : ""}`;
  const ranked = [...scored].sort(
    (a, b) =>
      groupKey(a).localeCompare(groupKey(b), "id") ||
      (a.score[rankKey] ?? 0) - (b.score[rankKey] ?? 0),
  );
  const query = filterToQuery(filter);
  // filter lanjutan dibuka otomatis kalau sedang dipakai, supaya filter aktif tidak tersembunyi
  const advancedActive =
    filter.kecamatan.length +
      filter.kelurahan.length +
      filter.status.length +
      filter.kategori.length >
      0 ||
    !!filter.flag ||
    !!filter.skorMin ||
    !!filter.skorMax;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Report</h1>
          <p className="text-muted-foreground text-sm">
            Pilih filter, lihat ranking & grafik, lalu ekspor hasilnya.
          </p>
        </div>
        {/* FR-11.05–11.07: ekspor sesuai filter */}
        <div className="flex flex-wrap gap-2">
          <a
            href={`/admin/report/ekspor/excel?${query}`}
            className={buttonVariants({ size: "sm", variant: "outline" })}
          >
            <ActionIcon label="Ekspor Excel (format IPLM)" />
            Ekspor Excel (format IPLM)
          </a>
          <a
            href={`/admin/report/ekspor/pdf?${query}`}
            className={buttonVariants({ size: "sm", variant: "outline" })}
          >
            <ActionIcon label="Laporan ringkas PDF" />
            Laporan ringkas PDF
          </a>
          <a
            href={`/admin/report/ekspor/rapor?${query}`}
            className={buttonVariants({ size: "sm", variant: "outline" })}
          >
            <ActionIcon label="Rapor semua lembaga (ZIP)" />
            Rapor semua lembaga (ZIP)
          </a>
        </div>
      </div>
      <FlashMessage
        ok={typeof sp.ok === "string" ? sp.ok : undefined}
        error={typeof sp.error === "string" ? sp.error : undefined}
      />

      <section className="box space-y-4">
        <AutoSubmitForm className="space-y-4">
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <CheckGroup
              name="periode"
              legend="Periode"
              selected={filter.periode}
              options={periods.map((p) => ({ value: p.id, label: p.name }))}
            />
            <CheckGroup
              name="jenis"
              legend="Jenis peserta"
              selected={filter.jenis}
              options={types.map((t) => ({ value: t.id, label: t.name }))}
            />
            <div className="space-y-1.5">
              <Label htmlFor="skor">Rentang skor</Label>
              <select id="skor" name="skor" defaultValue={filter.skor} className={selectClass}>
                <option value="">Semua</option>
                <option value="lolos">≥ batas lolos</option>
                <option value="tidak_lolos">&lt; batas lolos</option>
                <option value="kustom">Rentang kustom</option>
              </select>
              <div className="flex gap-2">
                <Input
                  name="skorMin"
                  aria-label="Skor minimum"
                  placeholder="Min"
                  defaultValue={filter.skorMin}
                  className="h-8"
                />
                <Input
                  name="skorMax"
                  aria-label="Skor maksimum"
                  placeholder="Maks"
                  defaultValue={filter.skorMax}
                  className="h-8"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ranking">Tampilan ranking</Label>
              <select id="ranking" name="ranking" defaultValue={view} className={selectClass}>
                {Object.entries(RANK_VIEWS).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <details open={advancedActive} className="border-t pt-4">
            <summary className="text-brand cursor-pointer text-sm font-medium">
              Filter lainnya (wilayah, status, kategori, flag)
            </summary>
            <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              <MultiSelect
                id="kecamatan"
                label="Kecamatan"
                options={districts}
                selected={filter.kecamatan}
              />
              <MultiSelect
                id="kelurahan"
                label="Kelurahan"
                options={villages}
                selected={filter.kelurahan}
              />
              <CheckGroup
                name="status"
                legend="Status pengisian"
                selected={filter.status}
                options={(Object.keys(MONITORING_STATUS) as MonitoringStatus[]).map((s) => ({
                  value: s,
                  label: MONITORING_STATUS[s].label,
                }))}
              />
              <div className="space-y-4">
                <CheckGroup
                  name="kategori"
                  legend="Kategori skor"
                  selected={filter.kategori}
                  options={categories.map((c) => ({ value: c.id, label: c.name }))}
                />
                <div className="space-y-1.5">
                  <Label htmlFor="flag">Flag</Label>
                  <select id="flag" name="flag" defaultValue={filter.flag} className={selectClass}>
                    <option value="">Semua</option>
                    <option value="ada">Ada flag</option>
                    <option value="tanpa">Tanpa flag</option>
                  </select>
                </div>
              </div>
            </div>
          </details>

          <div className="flex flex-wrap items-center gap-3 border-t pt-4">
            <Button type="submit" size="sm">
              Terapkan
            </Button>
            <Link
              href="/admin/report"
              className="text-muted-foreground hover:text-foreground text-sm"
            >
              Reset filter
            </Link>
            <span className="text-muted-foreground ml-auto text-sm" data-testid="report-count">
              {rows.length} baris ({scored.length} berskor)
            </span>
          </div>
        </AutoSubmitForm>

        {/* FR-11.01: filter tersimpan & dibagikan */}
        <div className="flex flex-wrap items-start gap-2 border-t pt-4 text-sm">
          <span className="py-1 font-medium">Filter tersimpan:</span>
          {saved.length === 0 && <span className="text-muted-foreground py-1">belum ada</span>}
          {saved.map((s) => (
            <span key={s.id} className={cn(pill, "bg-muted text-foreground gap-1.5 py-1")}>
              <Link
                href={`/admin/report?${filterToQuery(parseReportFilter(s.filters as Record<string, string[]>))}`}
                className="hover:text-brand"
              >
                {s.name}
              </Link>
              <span className="text-muted-foreground font-normal">
                {s.userId === user.id
                  ? s.isShared
                    ? "dibagikan"
                    : "pribadi"
                  : `dari ${s.user.fullName}`}
              </span>
              {s.userId === user.id && (
                <form action={deleteFilterAction} className="inline-flex">
                  <input type="hidden" name="filterId" value={s.id} />
                  <button
                    type="submit"
                    className="text-muted-foreground hover:text-destructive inline-flex"
                  >
                    <IconOnly label="hapus" text="hapus" className="size-3.5" />
                  </button>
                </form>
              )}
            </span>
          ))}
          <details className="ml-auto">
            <summary className={toggle}>Simpan filter ini</summary>
            <form action={saveFilterAction} className="mt-2 flex flex-wrap items-center gap-2">
              <input type="hidden" name="query" value={query.toString()} />
              <Input
                id="filterName"
                name="name"
                aria-label="Simpan filter ini sebagai"
                placeholder="Nama filter"
                className="h-8 w-48"
                required
              />
              <label className="flex items-center gap-1">
                <input type="checkbox" name="isShared" className="accent-brand size-4" /> Bagikan ke
                admin lain
              </label>
              <Button type="submit" size="sm">
                Simpan filter
              </Button>
            </form>
          </details>
        </div>
      </section>

      {/* FR-11.02: ranking dengan indeks, dimensi, subdimensi, kategori */}
      <section className="box space-y-3">
        <h2 className="font-semibold">Ranking — {RANK_VIEWS[view]}</h2>
        {ranked.length === 0 ? (
          <p className="text-muted-foreground text-sm">Belum ada skor resmi untuk filter ini.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="ranking">
              <thead className="text-muted-foreground text-left text-xs">
                <tr>
                  <th className="py-1">#</th>
                  <th>
                    {view === "keseluruhan" ? "Periode" : view === "jenis" ? "Jenis" : "Kecamatan"}
                  </th>
                  <th>Lembaga</th>
                  <th>Indeks</th>
                  {nodeCols.map(([code, info]) => (
                    <th key={code} title={code}>
                      {info.name}
                    </th>
                  ))}
                  <th>Kategori</th>
                  <th>Rapor</th>
                </tr>
              </thead>
              <tbody>
                {ranked.map((r) => (
                  <tr key={`${r.periodId}-${r.institutionId}`}>
                    <td className="py-1.5 font-semibold tabular-nums">{r.score[rankKey]}</td>
                    <td className="text-muted-foreground">
                      {view === "keseluruhan"
                        ? r.periodName
                        : view === "jenis"
                          ? r.typeName
                          : r.districtName}
                    </td>
                    <td className="font-medium">{r.libraryName}</td>
                    <td className="font-semibold tabular-nums">
                      {fmt2.format(r.score.indexScore)}
                    </td>
                    {nodeCols.map(([code]) => (
                      <td key={code} className="text-muted-foreground tabular-nums">
                        {r.score.nodes[code] === undefined ? "–" : fmt3.format(r.score.nodes[code])}
                      </td>
                    ))}
                    <td>
                      {r.score.categoryName && (
                        <span
                          className={pill}
                          style={{ background: r.score.categoryColor ?? "#64748b", color: "white" }}
                        >
                          {r.score.categoryName}
                        </span>
                      )}
                    </td>
                    <td>
                      <a
                        href={`/admin/report/ekspor/rapor?submission=${r.submissionId}`}
                        className="text-brand inline-flex items-center gap-1 hover:underline"
                      >
                        <IconOnly label="PDF" text="PDF" className="size-3.5" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ReportCharts
        rows={rows}
        query={query}
        focusId={typeof sp.lembaga === "string" ? sp.lembaga : undefined}
      />
    </div>
  );
}
