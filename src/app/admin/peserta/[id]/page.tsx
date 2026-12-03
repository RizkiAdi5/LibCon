import { notFound } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db/client";
import { requireRole } from "@/lib/auth/guard";
import { formatWib } from "@/lib/date";
import { FlashMessage } from "@/components/flash-message";
import { ConfirmAction } from "@/components/confirm-action";
import { Button } from "@/components/ui/button";
import { getLockoutPolicy } from "@/lib/settings";
import { isPermanentlyBlocked } from "@/lib/auth/loginThrottle";
import { cn } from "@/lib/utils";
import { accountAction, resendActivationAction, setInstitutionActiveAction } from "../actions";
import { loadInstitutionFormOptions } from "../form-options";
import { InstitutionForm } from "../institution-form";
import { ACCOUNT_STATUS, STATUS_PILL } from "@/lib/accountStatus";
import { ACTIVITY_LABEL } from "@/lib/activityLog";
import { RecordHistory } from "@/components/record-history";

export default async function DetailPesertaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const user = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const [{ id }, { ok, error }] = await Promise.all([params, searchParams]);

  if (!z.uuid().safeParse(id).success) notFound();
  const institution = await prisma.institution.findUnique({
    where: { id },
    include: {
      region: { include: { parent: true } },
      type: true,
      users: { where: { deletedAt: null }, orderBy: { isPrimary: "desc" } },
    },
  });
  if (!institution) notFound();

  const [{ types, districts }, lockoutPolicy] = await Promise.all([
    loadInstitutionFormOptions({
      typeId: institution.typeId,
      regionId: institution.regionId ?? "",
    }),
    getLockoutPolicy(),
  ]);
  const now = new Date();
  const isInactive = Boolean(institution.deletedAt);

  const userIds = institution.users.map((u) => u.id);
  const usernameOf = new Map(institution.users.map((u) => [u.id, u.username]));
  const [activities, emails, submissions] = await Promise.all([
    prisma.activityLog.findMany({
      where: { userId: { in: userIds } },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.emailLog.findMany({
      where: { institutionId: institution.id },
      include: { template: true },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.submission.findMany({
      where: { institutionId: institution.id },
      include: { period: true, revisionRequests: true },
    }),
  ]);
  const timeline = [
    ...activities.map((a) => ({
      at: a.createdAt,
      text: `${ACTIVITY_LABEL[a.activity] ?? a.activity} (${usernameOf.get(a.userId!) ?? "-"})`,
    })),
    ...emails.map((e) => ({
      at: e.createdAt,
      text: `Email ${e.template.key.toLowerCase().replace(/_/g, " ")} ke ${e.toEmail} — ${e.status === "SENT" ? "terkirim" : e.status === "FAILED" ? "gagal" : e.status.toLowerCase()}`,
    })),
    ...submissions.flatMap((s) => [
      ...(s.lastSavedAt
        ? [{ at: s.lastSavedAt, text: `Terakhir menyimpan isian ${s.period.name}` }]
        : []),
      ...(s.firstSubmittedAt
        ? [{ at: s.firstSubmittedAt, text: `Mengirim survei ${s.period.name}` }]
        : []),
      ...(s.lastSubmittedAt && s.lastSubmittedAt.getTime() !== s.firstSubmittedAt?.getTime()
        ? [{ at: s.lastSubmittedAt, text: `Mengirim ulang survei ${s.period.name}` }]
        : []),
      ...s.revisionRequests.map((r) => ({
        at: r.createdAt,
        text: `Revisi putaran ${r.round} dibuka (${s.period.name})`,
      })),
      ...(s.verifiedAt
        ? [{ at: s.verifiedAt, text: `Kiriman ${s.period.name} diverifikasi` }]
        : []),
    ]),
  ]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, 60);

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold">{institution.libraryName}</h1>
            <span
              className={cn(
                STATUS_PILL,
                isInactive ? "bg-red-100 text-red-800" : "bg-green-100 text-green-800",
              )}
            >
              {isInactive ? "Lembaga nonaktif" : "Lembaga aktif"}
            </span>
          </div>
          <p className="text-muted-foreground text-sm">
            {[
              institution.npp ? `NPP ${institution.npp}` : "NPP belum diisi",
              institution.type.name,
              institution.region
                ? `${institution.region.name}, Kec. ${institution.region.parent?.name ?? "-"}`
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {isInactive && (
            <p className="text-destructive text-sm">
              Nonaktif sejak {formatWib(institution.deletedAt!)}
            </p>
          )}
        </div>
        {/* status lembaga: nonaktifkan / pulihkan */}
        {isInactive ? (
          <form action={setInstitutionActiveAction}>
            <input type="hidden" name="id" value={institution.id} />
            <input type="hidden" name="active" value="true" />
            <Button type="submit">Pulihkan lembaga</Button>
          </form>
        ) : (
          <ConfirmAction
            action={setInstitutionActiveAction}
            fields={{ id: institution.id, active: "false" }}
            label="Nonaktifkan lembaga"
            confirmLabel={`Ya, nonaktifkan ${institution.libraryName}`}
            impact="Semua akun lembaga ini langsung keluar dan tidak bisa login, dan lembaga tidak masuk report default. Data tetap tersimpan dan bisa dipulihkan."
          />
        )}
      </div>
      <FlashMessage ok={ok} error={error} />

      <section className="box space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Akun</h2>
          {!isInactive &&
            institution.users.some((u) => u.isPrimary && u.status === "PENDING_ACTIVATION") && (
              <form action={resendActivationAction}>
                <input type="hidden" name="institutionId" value={institution.id} />
                <Button type="submit" variant="outline" size="sm">
                  Kirim ulang aktivasi
                </Button>
              </form>
            )}
        </div>
        {institution.users.length === 0 ? (
          <p className="text-muted-foreground text-sm">Belum ada akun.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-muted-foreground text-left text-xs">
              <tr>
                <th className="py-1">Username</th>
                <th>Email</th>
                <th>Status</th>
                <th className="text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {institution.users.map((account) => {
                const blocked = isPermanentlyBlocked(account.failedLoginCount, lockoutPolicy);
                const lockedUntil =
                  account.lockedUntil && account.lockedUntil > now ? account.lockedUntil : null;
                const button = (action: string, label: string) => (
                  <form action={accountAction}>
                    <input type="hidden" name="userId" value={account.id} />
                    <input type="hidden" name="action" value={action} />
                    <Button type="submit" variant="outline" size="sm">
                      {label}
                    </Button>
                  </form>
                );
                return (
                  <tr key={account.id} className="align-top">
                    <td className="py-2">
                      <span className="font-medium">{account.username}</span>
                      <p className="text-muted-foreground text-xs">
                        {account.isPrimary ? "Akun utama" : "Akun kedua"}
                      </p>
                    </td>
                    <td className="py-2">{account.email}</td>
                    <td className="space-y-1 py-2">
                      <span className={cn(STATUS_PILL, ACCOUNT_STATUS[account.status].badge)}>
                        {ACCOUNT_STATUS[account.status].label}
                      </span>
                      {blocked && (
                        <p className="text-destructive text-xs">
                          Diblokir: terlalu banyak percobaan gagal
                        </p>
                      )}
                      {!blocked && lockedUntil && (
                        <p className="text-xs text-amber-700">
                          Terkunci sampai {formatWib(lockedUntil)}
                        </p>
                      )}
                    </td>
                    <td className="py-2">
                      <div className="flex flex-wrap justify-end gap-2">
                        {account.status === "ACTIVE" && button("reset-password", "Reset password")}
                        {(blocked || lockedUntil) && button("unblock", "Buka blokir")}
                        {account.status === "DISABLED" ? (
                          button("enable", "Aktifkan kembali")
                        ) : (
                          <ConfirmAction
                            action={accountAction}
                            fields={{ userId: account.id, action: "disable" }}
                            label="Nonaktifkan akun"
                            confirmLabel={`Ya, nonaktifkan ${account.username}`}
                            impact="Akun ini langsung keluar dan tidak bisa login sampai diaktifkan kembali."
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section className="box space-y-4">
        <h2 className="font-semibold">Data lembaga</h2>
        <InstitutionForm
          types={types}
          districts={districts}
          canEditNpp={user.role === "SUPER_ADMIN"}
          initial={{
            id: institution.id,
            npp: institution.npp ?? "",
            npsn: institution.npsn ?? "",
            libraryName: institution.libraryName,
            institutionName: institution.institutionName,
            typeId: institution.typeId,
            districtId: institution.region?.parentId ?? "",
            villageId: institution.regionId ?? "",
            address: institution.address ?? "",
            headName: institution.headName ?? "",
            picName: institution.picName ?? "",
            officialEmail: institution.officialEmail,
            whatsapp: institution.whatsapp ?? "",
          }}
        />
      </section>

      {/* FR-10.07: timeline aktivitas (aktivasi, login, simpan, kirim, revisi, email) */}
      <section className="box space-y-3">
        <h2 className="font-semibold">Timeline aktivitas</h2>
        {timeline.length === 0 && (
          <p className="text-muted-foreground text-sm">Belum ada aktivitas.</p>
        )}
        <ol className="max-h-96 divide-y overflow-y-auto text-sm" data-testid="timeline">
          {timeline.map((t, i) => (
            <li key={i} className="flex flex-wrap gap-x-4 py-1.5">
              <span className="text-muted-foreground w-40 shrink-0 tabular-nums">
                {formatWib(t.at)}
              </span>
              <span className="flex-1">{t.text}</span>
            </li>
          ))}
        </ol>
      </section>

      <RecordHistory
        targets={[
          { table: "institutions", ids: [institution.id] },
          { table: "users", ids: userIds },
        ]}
        labels={{ institutions: "data lembaga", users: "akun" }}
        returnTo={`/admin/peserta/${institution.id}`}
        role={user.role}
      />
    </div>
  );
}
