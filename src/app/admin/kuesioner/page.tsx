import Link from "next/link";
import { prisma } from "@/lib/db/client";
import { requireRole } from "@/lib/auth/guard";
import { PERIOD_STATUS } from "@/lib/period";
import { Button, buttonVariants } from "@/components/ui/button";
import { FlashMessage } from "@/components/flash-message";
import { ActionIcon } from "@/components/action-icon";
import { cn } from "@/lib/utils";
import { createQuestionnaireAction } from "./actions";

const pill = "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium";

export default async function KuesionerPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const { ok, error } = await searchParams;
  const periods = await prisma.surveyPeriod.findMany({
    where: { deletedAt: null },
    orderBy: [{ year: "desc" }, { opensAt: "desc" }],
    include: {
      questionnaire: { include: { _count: { select: { questions: { where: { deletedAt: null } }, sections: { where: { deletedAt: null } } } } } },
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Kuesioner</h1>
        <p className="text-sm text-muted-foreground">Satu kuesioner per periode. Buka builder untuk menyusun bagian dan soal.</p>
      </div>
      <FlashMessage ok={ok} error={error} />

      {periods.length === 0 ? (
        <div className="box max-w-4xl text-sm text-muted-foreground">
          Belum ada periode. Buat periode dulu di menu{" "}
          <Link href="/admin/periode" className="font-medium text-brand hover:underline">
            Periode
          </Link>
          .
        </div>
      ) : (
        <div className="box max-w-5xl">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th>Periode</th>
                <th>Status periode</th>
                <th>Kuesioner</th>
                <th className="text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {periods.map((p) => {
                const q = p.questionnaire;
                return (
                  <tr key={p.id}>
                    <td>
                      <div className="font-medium">{p.name}</div>
                      <div className="text-xs text-muted-foreground">Tahun {p.year}</div>
                    </td>
                    <td>
                      <span className={cn(pill, "bg-muted", PERIOD_STATUS[p.status].className)}>{PERIOD_STATUS[p.status].label}</span>
                    </td>
                    <td>
                      {q ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={cn(pill, q.status === "PUBLISHED" ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800")}>
                            {q.status === "PUBLISHED" ? "Terbit" : "Draf"}
                          </span>
                          <span className="text-muted-foreground">
                            {q._count.sections} bagian · {q._count.questions} soal
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">Belum ada</span>
                      )}
                    </td>
                    <td className="text-right">
                      {q ? (
                        <Link href={`/admin/kuesioner/${p.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                          <ActionIcon label="Ubah" />
                          Buka builder
                        </Link>
                      ) : (
                        p.status !== "ARCHIVED" && (
                          <form action={createQuestionnaireAction} className="inline">
                            <input type="hidden" name="periodId" value={p.id} />
                            <Button type="submit" size="sm" aria-label={`Buat kuesioner ${p.name}`}>
                              Buat kuesioner
                            </Button>
                          </form>
                        )
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
