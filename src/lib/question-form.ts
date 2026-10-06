import {
  isMatchingOptions,
  isStringArray,
  type MatchingOption,
  type QuizCorrectAnswer,
  type QuizQuestionOptions,
  type QuizQuestionType,
} from "~/lib/quiz";

export interface QuestionFormValues {
  type: QuizQuestionType;
  prompt: string;
  points: number;
  recommendedTimeMins: number;
  allowMultiple: boolean;
  choiceOptions?: string[];
  matchingOptions?: MatchingOption[];
  orderingOptions?: string[];
  correctAnswer?: string | string[];
  difficulty?: "easy" | "medium" | "hard";
  tags?: string;
  explanation?: string;
}

export interface QuestionFormSource {
  type: QuizQuestionType;
  prompt: string;
  options: QuizQuestionOptions | null;
  correctAnswer: QuizCorrectAnswer | null;
  allowMultiple: boolean;
  points: number;
  recommendedTimeMins?: number | null;
}

export interface QuestionPayload {
  type: QuizQuestionType;
  prompt: string;
  options: QuizQuestionOptions;
  correctAnswer: QuizCorrectAnswer;
  allowMultiple: boolean;
  points: number;
  recommendedTimeMins: number;
}

export const DEFAULT_QUESTION_FORM_VALUES: QuestionFormValues = {
  type: "multiple_choice",
  prompt: "",
  points: 1,
  recommendedTimeMins: 1,
  allowMultiple: false,
  choiceOptions: ["", ""],
};

export function questionToFormValues(
  question: QuestionFormSource,
): QuestionFormValues {
  const base = {
    type: question.type,
    prompt: question.prompt,
    points: question.points,
    recommendedTimeMins: question.recommendedTimeMins ?? 1,
    allowMultiple: question.allowMultiple,
  };

  switch (question.type) {
    case "multiple_choice":
      return {
        ...base,
        choiceOptions: isStringArray(question.options)
          ? question.options
          : ["", ""],
        correctAnswer:
          typeof question.correctAnswer === "string" ||
          isStringArray(question.correctAnswer)
            ? question.correctAnswer
            : undefined,
      };
    case "true_false":
    case "short_answer":
    case "fill_blank":
      return {
        ...base,
        correctAnswer:
          typeof question.correctAnswer === "string"
            ? question.correctAnswer
            : undefined,
      };
    case "matching":
      return {
        ...base,
        matchingOptions: isMatchingOptions(question.options)
          ? question.options
          : [{ left: "", right: "" }],
      };
    case "ordering":
      return {
        ...base,
        orderingOptions: isStringArray(question.correctAnswer)
          ? question.correctAnswer
          : isStringArray(question.options)
            ? question.options
            : ["", ""],
      };
    case "essay":
      return base;
  }
}

export function questionFormValuesToPayload(
  values: QuestionFormValues,
): QuestionPayload {
  const base = {
    type: values.type,
    prompt: values.prompt.trim(),
    allowMultiple: false,
    points: values.points,
    recommendedTimeMins: values.recommendedTimeMins,
  };

  switch (values.type) {
    case "multiple_choice": {
      const options = (values.choiceOptions ?? []).map((option) =>
        option.trim(),
      );
      return {
        ...base,
        allowMultiple: values.allowMultiple,
        options,
        correctAnswer: values.correctAnswer,
      };
    }
    case "true_false":
    case "short_answer":
    case "fill_blank":
      return {
        ...base,
        options: undefined,
        correctAnswer:
          typeof values.correctAnswer === "string"
            ? values.correctAnswer.trim()
            : undefined,
      };
    case "matching": {
      const options = (values.matchingOptions ?? []).map(({ left, right }) => ({
        left: left.trim(),
        right: right.trim(),
      }));
      return {
        ...base,
        options,
        correctAnswer: Object.fromEntries(
          options.map(({ left, right }) => [left, right]),
        ),
      };
    }
    case "ordering": {
      const options = (values.orderingOptions ?? []).map((option) =>
        option.trim(),
      );
      return { ...base, options, correctAnswer: options };
    }
    case "essay":
      return { ...base, options: undefined, correctAnswer: undefined };
  }
}
