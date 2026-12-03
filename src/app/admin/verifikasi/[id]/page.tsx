import { notFound } from "next/navigation";
import { z } from "zod";
import { withDb } from "@/lib/db/withDb";
import { requireRole, runAsUser } from "@/lib/auth/guard";
import { formatWib, toWibInputValue } from "@/lib/date";
import { diffAnswers, evidenceKey } from "@/lib/answers";
import { formatAnswer } from "@/lib/answerFormat";
import { SUBMISSION_STATUS } from "@/lib/submissionStatus";
import { loadSubmissionForReview, scoresPublished } from "@/lib/submissionReview";
import { RecordHistory } from "@/components/record-history";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FlashMessage } from "@/components/flash-message";
import { ConfirmAction } from "@/components/confirm-action";
import { STATUS_PILL } from "@/lib/accountStatus";
import { cn } from "@/lib/utils";
import { acceptFlagAction, requestRevisionAction, unverifyAction, verifyAction } from "../actions";

const FLAG_STATUS = {
  OPEN: { label: "Terbuka", className: "text-red-700", box: "border-red-200 bg-red-50" },
  ACCEPTED_BY_ADMIN: {
    label: "Diterima",
    className: "text-green-700",
    box: "border-green-200 bg-green-50",
  },
  RESOLVED: {
    label: "Selesai (diperbaiki/putaran baru)",
    className: "text-muted-foreground",
    box: "bg-muted/40",
  },
} as const;

/** FR-08.03: jawaban per bagian, flag di samping soal, link bukti, riwayat versi + bandingkan. */
export default async function DetailKirimanPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; error?: string; a?: string; b?: string }>;
}) {
  const user = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!z.uuid().safeParse(id).success) notFound();
  const review = await loadSubmissionForReview(id);
  if (!review) notFound();
  const { submission, definition, answers, visible } = review;

  // FR-13: lihat kiriman lembaga tercatat di activity_logs
  await runAsUser(user, () =>
    withDb((tx) =>
      tx.activityLog.create({
        data: {
          userId: user.id,
          actorRole: user.role,
          activity: "VIEW_SUBMISSION",
          entityType: "submission",
          entityId: submission.id,
          description: `Lihat kiriman ${submission.institution.libraryName}`,
        },
      }),
    ),
  );

  const questions = definition.sections.flatMap((s) => s.questions);
  const status = SUBMISSION_STATUS[submission.status];
  const openRevision = submission.revisionRequests.find((r) => r.status === "OPEN");
  const now = new Date();
  const defaultDeadline = toWibInputValue(
    new Date(now.getTime() + submission.period.revisionDeadlineDays * 24 * 60 * 60 * 1000),
  );

  // FR-08.10: bandingkan dua versi (default: dua putaran terakhir)
  const snaps = submission.snapshots;
  const snapA = snaps.find((s) => String(s.revisionRound) === sp.a) ?? snaps.at(-2);
  const snapB = snaps.find((s) => String(s.revisionRound) === sp.b) ?? snaps.at(-1);
  const diff =
    snapA && snapB && snapA.id !== snapB.id
      ? diffAnswers(
          questions.map((q) => q.id),
          snapA.answers as Record<string, unknown>,
          snapB.answers as Record<string, unknown>,
        )
      : null;

  return (
    <div className="max-w-5xl space-y-6">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold">{submission.institution.libraryName}</h1>
          <span className={cn(STATUS_PILL, status.badge)}>
            <span className="sr-only">Status: </span>
            {status.label}
          </span>
          {submission.openFlagCount > 0 && (
            <span className={cn(STATUS_PILL, "bg-red-100 text-red-700")}>
              ⚑ {submission.openFlagCount} flag terbuka
            </span>
          )}
        </div>
        <p className="text-muted-foreground text-sm">
          {submission.period.name} · NPP {submission.institution.npp ?? "–"} ·{" "}
          {submission.institution.type.name} · Kec.{" "}
          {submission.institution.region?.parent?.name ?? "–"}
        </p>
        <p className="text-muted-foreground text-sm">
          Putaran {submission.revisionRound}
          {submission.lastSubmittedAt && (
            <>
              {" "}
              · dikirim {formatWib(submission.lastSubmittedAt)} oleh {submission.submitterName}
            </>
          )}
          {submission.verifiedAt && (
            <>
              {" "}
              · diverifikasi {formatWib(submission.verifiedAt)} ({submission.verifiedBy?.fullName})
            </>
          )}
        </p>
        {submission.adminNote && <p className="text-sm">Catatan admin: {submission.adminNote}</p>}
      </div>
      <FlashMessage ok={sp.ok} error={sp.error} />

      {/* keputusan admin (flowchart 08) */}
      <section className="box flex flex-wrap items-start gap-3">
        {submission.status === "SUBMITTED" && (
          <details className="group open:w-full">
            <summary
              className={buttonVariants({
                variant: "outline",
                size: "sm",
                className: "cursor-pointer list-none",
              })}
            >
              Minta revisi
            </summary>
            <form action={requestRevisionAction} className="mt-4 space-y-4">
              <input type="hidden" name="submissionId" value={submission.id} />
              {submission.period.revisionScope === "ALL" ? (
                <p className="text-sm">
                  Pengaturan periode: revisi membuka <b>semua soal</b>. Catatan per soal tetap bisa
                  diisi.
                </p>
              ) : (
                <p className="text-sm">
                  Centang soal yang dibuka untuk revisi (pengaturan periode: soal terpilih).
                </p>
              )}
              <ul className="divide-y text-sm">
                {questions
                  .filter((q) => visible.has(q.id))
                  .map((q) => (
                    <li key={q.id} className="grid items-center gap-2 py-2 md:grid-cols-2">
                      <label className="flex items-center gap-2">
                        {submission.period.revisionScope !== "ALL" && (
                          <input
                            type="checkbox"
                            name="questionIds"
                            value={q.id}
                            aria-label={`Buka revisi ${q.label}`}
                            className="accent-brand size-4"
                          />
                        )}
                        {q.label}
                      </label>
                      <Input
                        name={`note_${q.id}`}
                        aria-label={`Catatan revisi ${q.label}`}
                        placeholder="Catatan untuk soal ini (opsional)"
                      />
                    </li>
                  ))}
              </ul>
              <div className="grid gap-4 md:grid-cols-[1fr_auto]">
                <div className="space-y-1">
                  <Label htmlFor="generalNote">Catatan umum</Label>
                  <textarea
                    id="generalNote"
                    name="generalNote"
                    className="min-h-12 w-full rounded-md border p-2 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="deadlineAt">Batas revisi (WIB)</Label>
                  <Input
                    id="deadlineAt"
                    name="deadlineAt"
                    type="datetime-local"
                    defaultValue={defaultDeadline}
                    className="w-56"
                    required
                  />
                </div>
              </div>
              <Button type="submit">Buka revisi & kirim email</Button>
            </form>
          </details>
        )}
        {submission.status === "SUBMITTED" && (
          <ConfirmAction
            action={verifyAction}
            fields={{ submissionId: submission.id }}
            label="Verifikasi kiriman"
            confirmLabel="Ya, verifikasi"
            impact={`Kiriman masuk perhitungan skor resmi.${submission.openFlagCount ? ` Masih ada ${submission.openFlagCount} flag terbuka.` : ""}`}
          />
        )}
        {submission.status === "VERIFIED" && !scoresPublished(submission.period) && (
          <details>
            <summary
              className={buttonVariants({
                variant: "outline",
                size: "sm",
                className: "text-destructive cursor-pointer list-none",
              })}
            >
              Batalkan verifikasi
            </summary>
            <form action={unverifyAction} className="mt-2 w-80 space-y-2">
              <input type="hidden" name="submissionId" value={submission.id} />
              <Label htmlFor="reason">Alasan pembatalan</Label>
              <textarea
                id="reason"
                name="reason"
                required
                className="min-h-12 w-full rounded-md border p-2 text-sm"
              />
              <Button type="submit" variant="destructive" size="sm">
                Batalkan verifikasi
              </Button>
            </form>
          </details>
        )}
        {openRevision && (
          <p className="self-center text-sm text-amber-700">
            Revisi putaran {openRevision.round} terbuka untuk {openRevision.items.length} soal
            sampai {formatWib(openRevision.deadlineAt)}.
          </p>
        )}
        {submission.status !== "SUBMITTED" &&
          !openRevision &&
          !(submission.status === "VERIFIED" && !scoresPublished(submission.period)) && (
            <p className="text-muted-foreground self-center text-sm">
              {submission.status === "VERIFIED"
                ? "Kiriman sudah diverifikasi dan skor sudah dipublikasikan."
                : "Belum ada tindakan: kiriman belum berstatus Terkirim."}
            </p>
          )}
      </section>

      {definition.sections.map((s) => {
        const qs = s.questions.filter((q) => visible.has(q.id));
        if (qs.length === 0) return null;
        const sectionEvidence = answers[evidenceKey("section", s.id)] as string | undefined;
        return (
          <section key={s.id} className="box space-y-3">
            <h2 className="font-semibold">{s.title}</h2>
            {s.evidenceLabel && (
              <p className="bg-muted/60 rounded-md px-3 py-2 text-sm">
                Bukti dukung bagian:{" "}
                {sectionEvidence ? (
                  <a
                    href={sectionEvidence}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="break-all underline"
                  >
                    {sectionEvidence}
                  </a>
                ) : (
                  <span className="text-muted-foreground">tidak diisi</span>
                )}
              </p>
            )}
            {qs.map((q) => {
              const flags = submission.validationResults.filter((v) => v.questionId === q.id);
              const evidence = answers[evidenceKey("question", q.id)] as string | undefined;
              return (
                <div
                  key={q.id}
                  className="grid gap-3 border-t pt-3 text-sm md:grid-cols-2"
                  data-testid={`review-${q.code}`}
                >
                  <div>
                    <p className="text-muted-foreground">{q.label}</p>
                    <p className="text-base font-semibold">
                      {formatAnswer(q, answers[q.id]) || (
                        <span className="text-muted-foreground text-sm font-normal">Kosong</span>
                      )}
                    </p>
                    {evidence && (
                      <a
                        href={evidence}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="text-brand break-all hover:underline"
                      >
                        Link bukti
                      </a>
                    )}
                  </div>
                  <div className="space-y-2">
                    {flags.map((f) => (
                      <div
                        key={f.id}
                        className={cn("rounded-md border p-2.5", FLAG_STATUS[f.status].box)}
                      >
                        <p>
                          <span className={cn("font-medium", FLAG_STATUS[f.status].className)}>
                            ⚑ {FLAG_STATUS[f.status].label}
                          </span>
                          <span className="text-muted-foreground">
                            {" "}
                            · putaran {f.revisionRound}
                          </span>
                        </p>
                        <p>{f.message}</p>
                        {f.reviewNote && (
                          <p className="text-muted-foreground">Catatan: {f.reviewNote}</p>
                        )}
                        {f.status === "OPEN" && (
                          <form action={acceptFlagAction} className="mt-2 flex gap-2">
                            <input type="hidden" name="submissionId" value={submission.id} />
                            <input type="hidden" name="resultId" value={f.id} />
                            <Input
                              name="note"
                              placeholder="Catatan (opsional)"
                              aria-label={`Catatan terima flag ${q.label}`}
                              className="bg-card h-8"
                            />
                            <Button type="submit" size="sm" variant="outline">
                              Terima
                            </Button>
                          </form>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </section>
        );
      })}

      <section className="box space-y-3">
        <h2 className="font-semibold">Riwayat versi</h2>
        {snaps.length === 0 && (
          <p className="text-muted-foreground text-sm">Belum ada versi terkirim.</p>
        )}
        <ul className="divide-y text-sm">
          {snaps.map((s) => (
            <li key={s.id} className="py-1.5">
              <b>Putaran {s.revisionRound}</b>{" "}
              <span className="text-muted-foreground">
                — {formatWib(s.submittedAt)} oleh {s.submittedBy.fullName}
              </span>
            </li>
          ))}
        </ul>
        {snaps.length > 1 && (
          <form className="flex flex-wrap items-end gap-2 text-sm">
            <Label htmlFor="a">Bandingkan putaran</Label>
            <select
              id="a"
              name="a"
              defaultValue={String(snapA?.revisionRound)}
              className="h-8 rounded-md border px-2"
            >
              {snaps.map((s) => (
                <option key={s.id}>{s.revisionRound}</option>
              ))}
            </select>
            <Label htmlFor="b">dengan</Label>
            <select
              id="b"
              name="b"
              defaultValue={String(snapB?.revisionRound)}
              className="h-8 rounded-md border px-2"
            >
              {snaps.map((s) => (
                <option key={s.id}>{s.revisionRound}</option>
              ))}
            </select>
            <Button type="submit" size="sm" variant="outline">
              Bandingkan
            </Button>
          </form>
        )}
        {diff && snapA && snapB && (
          <table className="w-full text-sm" data-testid="version-compare">
            <thead className="text-muted-foreground text-left">
              <tr>
                <th className="py-1">Soal</th>
                <th>Putaran {snapA.revisionRound}</th>
                <th>Putaran {snapB.revisionRound}</th>
              </tr>
            </thead>
            <tbody>
              {diff.map((d) => {
                const q = questions.find((x) => x.id === d.questionId)!;
                return (
                  <tr
                    key={d.questionId}
                    className={d.changed ? "border-t bg-amber-50 font-medium" : "border-t"}
                    data-changed={d.changed}
                  >
                    <td className="py-1">
                      {q.label}
                      {d.changed && <span className="sr-only"> (berubah)</span>}
                    </td>
                    <td>{formatAnswer(q, d.before) || "–"}</td>
                    <td>{formatAnswer(q, d.after) || "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <RecordHistory
        targets={[
          { table: "submissions", ids: [submission.id] },
          { table: "revision_requests", ids: submission.revisionRequests.map((r) => r.id) },
          { table: "validation_results", ids: submission.validationResults.map((v) => v.id) },
        ]}
        labels={{
          submissions: "kiriman",
          revision_requests: "permintaan revisi",
          validation_results: "flag validasi",
        }}
        returnTo={`/admin/verifikasi/${submission.id}`}
        role={user.role}
      />
    </div>
  );
}
