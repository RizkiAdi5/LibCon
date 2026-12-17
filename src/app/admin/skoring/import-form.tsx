"use client";

import { useActionState, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { confirmImportAction, previewImportAction, type ImportState, type ReviewRow } from "./actions";

export type InstitutionOption = { id: string; label: string };

const SKIP = "— Lewati baris ini —";
const fmt2 = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function Problems({ state }: { state: ImportState }) {
  if (state.ok) return <p role="status" className="text-sm text-green-700">{state.ok}</p>;
  if (!state.error) return null;
  return (
    <div className="text-destructive space-y-1 text-sm">
      <p role="alert">{state.error}</p>
      {state.problems && (
        <ul className="max-h-60 list-disc overflow-y-auto pl-5" data-testid="import-problems">
          {state.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Langkah 2: admin memeriksa & menetapkan lembaga LibCon untuk setiap baris pusat sebelum disimpan. */
function Review({ fileName, rows, institutions, onCancel }: { fileName: string; rows: ReviewRow[]; institutions: InstitutionOption[]; onCancel: () => void }) {
  const [state, formAction, pending] = useActionState(confirmImportAction, {} as ImportState);
  const labelOf = useMemo(() => new Map(institutions.map((i) => [i.id, i.label])), [institutions]);
  const idOf = useMemo(() => new Map(institutions.map((i) => [i.label, i.id])), [institutions]);
  const [text, setText] = useState<Record<number, string>>(() =>
    Object.fromEntries(rows.map((r) => [r.line, r.scoredMatch ? SKIP : r.suggestion ? labelOf.get(r.suggestion) ?? "" : ""])),
  );
  const choiceOf = (line: number) => (text[line] === SKIP ? "skip" : idOf.get(text[line] ?? "") ?? null);
  const unresolved = rows.filter((r) => !choiceOf(r.line)).length;
  const payload = JSON.stringify({ fileName, items: rows.map((r) => ({ line: r.line, row: r.row, institutionId: choiceOf(r.line) })) });

  if (state.ok) return <Problems state={state} />;
  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="payload" value={payload} />
      <p className="text-sm">
        <span className="font-medium">{fileName}</span>: {rows.length} baris lolos pemeriksaan format. Periksa lembaga LibCon untuk setiap baris (usulan dari NPSN/nama), ganti bila keliru, atau pilih &ldquo;{SKIP}&rdquo;. Nilai yang sudah disimpan tidak bisa diubah.
      </p>
      <datalist id="lembaga-libcon">
        <option value={SKIP} />
        {institutions.map((i) => (
          <option key={i.id} value={i.label} />
        ))}
      </datalist>
      <div className="max-h-[32rem] overflow-auto">
        <table className="w-full text-sm" data-testid="import-review">
          <thead>
            <tr>
              <th>Baris</th>
              <th>Data pusat</th>
              <th>NPSN</th>
              <th>Indeks Dasar</th>
              <th>Lembaga di LibCon</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const ok = !!choiceOf(r.line);
              return (
                <tr key={r.line} data-line={r.line}>
                  <td>{r.line}</td>
                  <td>
                    {r.row.nm_instansi_lembaga}
                    <span className="text-muted-foreground block text-xs">{r.row.nm_perpustakaan}</span>
                  </td>
                  <td>{r.row.npsn}</td>
                  <td className="tabular-nums">{fmt2.format(Number(r.row.Indeks_Dasar_0_100))}</td>
                  <td>
                    <input
                      list="lembaga-libcon"
                      aria-label={`Lembaga LibCon untuk baris ${r.line}`}
                      value={text[r.line] ?? ""}
                      onChange={(e) => setText((t) => ({ ...t, [r.line]: e.target.value }))}
                      className={`h-8 w-full min-w-64 rounded-md border px-2 ${ok ? "" : "border-destructive"}`}
                    />
                    {!ok && <span className="text-destructive text-xs">Pilih lembaga atau lewati</span>}
                    {r.scoredMatch && <span className="text-muted-foreground block text-xs">{r.scoredMatch} sudah punya nilai pusat (tidak bisa diubah)</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={pending || unresolved > 0}>
          {pending ? "Menyimpan…" : "Simpan data pusat"}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>
          Batal
        </Button>
        {unresolved > 0 && <span className="text-destructive text-sm">{unresolved} baris belum dipetakan</span>}
      </div>
      <Problems state={state} />
    </form>
  );
}

export function ImportScoresForm({ institutions }: { institutions: InstitutionOption[] }) {
  const [state, formAction, pending] = useActionState(previewImportAction, {} as ImportState);
  const [cancelled, setCancelled] = useState<ImportState | null>(null);
  const review = state !== cancelled ? state.review : undefined;

  if (review) return <Review key={review.fileName + review.rows.length} {...review} institutions={institutions} onCancel={() => setCancelled(state)} />;
  return (
    <form action={formAction} className="space-y-2">
      <Label htmlFor="file">File data pusat (.xlsx)</Label>
      <div className="flex flex-wrap items-center gap-2">
        <input id="file" name="file" type="file" accept=".xlsx" required className="text-sm" />
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Memeriksa…" : "Periksa file"}
        </Button>
      </div>
      {state !== cancelled && <Problems state={state} />}
    </form>
  );
}
