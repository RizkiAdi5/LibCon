import Link from "next/link";
import type { ReactNode } from "react";
import { prisma } from "@/lib/db/client";
import { requireRole } from "@/lib/auth/guard";
import { formatWib } from "@/lib/date";
import { Button } from "@/components/ui/button";
import { FlashMessage } from "@/components/flash-message";
import { STATUS_PILL } from "@/lib/accountStatus";
import { cn } from "@/lib/utils";
import {
  DISABLE_SECOND_ACCOUNT,
  type DisableSecondAccountChange,
} from "@/lib/validation/accountRequest";
import {
  approveAccountRequestAction,
  rejectAccountRequestAction,
  reviewDisableRequestAction,
} from "./actions";

function SectionHeader({ title, hint, count }: { title: string; hint: string; count: number }) {
  return (
    <div>
      <h2 className="flex items-center gap-2 font-semibold">
        {title}
        <span
          className={cn(
            STATUS_PILL,
            count ? "bg-amber-100 text-amber-800" : "bg-muted text-muted-foreground",
          )}
        >
          {count} menunggu
        </span>
      </h2>
      <p className="text-muted-foreground text-sm">{hint}</p>
    </div>
  );
}

/** Kartu satu permintaan: lembaga + waktu di atas, isi di tengah, tombol keputusan di bawah. */
function RequestCard({
  institution,
  institutionId,
  requestedBy,
  createdAt,
  children,
  actions,
}: {
  institution: { libraryName: string; npp: string | null };
  institutionId: string;
  requestedBy: string;
  createdAt: Date;
  children: ReactNode;
  actions: ReactNode;
}) {
  return (
    <li className="box space-y-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <Link href={`/admin/peserta/${institutionId}`} className="hover:text-brand font-semibold">
            {institution.libraryName}
          </Link>
          <span className="text-muted-foreground ml-2 text-xs">
            {institution.npp ? `NPP ${institution.npp}` : "NPP belum diisi"}
          </span>
        </div>
        <span className="text-muted-foreground text-xs">
          Diajukan {requestedBy} · {formatWib(createdAt)}
        </span>
      </div>
      {children}
      <div className="flex flex-wrap items-start gap-3 border-t pt-3">{actions}</div>
    </li>
  );
}

function Reason({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <p className="text-muted-foreground text-xs">{label}</p>
      <p className="bg-muted/60 mt-0.5 rounded-md px-3 py-2">{text}</p>
    </div>
  );
}

const rejectBox = "min-h-9 flex-1 rounded-md border p-2 text-sm";

export default async function PermintaanAkunPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const { ok, error } = await searchParams;
  const [requests, disableRequests] = await Promise.all([
    prisma.accountRequest.findMany({
      where: { status: "PENDING" },
      orderBy: { createdAt: "asc" },
      include: { institution: true, requestedBy: true },
    }),
    prisma.institutionChangeRequest.findMany({
      where: { status: "PENDING", changes: { path: ["type"], equals: DISABLE_SECOND_ACCOUNT } },
      orderBy: { createdAt: "asc" },
      include: { institution: true, requestedBy: true },
    }),
  ]);

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Permintaan Akun</h1>
        <p className="text-muted-foreground text-sm">
          Permintaan dari lembaga peserta yang menunggu keputusan admin. Yang paling lama diajukan
          tampil paling atas.
        </p>
      </div>
      <FlashMessage ok={ok} error={error} />

      <section className="space-y-3">
        <SectionHeader
          title="Akun kedua baru"
          hint="Setujui untuk mengirim link aktivasi ke email pengisi kedua. Tolak wajib disertai alasan."
          count={requests.length}
        />
        {requests.length === 0 ? (
          <p className="box text-muted-foreground text-sm">Tidak ada permintaan yang menunggu.</p>
        ) : (
          <ul className="space-y-3">
            {requests.map((r) => (
              <RequestCard
                key={r.id}
                institution={r.institution}
                institutionId={r.institutionId}
                requestedBy={r.requestedBy.username}
                createdAt={r.createdAt}
                actions={
                  <>
                    <form action={approveAccountRequestAction}>
                      <input type="hidden" name="requestId" value={r.id} />
                      <Button type="submit" size="sm">
                        Setujui {r.fullName}
                      </Button>
                    </form>
                    <form
                      action={rejectAccountRequestAction}
                      className="flex min-w-72 flex-1 items-start gap-2"
                    >
                      <input type="hidden" name="requestId" value={r.id} />
                      <textarea
                        name="reason"
                        required
                        rows={1}
                        aria-label={`Alasan penolakan ${r.fullName}`}
                        placeholder="Alasan penolakan (wajib, dikirim ke pengaju)"
                        className={rejectBox}
                      />
                      <Button type="submit" variant="destructive" size="sm">
                        Tolak
                      </Button>
                    </form>
                  </>
                }
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="text-muted-foreground text-xs">Pengisi kedua</p>
                    <p className="font-medium">{r.fullName}</p>
                    <p className="text-muted-foreground">{r.email}</p>
                  </div>
                  <Reason label="Alasan" text={r.reason} />
                </div>
              </RequestCard>
            ))}
          </ul>
        )}
      </section>

      {/* FR-05.08 */}
      <section className="space-y-3">
        <SectionHeader
          title="Nonaktifkan akun kedua"
          hint="Menyetujui langsung menonaktifkan akun kedua dan mengakhiri sesinya. Tolak wajib disertai catatan."
          count={disableRequests.length}
        />
        {disableRequests.length === 0 ? (
          <p className="box text-muted-foreground text-sm">Tidak ada permintaan yang menunggu.</p>
        ) : (
          <ul className="space-y-3">
            {disableRequests.map((r) => {
              const change = r.changes as DisableSecondAccountChange;
              return (
                <RequestCard
                  key={r.id}
                  institution={r.institution}
                  institutionId={r.institutionId}
                  requestedBy={r.requestedBy.username}
                  createdAt={r.createdAt}
                  actions={
                    <>
                      <form action={reviewDisableRequestAction}>
                        <input type="hidden" name="requestId" value={r.id} />
                        <input type="hidden" name="decision" value="approve" />
                        <Button type="submit" size="sm">
                          Nonaktifkan {change.username}
                        </Button>
                      </form>
                      <form
                        action={reviewDisableRequestAction}
                        className="flex min-w-72 flex-1 items-start gap-2"
                      >
                        <input type="hidden" name="requestId" value={r.id} />
                        <input type="hidden" name="decision" value="reject" />
                        <textarea
                          name="note"
                          required
                          rows={1}
                          aria-label={`Catatan penolakan ${change.username}`}
                          placeholder="Catatan penolakan (wajib, tampil di portal peserta)"
                          className={rejectBox}
                        />
                        <Button type="submit" variant="destructive" size="sm">
                          Tolak
                        </Button>
                      </form>
                    </>
                  }
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <p className="text-muted-foreground text-xs">
                        Akun yang diminta dinonaktifkan
                      </p>
                      <p className="font-medium">{change.username}</p>
                    </div>
                    <Reason label="Alasan" text={r.reason ?? "–"} />
                  </div>
                </RequestCard>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
