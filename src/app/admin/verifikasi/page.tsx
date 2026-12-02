import Link from "next/link";
import type { Prisma, SubmissionStatus } from "@prisma/client";
import { prisma } from "@/lib/db/client";
import { requireRole } from "@/lib/auth/guard";
import { formatWib } from "@/lib/date";
import { pickPortalPeriod } from "@/lib/answers";
import { SUBMISSION_STATUS } from "@/lib/submissionStatus";
import { STATUS_PILL } from "@/lib/accountStatus";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FlashMessage } from "@/components/flash-message";
import { cn } from "@/lib/utils";

type SearchParams = {
  periode?: string;
  kecamatan?: string;
  jenis?: string;
  status?: string;
  q?: string;
  ok?: string;
  error?: string;
};
const selectClass = "h-9 w-full rounded-md border px-2 text-sm";

/** FR-08.02: semua kiriman, jumlah flag terbuka + ikon merah, filter wilayah/jenis/status. */
export default async function VerifikasiPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const sp = await searchParams;
  const [periods, districts, types] = await Promise.all([
    prisma.surveyPeriod.findMany({
      where: { deletedAt: null },
      orderBy: [{ year: "desc" }, { opensAt: "desc" }],
    }),
    prisma.region.findMany({
      where: { level: "DISTRICT", deletedAt: null },
      orderBy: { name: "asc" },
    }),
    prisma.institutionType.findMany({
      where: { deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
  ]);
  const period =
    periods.find((p) => p.id === sp.periode) ??
    pickPortalPeriod(
      periods.filter((p) => p.status !== "ARCHIVED"),
      new Date(),
    ) ??
    periods[0];
  const status =
    sp.status && sp.status in SUBMISSION_STATUS ? (sp.status as SubmissionStatus) : undefined;
  const q = sp.q?.trim();

  // tanpa filter status — dipakai untuk hitungan per status di chip
  const baseWhere: Prisma.SubmissionWhereInput = {
    periodId: period?.id ?? "00000000-0000-0000-0000-000000000000",
    institution: {
      ...(sp.kecamatan && { region: { parentId: sp.kecamatan } }),
      ...(sp.jenis && { typeId: sp.jenis }),
      ...(q && {
        OR: [{ npp: { contains: q } }, { libraryName: { contains: q, mode: "insensitive" } }],
      }),
    },
  };
  const [submissions, counts] = period
    ? await Promise.all([
        prisma.submission.findMany({
          where: { ...baseWhere, ...(status && { status }) },
          include: {
            institution: { include: { type: true, region: { include: { parent: true } } } },
          },
          orderBy: [{ openFlagCount: "desc" }, { lastSubmittedAt: "desc" }],
        }),
        prisma.submission.groupBy({ by: ["status"], where: baseWhere, _count: true }),
      ])
    : [[], []];
  const countOf = new Map(counts.map((c) => [c.status, c._count]));
  const total = counts.reduce((s, c) => s + c._count, 0);

  // tautan chip status: pertahankan filter lain
  const hrefWith = (st?: SubmissionStatus) => {
    const p = new URLSearchParams();
    if (period) p.set("periode", period.id);
    if (sp.kecamatan) p.set("kecamatan", sp.kecamatan);
    if (sp.jenis) p.set("jenis", sp.jenis);
    if (q) p.set("q", q);
    if (st) p.set("status", st);
    return `/admin/verifikasi?${p}`;
  };
  const chip = (active: boolean) =>
    cn(
      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm",
      active ? "border-brand bg-brand text-white" : "bg-card hover:border-brand",
    );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Verifikasi</h1>
        <p className="text-muted-foreground text-sm">
          Periksa kiriman survei, lalu verifikasi atau minta revisi. Kiriman dengan flag terbanyak
          tampil paling atas.
        </p>
      </div>
      <FlashMessage ok={sp.ok} error={sp.error} />

      <form className="box grid gap-3 sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,1.3fr)_auto] lg:items-end">
        <div className="space-y-1">
          <Label htmlFor="periode">Periode</Label>
          <select id="periode" name="periode" defaultValue={period?.id} className={selectClass}>
            {periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="kecamatan">Kecamatan</Label>
          <select
            id="kecamatan"
            name="kecamatan"
            defaultValue={sp.kecamatan ?? ""}
            className={selectClass}
          >
            <option value="">Semua</option>
            {districts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="jenis">Jenis</Label>
          <select id="jenis" name="jenis" defaultValue={sp.jenis ?? ""} className={selectClass}>
            <option value="">Semua</option>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="status">Status</Label>
          <select id="status" name="status" defaultValue={status ?? ""} className={selectClass}>
            <option value="">Semua</option>
            {Object.entries(SUBMISSION_STATUS).map(([value, { label }]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="q">Cari NPP / nama</Label>
          <Input id="q" name="q" defaultValue={q} placeholder="NPP atau nama perpustakaan" />
        </div>
        <Button type="submit" variant="outline">
          Terapkan
        </Button>
      </form>

      {/* ringkasan per status sekaligus filter cepat */}
      <nav className="flex flex-wrap gap-2" aria-label="Filter status">
        <Link href={hrefWith()} className={chip(!status)}>
          Semua <b>{total}</b>
        </Link>
        {(Object.keys(SUBMISSION_STATUS) as SubmissionStatus[])
          .filter((st) => countOf.get(st))
          .map((st) => (
            <Link key={st} href={hrefWith(st)} className={chip(status === st)}>
              {SUBMISSION_STATUS[st].label} <b>{countOf.get(st)}</b>
            </Link>
          ))}
      </nav>

      <section className="box">
        {submissions.length === 0 ? (
          <p className="text-muted-foreground text-sm">Tidak ada kiriman untuk filter ini.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-muted-foreground text-left text-xs">
              <tr>
                <th className="py-1">Lembaga</th>
                <th>Kecamatan</th>
                <th>Jenis</th>
                <th>Status</th>
                <th>Flag terbuka</th>
                <th>Dikirim</th>
              </tr>
            </thead>
            <tbody>
              {submissions.map((s) => (
                <tr key={s.id}>
                  <td className="py-2">
                    <Link
                      href={`/admin/verifikasi/${s.id}`}
                      className="hover:text-brand font-medium"
                    >
                      {s.institution.libraryName}
                    </Link>
                    <p className="text-muted-foreground font-mono text-xs">
                      {s.institution.npp ?? "–"}
                    </p>
                  </td>
                  <td>{s.institution.region?.parent?.name ?? "–"}</td>
                  <td>{s.institution.type.code}</td>
                  <td>
                    <span className={cn(STATUS_PILL, SUBMISSION_STATUS[s.status].badge)}>
                      {SUBMISSION_STATUS[s.status].label}
                    </span>
                  </td>
                  <td>
                    {s.openFlagCount > 0 ? (
                      <span
                        className={cn(STATUS_PILL, "bg-red-100 text-red-700")}
                        data-testid="flag-count"
                      >
                        <span aria-hidden>⚑&nbsp;</span>
                        {s.openFlagCount} flag
                      </span>
                    ) : (
                      <span className="text-muted-foreground">–</span>
                    )}
                  </td>
                  <td className="text-muted-foreground">
                    {s.lastSubmittedAt ? formatWib(s.lastSubmittedAt) : "–"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
