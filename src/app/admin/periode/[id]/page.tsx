import { notFound } from "next/navigation";
import { z } from "zod";
import { BellRing, CalendarPlus, Check, Copy, Settings2, type LucideIcon } from "lucide-react";
import { prisma } from "@/lib/db/client";
import { requireRole } from "@/lib/auth/guard";
import { formatWib, toWibInputValue } from "@/lib/date";
import { effectiveClosesAt, MANUAL_TRANSITIONS, PERIOD_STATUS } from "@/lib/period";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FlashMessage } from "@/components/flash-message";
import { ConfirmAction } from "@/components/confirm-action";
import { cn } from "@/lib/utils";
import { addExtensionAction, addScheduleAction, copyPeriodAction, setPeriodStatusAction, toggleScheduleAction } from "../actions";
import { PeriodForm } from "../period-form";

const STATUS_ACTION_LABEL = { DRAFT: "", OPEN: "Buka periode", CLOSED: "Tutup periode", ARCHIVED: "Arsipkan" } as const;
const STATUS_IMPACT = {
  CLOSED: "Peserta tidak bisa lagi mengirim survei, kecuali lembaga yang diperpanjang.",
  ARCHIVED: "Periode diarsipkan dan tidak bisa diubah atau dibuka lagi.",
} as const;
const STATUS_FLOW = ["DRAFT", "OPEN", "CLOSED", "ARCHIVED"] as const;
const STATUS_MEANING = {
  DRAFT: "Periode belum dibuka. Peserta belum bisa mengisi survei.",
  OPEN: "Peserta bisa mengisi dan mengirim survei sampai tenggat.",
  CLOSED: "Pengiriman survei ditutup, kecuali lembaga yang diperpanjang.",
  ARCHIVED: "Periode final — hanya bisa dilihat, tidak bisa diubah atau dibuka lagi.",
} as const;
const STATUS_PILL = {
  DRAFT: "bg-muted text-muted-foreground",
  OPEN: "bg-green-100 text-green-800",
  CLOSED: "bg-amber-100 text-amber-800",
  ARCHIVED: "bg-slate-200 text-slate-700",
} as const;
const TARGET_LABEL: Record<string, string> = { DRAFT: "Draf", NOT_STARTED: "Belum Mengisi" };

function Card({ icon: Icon, title, hint, children, className }: { icon: LucideIcon; title: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("box space-y-4", className)}>
      <div className="flex items-start gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-brand/10 text-brand">
          <Icon className="size-4" aria-hidden />
        </span>
        <div>
          <h2 className="font-semibold">{title}</h2>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

export default async function DetailPeriodePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const user = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const [{ id }, { ok, error }] = await Promise.all([params, searchParams]);
  if (!z.uuid().safeParse(id).success) notFound();

  const period = await prisma.surveyPeriod.findFirst({
    where: { id, deletedAt: null },
    include: {
      copiedFrom: true,
      periodExtensions: { where: { deletedAt: null }, include: { institution: true }, orderBy: { createdAt: "desc" } },
      reminderSchedules: { where: { deletedAt: null }, orderBy: [{ kind: "asc" }, { offsetDays: "desc" }] },
    },
  });
  if (!period) notFound();

  const superAdmin = user.role === "SUPER_ADMIN";
  const canEdit = superAdmin && period.status !== "ARCHIVED";
  const institutions = canEdit
    ? await prisma.institution.findMany({ where: { deletedAt: null }, orderBy: { libraryName: "asc" } })
    : [];
  const generalClose = effectiveClosesAt(period.closesAt, period.periodExtensions, null);
  const extended = generalClose > period.closesAt;
  const currentStep = STATUS_FLOW.indexOf(period.status);
  const transitions = superAdmin ? MANUAL_TRANSITIONS[period.status] : [];
  const activeSchedules = period.reminderSchedules.filter((s) => s.isActive).length;

  const facts = [
    { label: "Dibuka", value: formatWib(period.opensAt) },
    { label: "Tenggat", value: formatWib(period.closesAt), note: extended ? `Diperpanjang s.d. ${formatWib(generalClose)}` : undefined },
    { label: "Perpanjangan", value: `${period.periodExtensions.length}`, note: "khusus & semua lembaga" },
    { label: "Reminder aktif", value: `${activeSchedules} dari ${period.reminderSchedules.length}` },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Kepala: nama, tahun, status */}
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold">{period.name}</h1>
          <span data-testid="period-status" className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", STATUS_PILL[period.status])}>
            {PERIOD_STATUS[period.status].label}
          </span>
        </div>
        <p className="text-sm text-muted-foreground">
          Tahun {period.year}
          {period.copiedFrom && <span> · Salinan dari {period.copiedFrom.name}</span>}
        </p>
      </div>
      <FlashMessage ok={ok} error={error} />

      {/* Alur status: posisi sekarang + tombol pindah status */}
      <section className="box space-y-4">
        <ol className="grid grid-cols-4 gap-2" aria-label="Alur status periode">
          {STATUS_FLOW.map((s, i) => {
            const done = i < currentStep;
            const current = i === currentStep;
            return (
              <li key={s} aria-current={current ? "step" : undefined} className="space-y-2">
                <div className={cn("h-1.5 rounded-full", done || current ? "bg-brand" : "bg-muted")} />
                <div className="flex items-center gap-1.5 text-sm">
                  <span
                    className={cn(
                      "flex size-5 items-center justify-center rounded-full text-[0.65rem] font-semibold",
                      current ? "bg-brand text-white" : done ? "bg-brand/15 text-brand" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {done ? <Check className="size-3" aria-hidden /> : i + 1}
                  </span>
                  <span className={cn(current ? "font-semibold" : "text-muted-foreground")}>{PERIOD_STATUS[s].label}</span>
                </div>
              </li>
            );
          })}
        </ol>
        <div className="flex flex-wrap items-start justify-between gap-3 border-t pt-4">
          <p className="max-w-xl text-sm text-muted-foreground">{STATUS_MEANING[period.status]}</p>
          {transitions.length > 0 && (
            <div className="flex flex-wrap items-start gap-2">
              {transitions.map((status) =>
                status === "OPEN" ? (
                  <form key={status} action={setPeriodStatusAction}>
                    <input type="hidden" name="id" value={period.id} />
                    <input type="hidden" name="status" value={status} />
                    <Button type="submit">{STATUS_ACTION_LABEL[status]}</Button>
                  </form>
                ) : (
                  <ConfirmAction
                    key={status}
                    action={setPeriodStatusAction}
                    fields={{ id: period.id, status }}
                    label={STATUS_ACTION_LABEL[status]}
                    confirmLabel={`Ya, ${STATUS_ACTION_LABEL[status].toLowerCase()}`}
                    impact={STATUS_IMPACT[status as keyof typeof STATUS_IMPACT]}
                  />
                ),
              )}
            </div>
          )}
        </div>
      </section>

      {/* Ringkasan tanggal & angka */}
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {facts.map((f) => (
          <div key={f.label} className="box px-4 py-3">
            <dt className="text-xs text-muted-foreground">{f.label}</dt>
            <dd className="mt-1 font-semibold">{f.value}</dd>
            {f.note && <dd className="text-xs text-muted-foreground">{f.note}</dd>}
          </div>
        ))}
      </dl>

      <Card icon={Settings2} title="Pengaturan periode" hint="Nama, tanggal, batas lolos skor, dan aturan revisi.">
        {canEdit ? (
          <PeriodForm
            opensAtLocked={period.status !== "DRAFT"}
            initial={{
              id: period.id,
              name: period.name,
              year: String(period.year),
              opensAt: toWibInputValue(period.opensAt),
              closesAt: toWibInputValue(period.closesAt),
              passingScore: period.passingScore.toString(),
              revisionDeadlineDays: String(period.revisionDeadlineDays),
              revisionScope: period.revisionScope,
              showRankingToParticipants: period.showRankingToParticipants ? "on" : "",
            }}
          />
        ) : (
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            {[
              ["Batas lolos", new Intl.NumberFormat("id-ID").format(Number(period.passingScore))],
              ["Lama batas revisi", `${period.revisionDeadlineDays} hari`],
              ["Cakupan revisi", period.revisionScope === "ALL" ? "Semua soal" : "Soal terpilih"],
              ["Ranking ke peserta", period.showRankingToParticipants ? "Ditampilkan" : "Disembunyikan"],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 border-b pb-2">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </Card>

      <Card icon={CalendarPlus} title="Perpanjangan tenggat" hint="Beri waktu tambahan untuk semua lembaga atau lembaga tertentu.">
        {period.periodExtensions.length === 0 ? (
          <p className="rounded-md bg-muted/50 px-4 py-3 text-sm text-muted-foreground">Belum ada perpanjangan.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th>Sampai</th>
                <th>Berlaku untuk</th>
                <th>Alasan</th>
              </tr>
            </thead>
            <tbody>
              {period.periodExtensions.map((e) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap">{formatWib(e.newClosesAt)}</td>
                  <td>
                    <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", e.institution ? "bg-muted" : "bg-brand/10 text-brand")}>
                      {e.institution?.libraryName ?? "Semua lembaga"}
                    </span>
                  </td>
                  <td className="text-muted-foreground">{e.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {canEdit && (
          <details className="rounded-md border border-dashed" open={period.periodExtensions.length === 0 || undefined}>
            <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-brand">Tambah perpanjangan</summary>
            <form action={addExtensionAction} className="grid gap-4 border-t px-4 py-4 md:grid-cols-2">
              <input type="hidden" name="periodId" value={period.id} />
              <div className="space-y-1">
                <Label htmlFor="newClosesAt">Perpanjang sampai (WIB)</Label>
                <Input id="newClosesAt" name="newClosesAt" type="datetime-local" required />
              </div>
              <div className="space-y-1">
                <Label htmlFor="reason">Alasan</Label>
                <Input id="reason" name="reason" required placeholder="mis. Jaringan internet terganggu" />
              </div>
              <fieldset className="space-y-2 text-sm md:col-span-2">
                <legend className="mb-2 font-medium">Berlaku untuk</legend>
                <div className="flex flex-wrap gap-2">
                  <label className={choiceClass}>
                    <input type="radio" name="scope" value="ALL" defaultChecked /> Semua lembaga
                  </label>
                  <label className={choiceClass}>
                    <input type="radio" name="scope" value="SELECTED" /> Lembaga terpilih
                  </label>
                </div>
                <select name="institutionIds" multiple aria-label="Lembaga yang diperpanjang" className="h-36 w-full rounded-md border bg-card p-1">
                  {institutions.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.npp ?? "—"} — {i.libraryName}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-muted-foreground">Untuk &ldquo;Lembaga terpilih&rdquo;: tahan Ctrl untuk memilih lebih dari satu.</p>
              </fieldset>
              <div className="md:col-span-2">
                <Button type="submit">Simpan perpanjangan</Button>
              </div>
            </form>
          </details>
        )}
      </Card>

      {/* FR-10.05: jadwal reminder per periode (cron harian 07.00 WIB) */}
      <Card icon={BellRing} title="Jadwal reminder" hint="Email pengingat dikirim otomatis setiap hari pukul 07.00 WIB.">
        {period.reminderSchedules.length === 0 ? (
          <p className="rounded-md bg-muted/50 px-4 py-3 text-sm text-muted-foreground">Belum ada jadwal.</p>
        ) : (
          <ul className="divide-y rounded-md border text-sm">
            {period.reminderSchedules.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className={cn("size-2 shrink-0 rounded-full", s.isActive ? "bg-green-500" : "bg-muted-foreground/40")} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className={cn("font-medium", !s.isActive && "text-muted-foreground line-through")}>
                    {s.kind === "DEADLINE"
                      ? `Tenggat H-${s.offsetDays} → ${(s.targetStatuses as string[]).map((t) => TARGET_LABEL[t] ?? t).join(", ")}`
                      : s.kind === "ACTIVATION"
                        ? `Aktivasi belum dilakukan, ${s.offsetDays} hari setelah akun dibuat`
                        : `Batas revisi H-${s.offsetDays}`}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {s.isActive ? "Aktif" : "Nonaktif"}
                    {s.lastRunAt && <> · terakhir jalan {formatWib(s.lastRunAt)}</>}
                  </p>
                </div>
                {superAdmin && (
                  <form action={toggleScheduleAction}>
                    <input type="hidden" name="periodId" value={period.id} />
                    <input type="hidden" name="scheduleId" value={s.id} />
                    <Button type="submit" size="sm" variant="ghost">
                      {s.isActive ? "Nonaktifkan" : "Aktifkan"}
                    </Button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {superAdmin && period.status !== "ARCHIVED" && (
          <form action={addScheduleAction} className="flex flex-wrap items-end gap-3 rounded-md bg-muted/40 p-4 text-sm">
            <input type="hidden" name="periodId" value={period.id} />
            <div className="space-y-1">
              <Label htmlFor="kind">Jenis</Label>
              <select id="kind" name="kind" className="h-9 rounded-md border bg-card px-2">
                <option value="DEADLINE">Tenggat (H-n)</option>
                <option value="ACTIVATION">Aktivasi (n hari setelah akun dibuat)</option>
                <option value="REVISION">Batas revisi (H-n)</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="offsetDays">Hari (n)</Label>
              <Input id="offsetDays" name="offsetDays" type="number" min={0} defaultValue={3} className="w-20 bg-card" />
            </div>
            <fieldset className="space-y-1">
              <legend className="mb-1 text-sm font-medium">Sasaran (khusus tenggat)</legend>
              <div className="flex items-center gap-2">
                <label className={choiceClass}>
                  <input type="checkbox" name="targetStatuses" value="NOT_STARTED" defaultChecked /> Belum Mengisi
                </label>
                <label className={choiceClass}>
                  <input type="checkbox" name="targetStatuses" value="DRAFT" defaultChecked /> Draf
                </label>
              </div>
            </fieldset>
            <Button type="submit" variant="outline">
              Tambah jadwal
            </Button>
          </form>
        )}
      </Card>

      {superAdmin && (
        <Card
          icon={Copy}
          title="Salin periode"
          hint="Buat periode baru (Draf) dengan pengaturan, kuesioner, dan skema skor aktif yang sama. Jawaban dan skor tidak ikut."
        >
          <form action={copyPeriodAction} className="grid gap-4 md:grid-cols-2">
            <input type="hidden" name="sourceId" value={period.id} />
            <div className="space-y-1">
              <Label htmlFor="copyName">Nama periode baru</Label>
              <Input id="copyName" name="name" required />
            </div>
            <div className="space-y-1">
              <Label htmlFor="copyYear">Tahun</Label>
              <Input id="copyYear" name="year" type="number" defaultValue={period.year + 1} required />
            </div>
            <div className="space-y-1">
              <Label htmlFor="copyOpensAt">Tanggal-jam buka baru (WIB)</Label>
              <Input id="copyOpensAt" name="opensAt" type="datetime-local" required />
            </div>
            <div className="space-y-1">
              <Label htmlFor="copyClosesAt">Tanggal-jam tutup baru (WIB)</Label>
              <Input id="copyClosesAt" name="closesAt" type="datetime-local" required />
            </div>
            <div className="md:col-span-2">
              <Button type="submit" variant="outline">
                Salin periode
              </Button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}

const choiceClass =
  "inline-flex cursor-pointer items-center gap-2 rounded-md border bg-card px-3 py-1.5 text-sm hover:bg-muted has-[:checked]:border-brand has-[:checked]:bg-brand/5";
