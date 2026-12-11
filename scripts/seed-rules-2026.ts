import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDb, type AppDatabase } from "../app/db";
import { ruleProfile, ruleSection } from "../app/db/schema";

interface RuleProfileSeed {
  code: string;
  label: string;
  evaluationMode: "static" | "dynamic_not_evaluable";
  totalMin: number | null;
  twkMin: number | null;
  tiuMin: number | null;
  tkpMin: number | null;
  note: string | null;
}

const EXAM_YEAR = 2026;
const REVISION = 1;
const STANDARD_DURATION_SECONDS = 6000;
const EXTENDED_DURATION_SECONDS = 7800;
const AUTHORITY_CODE = "KEPMENPANRB-674-2026";
const AUTHORITY_URL =
  "https://data-jdih.menpan.go.id/dokumen/2026kepmenpanrb674.pdf";

export const RULE_PROFILES_2026: readonly RuleProfileSeed[] = [
  {
    code: "umum",
    label: "Kebutuhan Umum",
    evaluationMode: "static",
    totalMin: null,
    twkMin: 65,
    tiuMin: 80,
    tkpMin: 166,
    note: null,
  },
  {
    code: "cumlaude",
    label: "Kebutuhan Khusus — Cum Laude",
    evaluationMode: "static",
    totalMin: 311,
    twkMin: null,
    tiuMin: 85,
    tkpMin: null,
    note: null,
  },
  {
    code: "diaspora",
    label: "Kebutuhan Khusus — Diaspora",
    evaluationMode: "static",
    totalMin: 311,
    twkMin: null,
    tiuMin: 85,
    tkpMin: null,
    note: null,
  },
  {
    code: "disabilitas",
    label: "Kebutuhan Khusus — Penyandang Disabilitas",
    evaluationMode: "static",
    totalMin: 286,
    twkMin: null,
    tiuMin: 60,
    tkpMin: null,
    note: null,
  },
  {
    code: "papua",
    label: "Kebutuhan Khusus — Putra/Putri Papua",
    evaluationMode: "static",
    totalMin: 286,
    twkMin: null,
    tiuMin: 60,
    tkpMin: null,
    note: null,
  },
  {
    code: "olahragawan",
    label: "Kebutuhan Khusus — Olahragawan Berprestasi",
    evaluationMode: "dynamic_not_evaluable",
    totalMin: null,
    twkMin: null,
    tiuMin: null,
    tkpMin: null,
    note: "Nilai ambang batas mengikuti nilai terendah pelamar pada jalur ini.",
  },
];

export async function seedRules2026(db: AppDatabase): Promise<{
  profilesSeeded: number;
  sectionsSeeded: number;
}> {
  let profilesSeeded = 0;
  let sectionsSeeded = 0;

  await db.transaction(async (tx) => {
    for (const profile of RULE_PROFILES_2026) {
      const [inserted] = await tx
        .insert(ruleProfile)
        .values({
          examYear: EXAM_YEAR,
          code: profile.code,
          revision: REVISION,
          label: profile.label,
          evaluationMode: profile.evaluationMode,
          standardDurationSeconds: STANDARD_DURATION_SECONDS,
          extendedDurationSeconds: EXTENDED_DURATION_SECONDS,
          totalMin: profile.totalMin,
          authorityCode: AUTHORITY_CODE,
          authorityUrl: AUTHORITY_URL,
          note: profile.note,
        })
        .onConflictDoUpdate({
          target: [ruleProfile.examYear, ruleProfile.code, ruleProfile.revision],
          set: {
            label: profile.label,
            evaluationMode: profile.evaluationMode,
            standardDurationSeconds: STANDARD_DURATION_SECONDS,
            extendedDurationSeconds: EXTENDED_DURATION_SECONDS,
            totalMin: profile.totalMin,
            authorityCode: AUTHORITY_CODE,
            authorityUrl: AUTHORITY_URL,
            note: profile.note,
          },
        })
        .returning({ id: ruleProfile.id });

      profilesSeeded++;

      const sections = [
        {
          profileId: inserted.id,
          section: "TWK",
          itemCount: 30,
          scoreMode: "keyed",
          blankPoints: 0,
          correctPoints: 5,
          wrongPoints: 0,
          sectionMin: profile.twkMin,
          allowedTkpPoints: null,
        },
        {
          profileId: inserted.id,
          section: "TIU",
          itemCount: 35,
          scoreMode: "keyed",
          blankPoints: 0,
          correctPoints: 5,
          wrongPoints: 0,
          sectionMin: profile.tiuMin,
          allowedTkpPoints: null,
        },
        {
          profileId: inserted.id,
          section: "TKP",
          itemCount: 45,
          scoreMode: "weighted",
          blankPoints: 0,
          correctPoints: null,
          wrongPoints: null,
          sectionMin: profile.tkpMin,
          allowedTkpPoints: [1, 2, 3, 4, 5],
        },
      ];

      for (const sec of sections) {
        await tx
          .insert(ruleSection)
          .values(sec)
          .onConflictDoUpdate({
            target: [ruleSection.profileId, ruleSection.section],
            set: {
              itemCount: sec.itemCount,
              scoreMode: sec.scoreMode,
              blankPoints: sec.blankPoints,
              correctPoints: sec.correctPoints,
              wrongPoints: sec.wrongPoints,
              sectionMin: sec.sectionMin,
              allowedTkpPoints: sec.allowedTkpPoints,
            },
          });
        sectionsSeeded++;
      }
    }
  });

  return { profilesSeeded, sectionsSeeded };
}

const isMain =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const { db, pool } = createDb();
  seedRules2026(db)
    .then((res) => {
      console.log(
        `Seeded ${res.profilesSeeded} rule_profile(s) and ${res.sectionsSeeded} rule_section(s) for 2026.`
      );
    })
    .catch((err) => {
      console.error("Failed to seed 2026 rules:", err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await pool.end();
    });
}
