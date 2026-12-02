"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { SurveyForm } from "@/components/survey/survey-form";
import type { SurveyDefinition } from "@/lib/surveyDefinition";
import { validateAnswers, type Answers } from "@/lib/validation/engine";

/** FR-06.09: uji coba isi + lihat pesan validasi, tanpa menyimpan apa pun. */
export function Preview({ definition, institutionType }: { definition: SurveyDefinition; institutionType: { id: string; code: string } | null }) {
  const [answers, setAnswers] = useState<Answers>({});
  const { issues } = validateAnswers({
    questions: definition.sections.flatMap((s) => s.questions),
    rules: definition.rules,
    conditions: definition.conditions,
    answers,
    institutionTypeId: institutionType?.id ?? null,
    institutionTypeCode: institutionType?.code ?? null,
  });
  const blocked = issues.some((i) => i.severity === "BLOCK");

  return (
    <div className="space-y-4">
      <SurveyForm definition={definition} institutionType={institutionType} answers={answers} onChange={(key, value) => setAnswers((a) => ({ ...a, [key]: value }))} />
      <div className="box sticky bottom-4 flex flex-wrap items-center justify-between gap-3 py-4 shadow-md">
        <p className="text-sm text-muted-foreground">{blocked ? "Peserta belum bisa mengirim — masih ada masalah Blokir." : "Peserta sudah bisa mengirim."}</p>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={() => setAnswers({})}>
            Kosongkan isian
          </Button>
          {/* pratinjau: hanya menunjukkan apakah peserta bisa mengirim */}
          <Button type="button" disabled={blocked}>
            Kirim (pratinjau)
          </Button>
        </div>
      </div>
    </div>
  );
}
