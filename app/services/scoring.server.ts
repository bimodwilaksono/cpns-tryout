export type SectionCode = "TWK" | "TIU" | "TKP";
export type EvaluationMode = "static" | "dynamic_not_evaluable";
export type ScoreMode = "keyed" | "weighted";
export type AssessmentOutcome = "MET" | "NOT_MET" | "NOT_APPLICABLE";

export interface ScoringProfileInput {
  evaluationMode: EvaluationMode;
  totalMin: number | null;
}

export interface ScoringSectionRuleInput {
  section: SectionCode;
  scoreMode: ScoreMode;
  blankPoints: number;
  correctPoints: number | null;
  wrongPoints: number | null;
  sectionMin: number | null;
}

export interface ScoringOptionInput {
  optionKey: string;
  points: number;
}

export interface ScoringItemInput {
  questionId: string;
  position: number;
  section: SectionCode;
  options: readonly ScoringOptionInput[];
}

export interface ScoringAnswerInput {
  questionId: string;
  selectedOptionKey: string | null;
  isFlagged?: boolean;
}

export interface EvaluatedItemResult {
  questionId: string;
  position: number;
  section: SectionCode;
  selectedOptionKey: string | null;
  isFlagged: boolean;
  awardedPoints: number;
}

export interface EvaluatedSectionResult {
  section: SectionCode;
  score: number;
  maxScore: number;
  threshold: number | null;
  thresholdMet: boolean | null;
  answeredCount: number;
  correctCount: number | null;
  wrongCount: number | null;
  blankCount: number;
}

export interface AttemptScoreEvaluation {
  itemResults: EvaluatedItemResult[];
  sectionResults: EvaluatedSectionResult[];
  totalScore: number;
  maxTotalScore: number;
  totalThreshold: number | null;
  totalThresholdMet: boolean | null;
  assessment: AssessmentOutcome;
}

const CANONICAL_SECTION_ORDER: readonly SectionCode[] = ["TWK", "TIU", "TKP"];

export function evaluateAttemptScores(params: {
  profile: ScoringProfileInput;
  sections: readonly ScoringSectionRuleInput[];
  items: readonly ScoringItemInput[];
  answers: readonly ScoringAnswerInput[];
}): AttemptScoreEvaluation {
  const { profile, sections, items, answers } = params;

  const sectionRuleMap = new Map<SectionCode, ScoringSectionRuleInput>();
  for (const sec of sections) {
    sectionRuleMap.set(sec.section, sec);
  }

  const answerMap = new Map<string, ScoringAnswerInput>();
  for (const ans of answers) {
    answerMap.set(ans.questionId, ans);
  }

  const itemResults: EvaluatedItemResult[] = [];

  const sectionAccumulators = new Map<
    SectionCode,
    {
      score: number;
      maxScore: number;
      answeredCount: number;
      correctCount: number;
      wrongCount: number;
      blankCount: number;
    }
  >();

  for (const section of CANONICAL_SECTION_ORDER) {
    if (sectionRuleMap.has(section)) {
      sectionAccumulators.set(section, {
        score: 0,
        maxScore: 0,
        answeredCount: 0,
        correctCount: 0,
        wrongCount: 0,
        blankCount: 0,
      });
    }
  }

  const sortedItems = [...items].sort((a, b) => a.position - b.position);

  for (const item of sortedItems) {
    const rule = sectionRuleMap.get(item.section);
    if (!rule) {
      throw new Error(`Missing rule_section for section ${item.section}`);
    }

    let acc = sectionAccumulators.get(item.section);
    if (!acc) {
      acc = {
        score: 0,
        maxScore: 0,
        answeredCount: 0,
        correctCount: 0,
        wrongCount: 0,
        blankCount: 0,
      };
      sectionAccumulators.set(item.section, acc);
    }

    const maxItemPoints = item.options.reduce(
      (max, opt) => (opt.points > max ? opt.points : max),
      0
    );
    acc.maxScore += maxItemPoints;

    const answer = answerMap.get(item.questionId);
    const selectedOptionKey = answer?.selectedOptionKey ?? null;
    const isFlagged = answer?.isFlagged ?? false;

    let awardedPoints: number;
    if (selectedOptionKey === null) {
      awardedPoints = rule.blankPoints;
      acc.blankCount += 1;
    } else {
      const chosenOption = item.options.find(
        (opt) => opt.optionKey === selectedOptionKey
      );
      if (!chosenOption) {
        throw new Error(
          `Invalid selectedOptionKey '${selectedOptionKey}' for question '${item.questionId}'`
        );
      }
      awardedPoints = chosenOption.points;
      acc.answeredCount += 1;

      if (rule.scoreMode === "keyed") {
        const isCorrect =
          rule.correctPoints !== null
            ? awardedPoints === rule.correctPoints
            : awardedPoints > 0;
        if (isCorrect) {
          acc.correctCount += 1;
        } else {
          acc.wrongCount += 1;
        }
      }
    }

    acc.score += awardedPoints;

    itemResults.push({
      questionId: item.questionId,
      position: item.position,
      section: item.section,
      selectedOptionKey,
      isFlagged,
      awardedPoints,
    });
  }

  const isDynamic = profile.evaluationMode === "dynamic_not_evaluable";
  const sectionResults: EvaluatedSectionResult[] = [];
  let totalScore = 0;
  let maxTotalScore = 0;

  for (const section of CANONICAL_SECTION_ORDER) {
    const rule = sectionRuleMap.get(section);
    const acc = sectionAccumulators.get(section);
    if (!rule || !acc) continue;

    totalScore += acc.score;
    maxTotalScore += acc.maxScore;

    const threshold = rule.sectionMin;
    const thresholdMet =
      isDynamic || threshold === null ? null : acc.score >= threshold;

    sectionResults.push({
      section,
      score: acc.score,
      maxScore: acc.maxScore,
      threshold,
      thresholdMet,
      answeredCount: acc.answeredCount,
      correctCount: rule.scoreMode === "weighted" ? null : acc.correctCount,
      wrongCount: rule.scoreMode === "weighted" ? null : acc.wrongCount,
      blankCount: acc.blankCount,
    });
  }

  const totalThreshold = profile.totalMin;
  const totalThresholdMet =
    isDynamic || totalThreshold === null ? null : totalScore >= totalThreshold;

  let assessment: AssessmentOutcome;
  if (isDynamic) {
    assessment = "NOT_APPLICABLE";
  } else {
    const checks: boolean[] = [];
    for (const sec of sectionResults) {
      if (sec.thresholdMet !== null) {
        checks.push(sec.thresholdMet);
      }
    }
    if (totalThresholdMet !== null) {
      checks.push(totalThresholdMet);
    }

    if (checks.length === 0) {
      assessment = "NOT_APPLICABLE";
    } else if (checks.every(Boolean)) {
      assessment = "MET";
    } else {
      assessment = "NOT_MET";
    }
  }

  return {
    itemResults,
    sectionResults,
    totalScore,
    maxTotalScore,
    totalThreshold,
    totalThresholdMet,
    assessment,
  };
}
