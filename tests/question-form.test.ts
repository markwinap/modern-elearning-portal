import { describe, expect, it } from "vitest";

import {
  questionFormValuesToPayload,
  questionToFormValues,
  type QuestionFormValues,
} from "~/lib/question-form";
import type { QuizQuestionType } from "~/lib/quiz";

const base: QuestionFormValues = {
  type: "essay",
  prompt: " Prompt ",
  points: 2,
  recommendedTimeMins: 3,
  allowMultiple: false,
};

function payload(values: Partial<QuestionFormValues>) {
  return questionFormValuesToPayload({ ...base, ...values });
}

describe("question form adapters", () => {
  it("converts every canonical question type", () => {
    const cases: {
      values: Partial<QuestionFormValues>;
      type: QuizQuestionType;
    }[] = [
      {
        type: "multiple_choice",
        values: {
          type: "multiple_choice",
          choiceOptions: [" A ", " B "],
          correctAnswer: "A",
        },
      },
      {
        type: "true_false",
        values: { type: "true_false", correctAnswer: "true" },
      },
      {
        type: "short_answer",
        values: { type: "short_answer", correctAnswer: " Paris " },
      },
      {
        type: "fill_blank",
        values: { type: "fill_blank", correctAnswer: " word " },
      },
      {
        type: "matching",
        values: {
          type: "matching",
          matchingOptions: [{ left: " A ", right: " 1 " }],
        },
      },
      {
        type: "ordering",
        values: { type: "ordering", orderingOptions: [" First ", " Second "] },
      },
      { type: "essay", values: { type: "essay" } },
    ];

    for (const testCase of cases) {
      expect(payload(testCase.values).type).toBe(testCase.type);
    }
  });

  it("derives matching and ordering answer keys", () => {
    expect(
      payload({
        type: "matching",
        matchingOptions: [
          { left: "A", right: "1" },
          { left: "B", right: "2" },
        ],
      }),
    ).toMatchObject({
      options: [
        { left: "A", right: "1" },
        { left: "B", right: "2" },
      ],
      correctAnswer: { A: "1", B: "2" },
    });
    expect(
      payload({ type: "ordering", orderingOptions: ["A", "B"] }),
    ).toMatchObject({ options: ["A", "B"], correctAnswer: ["A", "B"] });
  });

  it("drops stale type-specific values", () => {
    expect(
      payload({
        type: "essay",
        choiceOptions: ["A", "B"],
        correctAnswer: "A",
        allowMultiple: true,
      }),
    ).toMatchObject({
      type: "essay",
      options: undefined,
      correctAnswer: undefined,
      allowMultiple: false,
    });
  });

  it("round-trips matching and ordering questions into editable values", () => {
    expect(
      questionToFormValues({
        type: "matching",
        prompt: "Match",
        options: [{ left: "A", right: "1" }],
        correctAnswer: { A: "1" },
        allowMultiple: false,
        points: 1,
        recommendedTimeMins: 2,
      }).matchingOptions,
    ).toEqual([{ left: "A", right: "1" }]);
    expect(
      questionToFormValues({
        type: "ordering",
        prompt: "Order",
        options: ["B", "A"],
        correctAnswer: ["A", "B"],
        allowMultiple: false,
        points: 1,
        recommendedTimeMins: 2,
      }).orderingOptions,
    ).toEqual(["A", "B"]);
  });
});
