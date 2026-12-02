import Link from "next/link";
import { prisma } from "@/lib/db/client";
import { requireRole } from "@/lib/auth/guard";
import { formatWib } from "@/lib/date";
import { Button, buttonVariants } from "@/components/ui/button";
import { ActionIcon } from "@/components/action-icon";
import { FlashMessage } from "@/components/flash-message";
import { SCHEME_STATUS } from "@/lib/scoringData";
import { cn } from "@/lib/utils";
import { copySchemeAction, createSchemeAction } from "./actions";

const pill = "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium";

/** FR-09.01 + FR-09.12: skema per periode (beberapa versi, satu Aktif), salin dari periode lalu. */
export default async function SkoringPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const user = await requireRole(["ADMIN", "SUPER_ADMIN"]); // Admin lihat saja (PRD §8)
  const { ok, error } = await searchParams;
  const periods = await prisma.surveyPeriod.findMany({
    where: { deletedAt: null, status: { not: "ARCHIVED" } },
    orderBy: [{ year: "desc" }, { opensAt: "desc" }],
    include: { scoringSchemes: { where: { deletedAt: null }, orderBy: { version: "desc" } } },
  });
  const allSchemes = await prisma.scoringScheme.findMany({
    where: { deletedAt: null },
    include: { period: true },
    orderBy: [{ period: { year: "desc" } }, { version: "desc" }],
  });
  const superAdmin = user.role === "SUPER_ADMIN";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Skoring</h1>
        <p className="text-muted-foreground text-sm">
          Satu periode bisa punya beberapa versi skema, tetapi hanya satu yang Aktif dan dipakai
          menghitung skor.
        </p>
      </div>
      <FlashMessage ok={ok} error={error} />

      {periods.length === 0 && (
        <div className="box text-muted-foreground max-w-5xl text-sm">Belum ada periode.</div>
      )}

      {periods.map((p) => (
        <section key={p.id} className="box max-w-5xl space-y-4">
          <h2 className="font-semibold">{p.name}</h2>

          {p.scoringSchemes.length === 0 ? (
            <p className="text-muted-foreground text-sm">Belum ada skema skor.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th>Skema</th>
                  <th>Status</th>
                  <th>Diaktifkan</th>
                  <th className="text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {p.scoringSchemes.map((s) => (
                  <tr key={s.id}>
                    <td className="font-medium">
                      {s.name} v{s.version}
                    </td>
                    <td>
                      <span className={cn(pill, SCHEME_STATUS[s.status].className)}>
                        {SCHEME_STATUS[s.status].label}
                      </span>
                    </td>
                    <td className="text-muted-foreground">
                      {s.activatedAt ? formatWib(s.activatedAt) : "–"}
                    </td>
                    <td className="text-right">
                      <Link
                        href={`/admin/skoring/${s.id}`}
                        className={buttonVariants({ variant: "outline", size: "sm" })}
                      >
                        <ActionIcon label="Buka" />
                        Buka
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {superAdmin && (
            <div className="flex flex-wrap items-start gap-2">
              <form action={createSchemeAction}>
                <input type="hidden" name="periodId" value={p.id} />
                <Button
                  type="submit"
                  size="sm"
                  aria-label={`Buat skema baru (preset 30/70) untuk ${p.name}`}
                >
                  Buat skema baru
                </Button>
              </form>
              {allSchemes.length > 0 && (
                <details>
                  <summary
                    className={buttonVariants({
                      variant: "outline",
                      size: "sm",
                      className: "cursor-pointer list-none",
                    })}
                  >
                    Salin dari skema lain
                  </summary>
                  <form
                    action={copySchemeAction}
                    className="mt-2 flex flex-wrap items-center gap-2"
                  >
                    <input type="hidden" name="periodId" value={p.id} />
                    <select
                      name="sourceId"
                      aria-label={`Skema sumber untuk ${p.name}`}
                      className="h-8 rounded-md border px-2 text-sm"
                    >
                      {allSchemes.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.period.name} — {s.name} v{s.version}
                        </option>
                      ))}
                    </select>
                    <Button type="submit" variant="outline" size="sm">
                      Salin
                    </Button>
                  </form>
                </details>
              )}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
