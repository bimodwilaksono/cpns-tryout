import { describe, expect, it } from "vitest";
import {
  evaluateAttemptScores,
  type ScoringItemInput,
  type ScoringProfileInput,
  type ScoringSectionRuleInput,
} from "../app/services/scoring.server";

function makeStandardSections(thresholds: {
  twk: number | null;
  tiu: number | null;
  tkp: number | null;
}): ScoringSectionRuleInput[] {
  return [
    {
      section: "TWK",
      scoreMode: "keyed",
      blankPoints: 0,
      correctPoints: 5,
      wrongPoints: 0,
      sectionMin: thresholds.twk,
    },
    {
      section: "TIU",
      scoreMode: "keyed",
      blankPoints: 0,
      correctPoints: 5,
      wrongPoints: 0,
      sectionMin: thresholds.tiu,
    },
    {
      section: "TKP",
      scoreMode: "weighted",
      blankPoints: 0,
      correctPoints: null,
      wrongPoints: null,
      sectionMin: thresholds.tkp,
    },
  ];
}

function makeStandard2026Items(reversedTkp = false): ScoringItemInput[] {
  const items: ScoringItemInput[] = [];
  let pos = 1;

  for (let i = 1; i <= 30; i++) {
    items.push({
      questionId: `twk-${i}`,
      position: pos++,
      section: "TWK",
      options: [
        { optionKey: "A", points: 5 },
        { optionKey: "B", points: 0 },
        { optionKey: "C", points: 0 },
        { optionKey: "D", points: 0 },
        { optionKey: "E", points: 0 },
      ],
    });
  }

  for (let i = 1; i <= 35; i++) {
    items.push({
      questionId: `tiu-${i}`,
      position: pos++,
      section: "TIU",
      options: [
        { optionKey: "A", points: 0 },
        { optionKey: "B", points: 5 },
        { optionKey: "C", points: 0 },
        { optionKey: "D", points: 0 },
        { optionKey: "E", points: 0 },
      ],
    });
  }

  for (let i = 1; i <= 45; i++) {
    const weights = reversedTkp ? [5, 4, 3, 2, 1] : [1, 2, 3, 4, 5];
    items.push({
      questionId: `tkp-${i}`,
      position: pos++,
      section: "TKP",
      options: [
        { optionKey: "A", points: weights[0] },
        { optionKey: "B", points: weights[1] },
        { optionKey: "C", points: weights[2] },
        { optionKey: "D", points: weights[3] },
        { optionKey: "E", points: weights[4] },
      ],
    });
  }

  return items;
}

function buildAnswersForTargetScores(params: {
  twkCorrect: number;
  twkWrong?: number;
  tiuCorrect: number;
  tiuWrong?: number;
  tkpTargetScore: number;
  reversedTkp?: boolean;
}) {
  const answers: Array<{
    questionId: string;
    selectedOptionKey: string | null;
    isFlagged: boolean;
  }> = [];

  const twkWrong = params.twkWrong ?? 0;
  for (let i = 1; i <= 30; i++) {
    if (i <= params.twkCorrect) {
      answers.push({ questionId: `twk-${i}`, selectedOptionKey: "A", isFlagged: false });
    } else if (i <= params.twkCorrect + twkWrong) {
      answers.push({ questionId: `twk-${i}`, selectedOptionKey: "B", isFlagged: false });
    } else {
      answers.push({ questionId: `twk-${i}`, selectedOptionKey: null, isFlagged: false });
    }
  }

  const tiuWrong = params.tiuWrong ?? 0;
  for (let i = 1; i <= 35; i++) {
    if (i <= params.tiuCorrect) {
      answers.push({ questionId: `tiu-${i}`, selectedOptionKey: "B", isFlagged: false });
    } else if (i <= params.tiuCorrect + tiuWrong) {
      answers.push({ questionId: `tiu-${i}`, selectedOptionKey: "A", isFlagged: false });
    } else {
      answers.push({ questionId: `tiu-${i}`, selectedOptionKey: null, isFlagged: false });
    }
  }

  let remainingTkp = params.tkpTargetScore;
  const optionByPoints = params.reversedTkp
    ? { 5: "A", 4: "B", 3: "C", 2: "D", 1: "E" }
    : { 1: "A", 2: "B", 3: "C", 4: "D", 5: "E" };

  for (let i = 1; i <= 45; i++) {
    if (remainingTkp <= 0) {
      answers.push({ questionId: `tkp-${i}`, selectedOptionKey: null, isFlagged: false });
    } else {
      const pts = Math.min(5, remainingTkp) as 1 | 2 | 3 | 4 | 5;
      remainingTkp -= pts;
      answers.push({
        questionId: `tkp-${i}`,
        selectedOptionKey: optionByPoints[pts],
        isFlagged: false,
      });
    }
  }

  return answers;
}

describe("Scoring Service — 2026 CPNS SKD Rules", () => {
  it("scores TWK/TIU keyed (0|5), TKP weighted (1..5), and blanks (0) including reversed option order", () => {
    const profile: ScoringProfileInput = {
      evaluationMode: "static",
      totalMin: null,
    };
    const sections = makeStandardSections({ twk: 65, tiu: 80, tkp: 166 });

    for (const reversedTkp of [false, true]) {
      const items = makeStandard2026Items(reversedTkp);
      const answers = buildAnswersForTargetScores({
        twkCorrect: 13,
        twkWrong: 5,
        tiuCorrect: 16,
        tiuWrong: 4,
        tkpTargetScore: 166,
        reversedTkp,
      });

      const result = evaluateAttemptScores({
        profile,
        sections,
        items,
        answers,
      });

      expect(result.maxTotalScore).toBe(550);
      expect(result.totalScore).toBe(65 + 80 + 166);
      expect(result.assessment).toBe("MET");

      const twk = result.sectionResults.find((s) => s.section === "TWK")!;
      expect(twk).toEqual({
        section: "TWK",
        score: 65,
        maxScore: 150,
        threshold: 65,
        thresholdMet: true,
        answeredCount: 18,
        correctCount: 13,
        wrongCount: 5,
        blankCount: 12,
      });

      const tiu = result.sectionResults.find((s) => s.section === "TIU")!;
      expect(tiu).toEqual({
        section: "TIU",
        score: 80,
        maxScore: 175,
        threshold: 80,
        thresholdMet: true,
        answeredCount: 20,
        correctCount: 16,
        wrongCount: 4,
        blankCount: 15,
      });

      const tkp = result.sectionResults.find((s) => s.section === "TKP")!;
      expect(tkp.score).toBe(166);
      expect(tkp.maxScore).toBe(225);
      expect(tkp.threshold).toBe(166);
      expect(tkp.thresholdMet).toBe(true);
      expect(tkp.correctCount).toBeNull();
      expect(tkp.wrongCount).toBeNull();
    }
  });

  const thresholdCases: Array<{
    name: string;
    track: string;
    evaluationMode: "static" | "dynamic_not_evaluable";
    totalMin: number | null;
    twkMin: number | null;
    tiuMin: number | null;
    tkpMin: number | null;
    twkCorrect: number;
    tiuCorrect: number;
    tkpScore: number;
    expectedAssessment: "MET" | "NOT_MET" | "NOT_APPLICABLE";
    expectedTotalMet: boolean | null;
  }> = [
    // umum: 65 / 80 / 166
    {
      name: "umum exact boundary (65/80/166) -> MET",
      track: "umum",
      evaluationMode: "static",
      totalMin: null,
      twkMin: 65,
      tiuMin: 80,
      tkpMin: 166,
      twkCorrect: 13,
      tiuCorrect: 16,
      tkpScore: 166,
      expectedAssessment: "MET",
      expectedTotalMet: null,
    },
    {
      name: "umum TWK 60 (<65) -> NOT_MET",
      track: "umum",
      evaluationMode: "static",
      totalMin: null,
      twkMin: 65,
      tiuMin: 80,
      tkpMin: 166,
      twkCorrect: 12,
      tiuCorrect: 20,
      tkpScore: 200,
      expectedAssessment: "NOT_MET",
      expectedTotalMet: null,
    },
    {
      name: "umum TIU 75 (<80) -> NOT_MET",
      track: "umum",
      evaluationMode: "static",
      totalMin: null,
      twkMin: 65,
      tiuMin: 80,
      tkpMin: 166,
      twkCorrect: 20,
      tiuCorrect: 15,
      tkpScore: 200,
      expectedAssessment: "NOT_MET",
      expectedTotalMet: null,
    },
    {
      name: "umum TKP 165 (<166) -> NOT_MET",
      track: "umum",
      evaluationMode: "static",
      totalMin: null,
      twkMin: 65,
      tiuMin: 80,
      tkpMin: 166,
      twkCorrect: 20,
      tiuCorrect: 20,
      tkpScore: 165,
      expectedAssessment: "NOT_MET",
      expectedTotalMet: null,
    },
    // cumlaude: total >= 311 && TIU >= 85
    {
      name: "cumlaude exact boundary (total=311, TIU=85) -> MET",
      track: "cumlaude",
      evaluationMode: "static",
      totalMin: 311,
      twkMin: null,
      tiuMin: 85,
      tkpMin: null,
      twkCorrect: 10, // 50
      tiuCorrect: 17, // 85
      tkpScore: 176, // 50 + 85 + 176 = 311
      expectedAssessment: "MET",
      expectedTotalMet: true,
    },
    {
      name: "cumlaude total=310 (<311) with TIU=85 -> NOT_MET",
      track: "cumlaude",
      evaluationMode: "static",
      totalMin: 311,
      twkMin: null,
      tiuMin: 85,
      tkpMin: null,
      twkCorrect: 10,
      tiuCorrect: 17,
      tkpScore: 175, // 310
      expectedAssessment: "NOT_MET",
      expectedTotalMet: false,
    },
    {
      name: "cumlaude total=350 with TIU=80 (<85) -> NOT_MET",
      track: "cumlaude",
      evaluationMode: "static",
      totalMin: 311,
      twkMin: null,
      tiuMin: 85,
      tkpMin: null,
      twkCorrect: 20, // 100
      tiuCorrect: 16, // 80
      tkpScore: 170, // 350
      expectedAssessment: "NOT_MET",
      expectedTotalMet: true,
    },
    // diaspora: total >= 311 && TIU >= 85
    {
      name: "diaspora exact boundary (total=311, TIU=85) -> MET",
      track: "diaspora",
      evaluationMode: "static",
      totalMin: 311,
      twkMin: null,
      tiuMin: 85,
      tkpMin: null,
      twkCorrect: 12, // 60
      tiuCorrect: 17, // 85
      tkpScore: 166, // 311
      expectedAssessment: "MET",
      expectedTotalMet: true,
    },
    // disabilitas: total >= 286 && TIU >= 60
    {
      name: "disabilitas exact boundary (total=286, TIU=60) -> MET",
      track: "disabilitas",
      evaluationMode: "static",
      totalMin: 286,
      twkMin: null,
      tiuMin: 60,
      tkpMin: null,
      twkCorrect: 12, // 60
      tiuCorrect: 12, // 60
      tkpScore: 166, // 286
      expectedAssessment: "MET",
      expectedTotalMet: true,
    },
    {
      name: "disabilitas total=285 (<286) with TIU=60 -> NOT_MET",
      track: "disabilitas",
      evaluationMode: "static",
      totalMin: 286,
      twkMin: null,
      tiuMin: 60,
      tkpMin: null,
      twkCorrect: 12,
      tiuCorrect: 12,
      tkpScore: 165, // 285
      expectedAssessment: "NOT_MET",
      expectedTotalMet: false,
    },
    {
      name: "disabilitas total=300 with TIU=55 (<60) -> NOT_MET",
      track: "disabilitas",
      evaluationMode: "static",
      totalMin: 286,
      twkMin: null,
      tiuMin: 60,
      tkpMin: null,
      twkCorrect: 15, // 75
      tiuCorrect: 11, // 55
      tkpScore: 170, // 300
      expectedAssessment: "NOT_MET",
      expectedTotalMet: true,
    },
    // papua: total >= 286 && TIU >= 60
    {
      name: "papua exact boundary (total=286, TIU=60) -> MET",
      track: "papua",
      evaluationMode: "static",
      totalMin: 286,
      twkMin: null,
      tiuMin: 60,
      tkpMin: null,
      twkCorrect: 12, // 60
      tiuCorrect: 12, // 60
      tkpScore: 166, // 286
      expectedAssessment: "MET",
      expectedTotalMet: true,
    },
    // olahragawan: dynamic_not_evaluable -> NOT_APPLICABLE
    {
      name: "olahragawan -> NOT_APPLICABLE with null thresholds",
      track: "olahragawan",
      evaluationMode: "dynamic_not_evaluable",
      totalMin: null,
      twkMin: null,
      tiuMin: null,
      tkpMin: null,
      twkCorrect: 30,
      tiuCorrect: 35,
      tkpScore: 225,
      expectedAssessment: "NOT_APPLICABLE",
      expectedTotalMet: null,
    },
  ];

  it.each(thresholdCases)("$name", (tc) => {
    const items = makeStandard2026Items();
    const answers = buildAnswersForTargetScores({
      twkCorrect: tc.twkCorrect,
      tiuCorrect: tc.tiuCorrect,
      tkpTargetScore: tc.tkpScore,
    });

    const result = evaluateAttemptScores({
      profile: {
        evaluationMode: tc.evaluationMode,
        totalMin: tc.totalMin,
      },
      sections: makeStandardSections({
        twk: tc.twkMin,
        tiu: tc.tiuMin,
        tkp: tc.tkpMin,
      }),
      items,
      answers,
    });

    expect(result.assessment).toBe(tc.expectedAssessment);
    expect(result.totalThresholdMet).toBe(tc.expectedTotalMet);
    if (tc.evaluationMode === "dynamic_not_evaluable") {
      for (const sr of result.sectionResults) {
        expect(sr.thresholdMet).toBeNull();
      }
    }
  });
});
