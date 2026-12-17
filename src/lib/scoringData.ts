import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma, type Db } from "./db/client";
import { FINAL_CODE, INDEX_CODE, pickCategory, rankBy, SCORE_PARTS, type PusatRow, type StaticScore } from "./staticScore";

/**
 * Periode tempat nilai pusat dicatat — hanya penanda kapan data diinput (keputusan user 2026-12-17),
 * admin tidak memilihnya: periode OPEN, kalau tidak ada periode belum diarsip terbaru, lalu periode terbaru.
 */
export async function currentScorePeriod() {
  const periods = await prisma.surveyPeriod.findMany({ where: { deletedAt: null }, orderBy: [{ opensAt: "desc" }] });
  return periods.find((p) => p.status === "OPEN") ?? periods.find((p) => p.status !== "ARCHIVED") ?? periods[0] ?? null;
}

/**
 * Skema statis periode: satu skema ACTIVE dengan node tetap (indeks, dimensi, subdimensi) TANPA rumus,
 * hanya wadah nilai dari penilaian pusat. Skema ACTIVE lama (era rumus) dipakai ulang; node yang belum
 * ada ditambahkan, kategori dibuat dari nilai kelulusan periode bila belum ada.
 */
export async function ensureStaticScheme(tx: Db, periodId: string, actorId: string) {
  const period = await tx.surveyPeriod.findUniqueOrThrow({ where: { id: periodId } });
  const include = { nodes: { where: { deletedAt: null } }, categories: { where: { deletedAt: null } } } as const;
  let scheme = await tx.scoringScheme.findFirst({ where: { periodId, status: "ACTIVE", deletedAt: null }, include });
  if (!scheme) {
    const version = (await tx.scoringScheme.count({ where: { periodId } })) + 1;
    scheme = await tx.scoringScheme.create({
      data: { periodId, name: "Nilai penilaian pusat (IPLM)", version, status: "ACTIVE", activatedAt: new Date(), createdBy: actorId },
      include,
    });
  }

  const wanted = [
    { code: INDEX_CODE, name: "Indeks Dasar", level: "INDEX" as const },
    { code: FINAL_CODE, name: "Indeks Final", level: "INDEX" as const },
    ...SCORE_PARTS,
  ];
  const have = new Set(scheme.nodes.map((n) => n.code));
  const hasRoot = scheme.nodes.some((n) => n.isRoot);
  const missing = wanted.filter((w) => !have.has(w.code));
  if (missing.length) {
    await tx.scoreNode.createMany({
      data: missing.map((w) => ({
        schemeId: scheme.id,
        code: w.code,
        name: w.name,
        level: w.level,
        isRoot: w.code === INDEX_CODE && !hasRoot,
        sortOrder: wanted.indexOf(w),
        createdBy: actorId,
      })),
    });
  }
  const nodes = await tx.scoreNode.findMany({ where: { schemeId: scheme.id, deletedAt: null, code: { in: wanted.map((w) => w.code) } } });

  let categories = scheme.categories;
  if (categories.length === 0) {
    const passing = Number(period.passingScore);
    await tx.scoreCategory.createMany({
      data: [
        { schemeId: scheme.id, name: "Lolos Nasional", minScore: passing, maxScore: 100, color: "#15803d", sortOrder: 0, createdBy: actorId },
        { schemeId: scheme.id, name: "Belum Lolos", minScore: 0, maxScore: Math.max(0, passing - 0.01), color: "#b91c1c", sortOrder: 1, createdBy: actorId },
      ],
    });
    categories = await tx.scoreCategory.findMany({ where: { schemeId: scheme.id, deletedAt: null } });
  }
  return {
    schemeId: scheme.id,
    nodeId: Object.fromEntries(nodes.map((n) => [n.code, n.id])) as Record<string, string>,
    categories: categories.map((c) => ({ id: c.id, minScore: Number(c.minScore), maxScore: Number(c.maxScore) })),
  };
}

/**
 * Simpan nilai penilaian pusat (input manual / impor Excel) sebagai skor BERLAKU, lalu hitung ulang
 * peringkat seluruh periode. Skor lama tetap tersimpan (is_current=false). Lembaga tanpa baris kiriman
 * di periode itu dibuatkan kiriman berstatus Tidak Mengisi (skor pusat tidak bergantung pada pengisian
 * di LibCon). Query dibatch: impor ratusan baris harus muat dalam batas waktu transaksi withDb().
 */
export async function saveStaticScores(tx: Db, periodId: string, entries: { institutionId: string; score: StaticScore; sourceRow?: PusatRow }[], actorId: string) {
  const { schemeId, nodeId, categories } = await ensureStaticScheme(tx, periodId, actorId);
  const institutionIds = entries.map((e) => e.institutionId);

  const existing = await tx.submission.findMany({ where: { periodId, institutionId: { in: institutionIds } }, select: { institutionId: true } });
  const withSubmission = new Set(existing.map((s) => s.institutionId));
  const lacking = institutionIds.filter((id) => !withSubmission.has(id));
  if (lacking.length) {
    await tx.submission.createMany({ data: lacking.map((institutionId) => ({ periodId, institutionId, status: "NOT_SUBMITTED" as const, createdBy: actorId })) });
  }
  const submissions = await tx.submission.findMany({ where: { periodId, institutionId: { in: institutionIds } }, select: { id: true, institutionId: true } });
  const submissionOf = new Map(submissions.map((s) => [s.institutionId, s.id]));

  const now = new Date();
  const run = await tx.scoreRun.create({
    data: { schemeId, mode: "OFFICIAL", status: "DONE", submissionCount: entries.length, triggeredById: actorId, startedAt: now, finishedAt: now, createdBy: actorId },
  });
  await tx.submissionScore.updateMany({ where: { submissionId: { in: [...submissionOf.values()] }, isCurrent: true }, data: { isCurrent: false, updatedBy: actorId } });

  const scores = entries.map((e) => ({
    id: randomUUID(),
    runId: run.id,
    schemeId,
    submissionId: submissionOf.get(e.institutionId)!,
    indexScore: e.score.indexScore,
    categoryId: pickCategory(categories, e.score.indexScore)?.id ?? null,
    isCurrent: true,
    sourceRow: e.sourceRow ?? Prisma.DbNull,
    createdBy: actorId,
  }));
  await tx.submissionScore.createMany({ data: scores });
  await tx.submissionScoreDetail.createMany({
    data: entries.flatMap((e, i) => [
      ...SCORE_PARTS.map((p) => ({ submissionScoreId: scores[i].id, nodeId: nodeId[p.code], normalizedValue: e.score.parts[p.code], createdBy: actorId })),
      { submissionScoreId: scores[i].id, nodeId: nodeId[INDEX_CODE], normalizedValue: e.score.indexScore, createdBy: actorId },
      ...(e.score.finalScore === null ? [] : [{ submissionScoreId: scores[i].id, nodeId: nodeId[FINAL_CODE], normalizedValue: e.score.finalScore, createdBy: actorId }]),
    ]),
  });

  await rerankPeriod(tx, periodId, actorId);
  return { runId: run.id, count: entries.length };
}

/** FR-09.08: peringkat keseluruhan, per jenis, per kecamatan atas semua skor berlaku periode itu. */
async function rerankPeriod(tx: Db, periodId: string, actorId: string) {
  const current = await tx.submissionScore.findMany({
    where: { isCurrent: true, submission: { periodId } },
    select: { id: true, indexScore: true, submission: { select: { institution: { select: { typeId: true, region: { select: { parentId: true } } } } } } },
  });
  if (current.length === 0) return;
  const score = (s: (typeof current)[number]) => Number(s.indexScore);
  const overall = rankBy(current, score);
  const inType = rankBy(current, score, (s) => s.submission.institution.typeId);
  const inDistrict = rankBy(current, score, (s) => s.submission.institution.region?.parentId ?? "");
  const rows = current.map((s) => Prisma.sql`(${s.id}::uuid, ${overall.get(s)}::int, ${inType.get(s)}::int, ${inDistrict.get(s)}::int)`);
  await tx.$executeRaw`
    UPDATE submission_scores AS s
    SET rank_overall = v.o, rank_in_type = v.t, rank_in_district = v.d, updated_by = ${actorId}::uuid, updated_at = now()
    FROM (VALUES ${Prisma.join(rows)}) AS v(id, o, t, d)
    WHERE s.id = v.id`;
}
