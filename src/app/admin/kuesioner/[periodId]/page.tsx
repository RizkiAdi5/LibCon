import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Lock } from "lucide-react";
import { prisma } from "@/lib/db/client";
import { requireRole } from "@/lib/auth/guard";
import { RecordHistory } from "@/components/record-history";
import { QUESTION_TYPE_LABEL, type BuilderQuestionType } from "@/lib/questionnaire";
import { Button, buttonVariants } from "@/components/ui/button";
import { ActionIcon } from "@/components/action-icon";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FlashMessage } from "@/components/flash-message";
import { ConfirmAction } from "@/components/confirm-action";
import { cn } from "@/lib/utils";
import { publishQuestionnaireAction, saveSectionAction, updateQuestionnaireAction } from "../actions";
import { BuilderTree, SectionFields } from "./builder-tree";

const pill = "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium";

export default async function BuilderPage({
  params,
  searchParams,
}: {
  params: Promise<{ periodId: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const user = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const [{ periodId }, { ok, error }] = await Promise.all([params, searchParams]);
  if (!z.uuid().safeParse(periodId).success) notFound();

  const questionnaire = await prisma.questionnaire.findFirst({
    where: { periodId, deletedAt: null, period: { deletedAt: null } },
    include: {
      period: true,
      sections: {
        where: { deletedAt: null },
        orderBy: { sortOrder: "asc" },
        include: {
          questions: {
            where: { deletedAt: null },
            orderBy: { sortOrder: "asc" },
            include: { institutionTypes: { include: { institutionType: true } } },
          },
        },
      },
    },
  });
  if (!questionnaire) notFound();
  const [allSections, allQuestions] = await Promise.all([
    prisma.section.findMany({ where: { questionnaireId: questionnaire.id }, select: { id: true } }),
    prisma.question.findMany({ where: { questionnaireId: questionnaire.id }, select: { id: true } }),
  ]);
  const allIds = { sections: allSections.map((s) => s.id), questions: allQuestions.map((q) => q.id) };

  const published = questionnaire.status === "PUBLISHED";
  const archived = questionnaire.period.status === "ARCHIVED";
  const sections = questionnaire.sections.map((s) => ({
    id: s.id,
    title: s.title,
    description: s.description ?? "",
    evidenceLabel: s.evidenceLabel ?? "",
    evidenceRequired: s.evidenceRequired,
    questions: s.questions.map((q) => ({
      id: q.id,
      code: q.code,
      label: q.label,
      typeLabel: QUESTION_TYPE_LABEL[q.type as BuilderQuestionType] ?? q.type,
      isRequired: q.isRequired,
      // FR-06.04: tanpa baris = semua jenis
      appliesTo: q.institutionTypes.map((t) => t.institutionType.code).join(", ") || "semua jenis",
    })),
  }));
  const questionCount = sections.reduce((n, s) => n + s.questions.length, 0);
  const requiredCount = sections.reduce((n, s) => n + s.questions.filter((q) => q.isRequired).length, 0);
  const stats = [
    { label: "Bagian", value: sections.length },
    { label: "Soal", value: questionCount },
    { label: "Soal wajib", value: requiredCount },
  ];

  return (
    <div className="space-y-6">
      {/* Kepala halaman: judul + status di kiri, aksi utama di kanan */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold">{questionnaire.title}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>Periode {questionnaire.period.name}</span>
            <span aria-hidden>·</span>
            <span className={cn(pill, published ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800")}>
              {published && <Lock className="size-3" aria-hidden />}
              {published ? "Terbit (struktur terkunci)" : "Draf"}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          <Link href={`/admin/kuesioner/${periodId}/pratinjau`} className={buttonVariants({ variant: "outline" })}>
            <ActionIcon label="Pratinjau sebagai peserta" />
            Pratinjau sebagai peserta
          </Link>
          {!archived && !published && (
            <ConfirmAction
              action={publishQuestionnaireAction}
              fields={{ periodId }}
              label="Terbitkan kuesioner"
              confirmLabel="Ya, terbitkan"
              impact="Sistem memeriksa kode variabel, rujukan aturan, dan logika tampil. Setelah terbit, struktur soal terkunci — hanya teks bantuan dan pesan aturan yang masih bisa diubah."
            />
          )}
        </div>
      </div>

      <FlashMessage ok={ok} error={error} />
      {archived && <p className="box text-sm text-amber-800">Periode sudah diarsipkan — kuesioner hanya bisa dilihat.</p>}
      {published && !archived && (
        <p className="box text-sm text-muted-foreground">
          Kuesioner sudah terbit. Urutan, bagian, dan soal tidak bisa ditambah atau dihapus — teks bantuan soal, deskripsi & petunjuk bukti bagian, dan pesan aturan masih bisa diubah.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        {/* Kolom utama: struktur kuesioner */}
        <div className="min-w-0 space-y-4">
          <div className="grid grid-cols-3 gap-3">
            {stats.map((s) => (
              <div key={s.label} className="box px-4 py-3">
                <div className="text-2xl font-semibold tabular-nums">{s.value}</div>
                <div className="text-xs text-muted-foreground">{s.label}</div>
              </div>
            ))}
          </div>

          {sections.length === 0 && (
            <div className="rounded-md border-2 border-dashed border-border p-8 text-center text-sm text-muted-foreground">
              Belum ada bagian. Mulai dengan menambah bagian di panel samping, mis. Koleksi, SDM, Pelayanan.
            </div>
          )}
          {archived ? (
            <ul className="space-y-2 text-sm">
              {sections.map((s) => (
                <li key={s.id} className="box">
                  <b>{s.title}</b> — {s.questions.map((q) => q.code).join(", ") || "tanpa soal"}
                </li>
              ))}
            </ul>
          ) : (
            <BuilderTree periodId={periodId} sections={sections} published={published} />
          )}
        </div>

        {/* Panel samping: tambah bagian & pengaturan kuesioner */}
        <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
          {!archived && !published && (
            <section className="box space-y-3">
              <div>
                <h2 className="font-semibold">Tambah bagian</h2>
                <p className="text-xs text-muted-foreground">Bagian mengelompokkan soal, mis. Koleksi atau SDM.</p>
              </div>
              <form action={saveSectionAction} className="space-y-3">
                <input type="hidden" name="periodId" value={periodId} />
                <SectionFields published={false} />
                <Button type="submit" className="w-full">
                  Tambah bagian
                </Button>
              </form>
            </section>
          )}

          <div className="box space-y-3">
            <h2 className="font-semibold">Petunjuk pengisian</h2>
            <p className="text-sm whitespace-pre-line text-muted-foreground">{questionnaire.instructions || "Belum ada petunjuk untuk peserta."}</p>
            {!archived && (
              <details className="group">
                <summary className={buttonVariants({ variant: "outline", size: "sm", className: "cursor-pointer list-none" })}>
                  <ActionIcon label="Ubah" />
                  Ubah judul & petunjuk kuesioner
                </summary>
                <form action={updateQuestionnaireAction} className="mt-3 space-y-3">
                  <input type="hidden" name="periodId" value={periodId} />
                  <div className="space-y-1">
                    <Label htmlFor="qtitle">Judul kuesioner</Label>
                    <Input id="qtitle" name="title" defaultValue={questionnaire.title} required />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="instructions">Petunjuk pengisian</Label>
                    <textarea
                      id="instructions"
                      name="instructions"
                      defaultValue={questionnaire.instructions ?? ""}
                      className="min-h-24 w-full rounded-md border bg-card p-2 text-sm"
                    />
                  </div>
                  <Button type="submit" size="sm">
                    Simpan
                  </Button>
                </form>
              </details>
            )}
          </div>
        </aside>
      </div>

      {/* FR-13.06/13.09: riwayat kuesioner, bagian & soal — soal yang dihapus bisa dipulihkan dari sini saat Draf */}
      <RecordHistory
        targets={[
          { table: "questionnaires", ids: [questionnaire.id] },
          { table: "sections", ids: allIds.sections },
          { table: "questions", ids: allIds.questions },
        ]}
        labels={{ questionnaires: "kuesioner", sections: "bagian", questions: "soal" }}
        returnTo={`/admin/kuesioner/${periodId}`}
        role={user.role}
      />
    </div>
  );
}
