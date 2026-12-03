import Link from "next/link";
import type { Prisma, UserStatus } from "@prisma/client";
import { prisma } from "@/lib/db/client";
import { requireRole } from "@/lib/auth/guard";
import { getLockoutPolicy } from "@/lib/settings";
import { groupInstitutions } from "@/lib/institutionGroups";
import { Button, buttonVariants } from "@/components/ui/button";
import { ActionIcon } from "@/components/action-icon";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FlashMessage } from "@/components/flash-message";
import { cn } from "@/lib/utils";
import { bulkResendActivationAction } from "./actions";
import { ACCOUNT_STATUS, STATUS_PILL } from "@/lib/accountStatus";

type SearchParams = { q?: string; status?: string; arsip?: string; ok?: string; error?: string };

export default async function PesertaPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const { q = "", status = "", arsip, ok, error } = await searchParams;
  const query = q.trim();
  const accountStatus = status in ACCOUNT_STATUS ? (status as UserStatus) : undefined;
  const showBlocked = status === "BLOCKED";
  const showInactive = arsip === "1";
  const { permanentBlockAfter } = await getLockoutPolicy();

  // FR-03.08: pencarian NPP/nama + filter status akun utama; lembaga nonaktif dipisah (FR-03.10)
  const where: Prisma.InstitutionWhereInput = {
    deletedAt: showInactive ? { not: null } : null,
    ...(query && {
      OR: [
        { npp: { contains: query } },
        { libraryName: { contains: query, mode: "insensitive" } },
        { institutionName: { contains: query, mode: "insensitive" } },
      ],
    }),
    ...(accountStatus && {
      users: { some: { isPrimary: true, deletedAt: null, status: accountStatus } },
    }),
    // FR-04.09: akun (utama atau kedua) yang diblokir karena terlalu banyak salah password
    ...(showBlocked && {
      users: { some: { deletedAt: null, failedLoginCount: { gte: permanentBlockAfter } } },
    }),
  };

  const institutions = await prisma.institution.findMany({
    where,
    orderBy: { libraryName: "asc" },
    include: {
      region: { include: { parent: true } },
      type: true,
      users: { where: { isPrimary: true, deletedAt: null } },
    },
  });

  const groups = groupInstitutions(
    institutions.map((i) => ({
      ...i,
      districtName: i.region?.parent?.name ?? "(tanpa kecamatan)",
      typeName: i.type.name,
      typeSortOrder: i.type.sortOrder,
      primary: i.users[0],
    })),
  );
  const resendable =
    !showInactive && institutions.some((i) => i.users[0]?.status === "PENDING_ACTIVATION");
  const filtered = !!(query || status || showInactive);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Peserta</h1>
          <p className="text-muted-foreground text-sm">
            {institutions.length} lembaga{showInactive ? " nonaktif" : ""}, dikelompokkan per
            kecamatan dan jenis.
          </p>
        </div>
        <Link href="/admin/peserta/baru" className={buttonVariants()}>
          <ActionIcon label="Buat akun peserta" />
          Buat akun peserta
        </Link>
      </div>
      <FlashMessage ok={ok} error={error} />

      <form className="box flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1 space-y-1">
          <Label htmlFor="q">Cari NPP / nama</Label>
          <Input
            id="q"
            name="q"
            defaultValue={query}
            placeholder="Ketik NPP atau nama perpustakaan"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="status">Status akun</Label>
          <select
            id="status"
            name="status"
            defaultValue={accountStatus ?? (showBlocked ? "BLOCKED" : "")}
            className="h-9 rounded-md border px-2 text-sm"
          >
            <option value="">Semua</option>
            {Object.entries(ACCOUNT_STATUS).map(([value, { label }]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
            <option value="BLOCKED">Diblokir (terlalu banyak percobaan gagal)</option>
          </select>
        </div>
        <label className="flex h-9 items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="arsip"
            value="1"
            defaultChecked={showInactive}
            className="accent-brand size-4"
          />
          Tampilkan lembaga nonaktif
        </label>
        <Button type="submit" variant="outline">
          Terapkan
        </Button>
        {filtered && (
          <Link
            href="/admin/peserta"
            className="text-muted-foreground hover:text-foreground flex h-9 items-center text-sm"
          >
            Reset
          </Link>
        )}
      </form>

      {institutions.length === 0 ? (
        <div className="box text-muted-foreground text-sm">
          {filtered ? "Tidak ada lembaga yang cocok dengan filter." : "Belum ada lembaga."}
        </div>
      ) : (
        <form action={bulkResendActivationAction} className="space-y-4">
          {resendable && (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="text-muted-foreground">
                Centang lembaga berstatus Belum aktivasi, lalu:
              </span>
              <Button type="submit" variant="outline" size="sm">
                Kirim ulang aktivasi ke yang dipilih
              </Button>
            </div>
          )}
          {groups.map((district) => (
            <section key={district.districtName} className="box space-y-4">
              <h2 className="font-semibold">
                Kec. {district.districtName}{" "}
                <span className="text-muted-foreground font-normal">({district.count})</span>
              </h2>
              {district.types.map((type) => (
                <div key={type.typeName} className="space-y-1">
                  <h3 className="text-muted-foreground text-sm font-medium">
                    {type.typeName} ({type.count})
                  </h3>
                  <table className="w-full text-sm">
                    <thead className="text-muted-foreground text-left text-xs">
                      <tr>
                        <th className="w-8" aria-label="Pilih" />
                        <th className="w-32">NPP</th>
                        <th>Nama perpustakaan</th>
                        <th>Kelurahan</th>
                        <th className="w-40">Status akun</th>
                      </tr>
                    </thead>
                    <tbody>
                      {type.items.map((i) => {
                        const status = i.primary ? ACCOUNT_STATUS[i.primary.status] : null;
                        const canResend =
                          !showInactive && i.primary?.status === "PENDING_ACTIVATION";
                        return (
                          <tr key={i.id}>
                            <td className="py-2">
                              {canResend && (
                                <input
                                  type="checkbox"
                                  name="institutionId"
                                  value={i.id}
                                  aria-label={`Pilih ${i.libraryName}`}
                                  className="accent-brand size-4"
                                />
                              )}
                            </td>
                            <td className="font-mono text-xs">{i.npp ?? "–"}</td>
                            <td>
                              <Link
                                href={`/admin/peserta/${i.id}`}
                                className="hover:text-brand font-medium"
                              >
                                {i.libraryName}
                              </Link>
                            </td>
                            <td className="text-muted-foreground">
                              {i.region?.name ??
                                (i.profileCompletedAt ? "–" : "Profil belum dilengkapi")}
                            </td>
                            <td>
                              <span
                                className={cn(
                                  STATUS_PILL,
                                  status?.badge ?? "bg-muted text-muted-foreground",
                                )}
                              >
                                {status?.label ?? "Tanpa akun"}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ))}
            </section>
          ))}
        </form>
      )}
    </div>
  );
}
