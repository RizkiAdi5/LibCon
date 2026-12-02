"use client";

import { useState } from "react";
import { AlertCircle, FolderOpen, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import type { SurveyDefinition } from "@/lib/surveyDefinition";
import { DRIVE_URL_ERROR, evidenceKey, isDriveUrl } from "@/lib/answers";
import { isEmpty, validateAnswers, type Answers } from "@/lib/validation/engine";
import { AnswerInput } from "./answer-input";

/** Input link bukti dukung: hanya Google Drive, pesan langsung tampil saat link lain diketik. */
function EvidenceInput({
  id,
  value,
  onChange,
  disabled,
  className,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  const invalid = value.trim() !== "" && !isDriveUrl(value);
  return (
    <>
      <Input
        id={id}
        type="url"
        className={className}
        placeholder="https://drive.google.com/..."
        disabled={disabled}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${id}-err` : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {invalid && (
        <p id={`${id}-err`} className="flex items-start gap-1.5 text-sm text-destructive">
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {DRIVE_URL_ERROR}
        </p>
      )}
    </>
  );
}

/**
 * Form survei:soal sesuai jenis lembaga + logika tampil, pesan validasi di
 * bawah soal, navigasi per bagian dengan progres. Dipakai pratinjau admin
 * (FR-06.09, semua pesan langsung tampil) dan pengisian peserta (M07:
 * Blokir tampil setelah isian ditinggalkan, Flag disembunyikan — FR-07.06).
 */
export function SurveyForm({
  definition,
  institutionType,
  answers,
  onChange,
  disabled,
  participant,
  revisionNotes,
}: {
  definition: SurveyDefinition;
  institutionType: { id: string; code: string } | null;
  answers: Answers;
  onChange: (key: string, value: unknown) => void;
  disabled?: boolean;
  participant?: boolean;
  /** FR-08.07: hanya soal ini (id → catatan admin) yang bisa diubah saat revisi */
  revisionNotes?: Record<string, string>;
}) {
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const questions = definition.sections.flatMap((s) => s.questions);
  const { visible, required, issues: all } = validateAnswers({
    questions,
    rules: definition.rules,
    conditions: definition.conditions,
    answers,
    institutionTypeId: institutionType?.id ?? null,
    institutionTypeCode: institutionType?.code ?? null,
  });
  // FR-07.06: peserta tidak melihat Flag sebelum kirim; Blokir muncul setelah soal ditinggalkan
  const issues = participant ? all.filter((i) => i.severity === "BLOCK" && touched.has(i.questionId)) : all;
  const blocks = all.filter((i) => i.severity === "BLOCK");
  const flags = all.filter((i) => i.severity === "FLAG");
  const shown = questions.filter((q) => visible.has(q.id)); // AC M06: soal tak berlaku tidak dihitung
  const answered = shown.filter((q) => !isEmpty(answers[q.id])).length;

  const sections = definition.sections
    .map((s) => {
      const qs = s.questions.filter((q) => visible.has(q.id));
      const done = qs.filter((q) => !isEmpty(answers[q.id])).length;
      return { section: s, questions: qs, pct: qs.length ? Math.round((done / qs.length) * 100) : 100, hasError: issues.some((i) => qs.some((q) => q.id === i.questionId)) };
    })
    .filter((s) => s.questions.length > 0);

  const totalPct = shown.length ? Math.round((answered / shown.length) * 100) : 0;

  return (
    <div className="max-w-4xl space-y-6">
      {definition.instructions && (
        <div className="box flex gap-3 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
          <div>
            <p className="mb-1 font-medium">Petunjuk pengisian</p>
            <p className="whitespace-pre-line text-muted-foreground">{definition.instructions}</p>
          </div>
        </div>
      )}

      <div className="box space-y-4">
        <div className="space-y-2">
          <p className="text-sm" data-testid="survey-progress">
            <span className="font-medium">Progres:</span> {answered} dari {shown.length} soal terisi ({totalPct}%)
          </p>
          <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${totalPct}%` }} />
          </div>
        </div>

        {/* FR-07.05: navigasi per bagian dengan progres dan penanda bagian yang masih ada error */}
        <nav aria-label="Bagian survei">
          <ul className="flex flex-wrap gap-2 text-sm">
            {sections.map(({ section, pct, hasError }, i) => (
              <li key={section.id}>
                <a
                  href={`#section-${section.id}`}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-full border px-3 py-1 hover:bg-muted",
                    hasError ? "border-destructive/40 bg-destructive/5" : pct === 100 && "border-green-300 bg-green-50",
                  )}
                >
                  <span className="text-xs text-muted-foreground">{i + 1}</span>
                  {section.title} · {pct}%{hasError && <span className="text-destructive">· ada error</span>}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      {sections.map(({ section, questions: sectionQuestions }, sectionIndex) => (
        <section key={section.id} id={`section-${section.id}`} className="box scroll-mt-4 p-0">
          <div className="border-b px-5 py-4">
            <p className="text-xs font-semibold text-brand">Bagian {sectionIndex + 1}</p>
            <h2 className="text-lg font-semibold">{section.title}</h2>
            {section.description && <p className="text-sm text-muted-foreground">{section.description}</p>}
          </div>
          <div className="divide-y">
          {sectionQuestions.map((q, qIndex) => {
            const own = issues.filter((i) => i.questionId === q.id);
            const opened = revisionNotes ? q.id in revisionNotes : true;
            const locked = disabled || !opened;
            const msgId = own.length ? `msg-${q.id}` : undefined;
            return (
              <div
                key={q.id}
                id={`soal-${q.code}`}
                className={cn("flex scroll-mt-4 gap-3 px-5 py-4", own.some((i) => i.severity === "BLOCK") && "bg-destructive/[0.03]", locked && revisionNotes && "opacity-70")}
                data-testid={`question-${q.code}`}
                onBlur={() => !touched.has(q.id) && setTouched((t) => new Set(t).add(q.id))}
              >
                <span className="mt-0.5 w-6 shrink-0 text-right text-sm text-muted-foreground tabular-nums">{qIndex + 1}.</span>
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="space-y-0.5">
                    <Label id={`label-${q.id}`} htmlFor={`q-${q.id}`} className="leading-snug">
                      {q.label}
                      {required.has(q.id) && <span className="text-destructive"> *</span>}
                    </Label>
                    {q.helpText && <p className="text-sm text-muted-foreground">{q.helpText}</p>}
                  </div>
                  {revisionNotes && opened && (
                    <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800" data-testid={`revision-note-${q.code}`}>
                      Perlu direvisi{revisionNotes[q.id] ? `: ${revisionNotes[q.id]}` : ""}
                    </p>
                  )}
                  {revisionNotes && !opened && <p className="text-xs text-muted-foreground">Tidak perlu diubah</p>}
                  <AnswerInput question={q} value={answers[q.id]} onChange={(v) => onChange(q.id, v)} describedBy={msgId} disabled={locked} />
                  {own.length > 0 && (
                    <ul id={msgId} className="space-y-1 text-sm">
                      {own.map((i, n) => (
                        <li
                          key={n}
                          className={cn(
                            "flex items-start gap-1.5 rounded-md px-2.5 py-1.5",
                            i.severity === "BLOCK" ? "bg-destructive/10 text-destructive" : "bg-amber-50 text-amber-800",
                          )}
                        >
                          <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                          <span>
                            {i.severity === "BLOCK" ? "Harus diperbaiki: " : "Perlu dicek: "}
                            {i.message}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {q.hasEvidenceUrl && (
                    <div className="space-y-1 pt-1">
                      <Label htmlFor={`ev-${q.id}`} className="text-xs text-muted-foreground">
                        Link bukti dukung (Google Drive)
                      </Label>
                      <EvidenceInput
                        id={`ev-${q.id}`}
                        className="max-w-md"
                        disabled={locked}
                        value={(answers[evidenceKey("question", q.id)] as string) ?? ""}
                        onChange={(v) => onChange(evidenceKey("question", q.id), v)}
                      />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          </div>
          {section.evidenceLabel && (
            <div className="space-y-2 rounded-b-md border-t bg-muted/40 px-5 py-4">
              <Label htmlFor={`ev-s-${section.id}`} className="flex items-center gap-2">
                <FolderOpen className="size-4 text-muted-foreground" aria-hidden />
                Link bukti dukung bagian {section.title}
                {section.evidenceRequired && <span className="text-destructive"> *</span>}
              </Label>
              <p className="text-sm text-muted-foreground">{section.evidenceLabel}</p>
              <EvidenceInput
                id={`ev-s-${section.id}`}
                disabled={disabled || (!!revisionNotes && !sectionQuestions.some((q) => q.id in revisionNotes))}
                value={(answers[evidenceKey("section", section.id)] as string) ?? ""}
                onChange={(v) => onChange(evidenceKey("section", section.id), v)}
              />
            </div>
          )}
        </section>
      ))}

      {!participant && (
        <div className="box space-y-1 text-sm" data-testid="survey-summary">
          <p>
            <span className={blocks.length ? "text-destructive" : "text-green-700"}>{blocks.length} masalah harus diperbaiki</span> ·{" "}
            <span className="text-amber-700">{flags.length} perlu dicek admin</span>
          </p>
          {blocks.length > 0 && <p className="text-muted-foreground">Tombol Kirim nonaktif sampai semua masalah Blokir diperbaiki.</p>}
        </div>
      )}
    </div>
  );
}
