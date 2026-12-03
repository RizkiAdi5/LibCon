import { notFound } from "next/navigation";
import { Eye } from "lucide-react";
import { z } from "zod";
import { prisma } from "@/lib/db/client";
import { requireRole } from "@/lib/auth/guard";
import { loadSurveyDefinition } from "@/lib/surveyDefinition";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Preview } from "./preview";

export default async function PratinjauPage({
  params,
  searchParams,
}: {
  params: Promise<{ periodId: string }>;
  searchParams: Promise<{ jenis?: string }>;
}) {
  await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const [{ periodId }, { jenis }] = await Promise.all([params, searchParams]);
  if (!z.uuid().safeParse(periodId).success) notFound();
  const questionnaire = await prisma.questionnaire.findFirst({ where: { periodId, deletedAt: null, period: { deletedAt: null } } });
  if (!questionnaire) notFound();

  const [definition, types] = await Promise.all([
    loadSurveyDefinition(questionnaire.id),
    prisma.institutionType.findMany({ where: { deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
  ]);
  const type = types.find((t) => t.id === jenis) ?? types[0] ?? null;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Pratinjau sebagai peserta</p>
          <h1 className="text-xl font-semibold">{definition.title}</h1>
        </div>
        <form className="flex items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor="jenis">Lihat sebagai jenis</Label>
            <select id="jenis" name="jenis" defaultValue={type?.id} className="h-9 min-w-56 rounded-md border bg-card px-2 text-sm">
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" variant="outline">
            Tampilkan
          </Button>
        </form>
      </div>
      <p className="flex items-center gap-2 rounded-md border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
        <Eye className="size-4 shrink-0" aria-hidden />
        Mode pratinjau: semua pesan validasi langsung tampil dan isian di halaman ini tidak disimpan.
      </p>
      {/* key: ganti jenis = mulai isian baru */}
      <Preview key={type?.id} definition={definition} institutionType={type ? { id: type.id, code: type.code } : null} />
    </div>
  );
}
