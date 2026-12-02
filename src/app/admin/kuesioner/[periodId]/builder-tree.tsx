"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { FolderOpen, GripVertical, Plus } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmAction } from "@/components/confirm-action";
import { ActionIcon } from "@/components/action-icon";
import { cn } from "@/lib/utils";
import { deleteQuestionAction, deleteSectionAction, duplicateAction, reorderAction, saveSectionAction } from "../actions";

export type TreeQuestion = { id: string; code: string; label: string; typeLabel: string; isRequired: boolean; appliesTo: string };
export type TreeSection = {
  id: string;
  title: string;
  description: string;
  evidenceLabel: string;
  evidenceRequired: boolean;
  questions: TreeQuestion[];
};

/** Baris yang bisa diseret; pegangan seret diberikan ke isi supaya bisa diletakkan di dalam kartu. */
function Sortable({ id, disabled, label, children }: { id: string; disabled: boolean; label: string; children: (handle: ReactNode) => ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id, disabled });
  const handle = disabled ? null : (
    <button
      type="button"
      {...attributes}
      {...listeners}
      aria-label={`Seret untuk mengurutkan ${label}`}
      className="cursor-grab rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground active:cursor-grabbing"
    >
      <GripVertical className="size-4" aria-hidden />
    </button>
  );
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn(isDragging && "relative z-10 opacity-80")}>
      <div>{children(handle)}</div>
    </li>
  );
}

/** Daftar yang bisa diurutkan; urutan baru langsung disimpan (FR-06.01). */
function SortableList<T extends { id: string }>({
  items,
  locked,
  onReorder,
  labelOf,
  render,
  className,
}: {
  items: T[];
  locked: boolean;
  onReorder: (ids: string[]) => Promise<{ error?: string }>;
  labelOf: (item: T) => string;
  render: (item: T, handle: ReactNode, index: number) => ReactNode;
  className?: string;
}) {
  const [order, setOrder] = useState(items);
  const [error, setError] = useState<string>();
  const [, startTransition] = useTransition();
  const sensors = useSensors(useSensor(PointerSensor), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const previous = order;
    const next = arrayMove(order, order.findIndex((i) => i.id === active.id), order.findIndex((i) => i.id === over.id));
    setOrder(next);
    startTransition(async () => {
      const result = await onReorder(next.map((i) => i.id));
      if (result.error) {
        setOrder(previous);
        setError(result.error);
      } else setError(undefined);
    });
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={order.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <ul className={className}>
          {order.map((item, index) => (
            <Sortable key={item.id} id={item.id} disabled={locked} label={labelOf(item)}>
              {(handle) => render(item, handle, index)}
            </Sortable>
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

function DuplicateButton({ periodId, kind, id, label }: { periodId: string; kind: "section" | "question"; id: string; label: string }) {
  return (
    <form action={duplicateAction}>
      <input type="hidden" name="periodId" value={periodId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="ghost" size="sm" aria-label={label}>
        Duplikat
      </Button>
    </form>
  );
}

const textareaClass = "min-h-16 w-full rounded-md border bg-card p-2 text-sm";

export function SectionFields({ section, published }: { section?: TreeSection; published: boolean }) {
  const p = section?.id ?? "new";
  return (
    <>
      <div className="space-y-1">
        <Label htmlFor={`title-${p}`}>Judul bagian</Label>
        <Input id={`title-${p}`} name="title" defaultValue={section?.title} readOnly={published && !!section} required />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`description-${p}`}>Deskripsi bagian</Label>
        <textarea id={`description-${p}`} name="description" defaultValue={section?.description} className={textareaClass} />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`evidence-${p}`}>Petunjuk link bukti dukung bagian (format folder dari pusat)</Label>
        <textarea id={`evidence-${p}`} name="evidenceLabel" defaultValue={section?.evidenceLabel} className={textareaClass} />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="evidenceRequired" defaultChecked={section?.evidenceRequired} disabled={published && !!section} />
        Link bukti dukung bagian ini wajib diisi
      </label>
    </>
  );
}

function QuestionRow({ periodId, q, handle, index, published }: { periodId: string; q: TreeQuestion; handle: ReactNode; index: number; published: boolean }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3 hover:bg-muted/40">
      {handle}
      <span className="w-6 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{index + 1}.</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{q.label}</p>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">{q.code}</code>
          <span>
            {q.typeLabel}
            {q.isRequired ? ", wajib" : ""}, berlaku: {q.appliesTo}
          </span>
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Link
          href={`/admin/kuesioner/${periodId}/soal/${q.id}`}
          aria-label={published ? "Lihat / ubah teks bantuan" : "Ubah"}
          className={buttonVariants({ variant: "ghost", size: "sm" })}
        >
          <ActionIcon label={published ? "Lihat" : "Ubah"} />
          {published ? "Lihat" : "Ubah"}
        </Link>
        {!published && <DuplicateButton periodId={periodId} kind="question" id={q.id} label={`Duplikat ${q.code}`} />}
        {!published && (
          <ConfirmAction
            action={deleteQuestionAction}
            fields={{ periodId, questionId: q.id }}
            label="Hapus"
            confirmLabel={`Ya, hapus ${q.code}`}
            impact="Soal ini dihapus dari kuesioner."
            size="sm"
          />
        )}
      </div>
    </div>
  );
}

export function BuilderTree({
  periodId,
  sections,
  published,
}: {
  periodId: string;
  sections: TreeSection[];
  published: boolean;
}) {
  return (
    <SortableList
      // key: urutan/isi baru dari server (setelah simpan/hapus) me-reset state lokal
      key={sections.map((s) => s.id + s.questions.length).join()}
      items={sections}
      locked={published}
      labelOf={(s) => s.title}
      onReorder={(ids) => reorderAction(periodId, "section", ids)}
      className="space-y-4"
      render={(section, handle, index) => (
        <section className="rounded-md bg-card shadow-xs">
          {/* Kepala bagian */}
          <div className="flex flex-wrap items-start justify-between gap-3 border-b p-4">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              {handle}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-brand/10 px-2 py-0.5 text-xs font-semibold text-brand">Bagian {index + 1}</span>
                  <h2 className="font-semibold">{section.title}</h2>
                  <span className="text-xs text-muted-foreground">{section.questions.length} soal</span>
                </div>
                {section.description && <p className="text-sm text-muted-foreground">{section.description}</p>}
                {section.evidenceLabel && (
                  <p className="mt-2 flex items-start gap-2 rounded-md bg-muted/60 px-3 py-2 text-sm">
                    <FolderOpen className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span>
                      Bukti dukung{section.evidenceRequired ? " (wajib)" : ""}: {section.evidenceLabel}
                    </span>
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-start gap-1">
              <details className="relative">
                <summary className={buttonVariants({ variant: "ghost", size: "sm", className: "cursor-pointer list-none" })}>
                  <ActionIcon label="Ubah" />
                  Ubah bagian
                </summary>
                <form action={saveSectionAction} className="absolute right-0 z-20 mt-2 w-80 space-y-3 rounded-md border bg-card p-4 shadow-lg">
                  <input type="hidden" name="periodId" value={periodId} />
                  <input type="hidden" name="sectionId" value={section.id} />
                  <SectionFields section={section} published={published} />
                  <Button type="submit" size="sm">
                    Simpan bagian
                  </Button>
                </form>
              </details>
              {!published && <DuplicateButton periodId={periodId} kind="section" id={section.id} label={`Duplikat bagian ${section.title}`} />}
              {!published && (
                <ConfirmAction
                  action={deleteSectionAction}
                  fields={{ periodId, sectionId: section.id }}
                  label="Hapus bagian"
                  confirmLabel={`Ya, hapus ${section.title}`}
                  impact={`Bagian ini dan ${section.questions.length} soal di dalamnya dihapus dari kuesioner.`}
                  size="sm"
                />
              )}
            </div>
          </div>

          {/* Daftar soal */}
          {section.questions.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">Belum ada soal di bagian ini.</p>
          ) : (
            <SortableList
              items={section.questions}
              locked={published}
              labelOf={(q) => q.code}
              onReorder={(ids) => reorderAction(periodId, "question", ids)}
              className="divide-y"
              render={(q, qHandle, qIndex) => <QuestionRow periodId={periodId} q={q} handle={qHandle} index={qIndex} published={published} />}
            />
          )}

          {!published && (
            <div className="border-t p-3">
              <Link
                href={`/admin/kuesioner/${periodId}/soal/baru?bagian=${section.id}`}
                className={buttonVariants({
                  variant: "outline",
                  size: "sm",
                  className: "w-full border-dashed text-muted-foreground shadow-none hover:text-brand",
                })}
              >
                <Plus aria-hidden />
                Tambah soal di {section.title}
              </Link>
            </div>
          )}
        </section>
      )}
    />
  );
}
