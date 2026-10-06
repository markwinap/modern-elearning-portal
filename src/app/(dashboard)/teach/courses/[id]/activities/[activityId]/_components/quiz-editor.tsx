"use client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTRPC } from "~/trpc/react";

import { useState } from "react";
import {
  Alert,
  App,
  Button,
  Card,
  Checkbox,
  Divider,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Tag,
  Typography,
} from "antd";
import {
  ClockCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  PlusOutlined,
  SaveOutlined,
} from "@ant-design/icons";

import { QuestionBankBrowser } from "~/components/quiz/question-bank-browser";
import { QuestionFormFields } from "~/components/quiz/question-form-fields";
import { FormModal } from "~/components/ui/form-modal";
import { formatDurationMins } from "~/lib/insight-utils";
import { toastMutationOptions } from "~/lib/mutation-utils";
import {
  DEFAULT_QUESTION_FORM_VALUES,
  questionFormValuesToPayload,
  questionToFormValues,
  type QuestionFormValues,
} from "~/lib/question-form";
import { useCrudModal } from "~/lib/use-crud-modal";
import {
  isMatchingOptions,
  isStringArray,
  type QuizCorrectAnswer,
  type QuizQuestionOptions,
  type QuizQuestionType,
} from "~/lib/quiz";

interface Question {
  id: number;
  type: QuizQuestionType;
  prompt: string;
  options: QuizQuestionOptions;
  correctAnswer: QuizCorrectAnswer;
  allowMultiple: boolean;
  points: number;
  order: number;
  recommendedTimeMins?: number;
}

interface QuizSettings {
  timeLimitSecs: number | null;
  maxAttempts: number;
  questionsPerAttempt: number | null;
  oneQuestionAtATime: boolean;
  shuffleQuestions: boolean;
  shuffleAnswers: boolean;
  showFeedback: boolean;
  feedbackMode: "immediate" | "after_last_attempt" | "after_due_date" | "never";
  availableUntil: Date | null;
}

interface Props {
  activityId: number;
  initialSettings: QuizSettings | null;
  initialQuestions: Question[];
}

interface SettingsFormValues {
  timeLimitSecs: number | null;
  maxAttempts: number;
  questionsPerAttempt: number | null;
  oneQuestionAtATime: boolean;
  shuffleQuestions: boolean;
  shuffleAnswers: boolean;
  feedbackMode: "immediate" | "after_last_attempt" | "after_due_date" | "never";
  availableUntil: string | null;
}

export function QuizEditor({
  activityId,
  initialSettings,
  initialQuestions,
}: Props) {
  const trpc = useTRPC();
  const { data: recommendedDuration } = useQuery(
    trpc.quiz.getRecommendedDuration.queryOptions({ activityId }),
  );
  const [questions, setQuestions] = useState<Question[]>(initialQuestions);
  const {
    isOpen: questionModalOpen,
    editing: editingQuestion,
    openCreate: openCreateQuestionModalState,
    openEdit: openEditQuestionModal,
    close: closeQuestionModalState,
  } = useCrudModal<Question>();
  const [questionForm] = Form.useForm<QuestionFormValues>();
  const [settingsForm] = Form.useForm<SettingsFormValues>();
  const { message: messageApi } = App.useApp();
  const [previewQuestion, setPreviewQuestion] = useState<Question | null>(null);
  const queryClient = useQueryClient();

  const watchedQuestionsPerAttempt = Form.useWatch<number | null>(
    "questionsPerAttempt",
    settingsForm,
  );

  const upsertQuiz = useMutation(
    trpc.quiz.upsertQuiz.mutationOptions({
      ...toastMutationOptions({
        messageApi,
        successMessage: "Quiz settings saved!",
      }),
    }),
  );

  const createQuestion = useMutation(
    trpc.quiz.createQuestion.mutationOptions({
      ...toastMutationOptions({
        messageApi,
        successMessage: "Question added!",
        invalidate: () =>
          queryClient.invalidateQueries({
            queryKey: trpc.quiz.listQuestions.queryKey({ activityId }),
          }),
        onSuccess: (newQ) => {
          if (newQ) {
            setQuestions((prev) => [
              ...prev,
              {
                ...newQ,
                options: newQ.options ?? undefined,
                correctAnswer: newQ.correctAnswer ?? undefined,
              },
            ]);
          }
          closeQuestionModal();
        },
      }),
    }),
  );

  const updateQuestion = useMutation(
    trpc.quiz.updateQuestion.mutationOptions({
      ...toastMutationOptions({
        messageApi,
        successMessage: "Question updated!",
        invalidate: () =>
          queryClient.invalidateQueries({
            queryKey: trpc.quiz.listQuestions.queryKey({ activityId }),
          }),
        onSuccess: (updated) => {
          if (updated) {
            const normalized = {
              ...updated,
              options: updated.options ?? undefined,
              correctAnswer: updated.correctAnswer ?? undefined,
            };
            setQuestions((prev) =>
              prev.map((q) => (q.id === normalized.id ? normalized : q)),
            );
          }
          closeQuestionModal();
        },
      }),
    }),
  );

  const deleteQuestion = useMutation(
    trpc.quiz.deleteQuestion.mutationOptions({
      ...toastMutationOptions({
        messageApi,
        successMessage: "Question removed.",
        onSuccess: (_data, variables) => {
          setQuestions((prev) => prev.filter((q) => q.id !== variables.id));
        },
      }),
    }),
  );

  function handleSaveSettings(values: SettingsFormValues) {
    upsertQuiz.mutate({
      activityId,
      timeLimitSecs: values.timeLimitSecs ?? undefined,
      maxAttempts: values.maxAttempts,
      questionsPerAttempt: values.questionsPerAttempt ?? undefined,
      oneQuestionAtATime: values.oneQuestionAtATime,
      shuffleQuestions: values.shuffleQuestions,
      shuffleAnswers: values.shuffleAnswers,
      feedbackMode: values.feedbackMode,
      availableUntil: values.availableUntil
        ? new Date(values.availableUntil).toISOString()
        : null,
    });
  }

  function formatDateForInput(d: Date): string {
    const pad = (n: number) => n.toString().padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function closeQuestionModal() {
    closeQuestionModalState();
    questionForm.resetFields();
  }

  function openCreateQuestionModal() {
    questionForm.setFieldsValue(DEFAULT_QUESTION_FORM_VALUES);
    openCreateQuestionModalState();
  }

  function openEditModal(question: Question) {
    questionForm.setFieldsValue(questionToFormValues(question));
    openEditQuestionModal(question);
  }

  function handleQuestionSubmit(values: QuestionFormValues) {
    const payload = questionFormValuesToPayload(values);
    if (editingQuestion) {
      updateQuestion.mutate({ id: editingQuestion.id, ...payload });
    } else {
      createQuestion.mutate({
        quizActivityId: activityId,
        ...payload,
        order: questions.length,
      });
    }
  }

  async function refreshQuestions() {
    const refreshed = await queryClient.fetchQuery(
      trpc.quiz.listQuestions.queryOptions({ activityId }),
    );
    setQuestions(
      refreshed.map((question) => ({
        ...question,
        options: question.options ?? undefined,
        correctAnswer: question.correctAnswer ?? undefined,
        recommendedTimeMins: question.recommendedTimeMins ?? undefined,
      })),
    );
  }

  return (
    <>
      <Space orientation="vertical" style={{ width: "100%" }} size="middle">
        {/* Recommended Duration */}
        {recommendedDuration && recommendedDuration.recommendedMins > 0 && (
          <Card size="small">
            <Space>
              <ClockCircleOutlined />
              <Typography.Text>
                Recommended duration (from questions):{" "}
                <Typography.Text strong>
                  {formatDurationMins(recommendedDuration.recommendedMins)}
                </Typography.Text>
              </Typography.Text>
              {initialSettings?.timeLimitSecs && (
                <Typography.Text type="secondary">
                  | Manual limit:{" "}
                  {formatDurationMins(
                    Math.ceil(initialSettings.timeLimitSecs / 60),
                  )}
                </Typography.Text>
              )}
            </Space>
          </Card>
        )}

        {/* Settings */}
        <Card title={<Typography.Text strong>Quiz Settings</Typography.Text>}>
          <Form
            form={settingsForm}
            layout="vertical"
            initialValues={{
              timeLimitSecs: initialSettings?.timeLimitSecs ?? null,
              maxAttempts: initialSettings?.maxAttempts ?? 1,
              questionsPerAttempt: initialSettings?.questionsPerAttempt ?? null,
              oneQuestionAtATime: initialSettings?.oneQuestionAtATime ?? false,
              shuffleQuestions: initialSettings?.shuffleQuestions ?? false,
              shuffleAnswers: initialSettings?.shuffleAnswers ?? false,
              feedbackMode:
                initialSettings?.feedbackMode ??
                (initialSettings?.showFeedback ? "immediate" : "never"),
              availableUntil: initialSettings?.availableUntil
                ? formatDateForInput(initialSettings.availableUntil)
                : null,
            }}
            onFinish={handleSaveSettings}
          >
            <Form.Item name="timeLimitSecs" label="Time Limit (seconds)">
              <InputNumber
                min={0}
                placeholder="No limit"
                style={{ width: 200 }}
              />
            </Form.Item>
            <Form.Item
              name="maxAttempts"
              label="Max Attempts (0 = unlimited)"
              rules={[{ required: true }]}
            >
              <InputNumber
                min={0}
                placeholder="Unlimited"
                style={{ width: 200 }}
              />
            </Form.Item>
            <Form.Item
              name="questionsPerAttempt"
              label="Questions Per Attempt (0 = all)"
              extra="Randomly select this many questions for each attempt"
            >
              <InputNumber
                min={0}
                placeholder="All questions"
                style={{ width: 200 }}
              />
            </Form.Item>
            <Form.Item
              name="oneQuestionAtATime"
              valuePropName="checked"
              extra="Show one question at a time with previous/next navigation"
            >
              <Checkbox>One question at a time</Checkbox>
            </Form.Item>
            <Form.Item
              name="shuffleQuestions"
              valuePropName="checked"
              extra="Randomizes the order questions are presented in for each attempt"
            >
              <Checkbox>Shuffle questions</Checkbox>
            </Form.Item>
            <Form.Item
              name="shuffleAnswers"
              valuePropName="checked"
              extra="Randomizes the order of answer options for multiple choice, matching, ordering, and fill in the blank questions"
            >
              <Checkbox>Shuffle answer options</Checkbox>
            </Form.Item>
            <Form.Item
              name="feedbackMode"
              label="When to show the answer key"
              rules={[{ required: true }]}
            >
              <Select
                options={[
                  { value: "immediate", label: "Immediately after submit" },
                  { value: "after_last_attempt", label: "After last attempt" },
                  { value: "after_due_date", label: "After due date" },
                  { value: "never", label: "Never" },
                ]}
              />
            </Form.Item>
            <Form.Item
              name="availableUntil"
              label="Available until"
              extra="Required for the 'After due date' feedback mode"
            >
              <Input type="datetime-local" />
            </Form.Item>
            <Form.Item>
              <Button
                type="primary"
                htmlType="submit"
                icon={<SaveOutlined />}
                loading={upsertQuiz.isPending}
              >
                Save Settings
              </Button>
            </Form.Item>
          </Form>
        </Card>

        <Card title="Add from question bank">
          <QuestionBankBrowser
            quizActivityId={activityId}
            onQuestionsAdded={refreshQuestions}
          />
        </Card>

        {/* Questions */}
        <Card
          title={
            <Space>
              <Typography.Text strong>Questions</Typography.Text>
              <Tag>{questions.length}</Tag>
            </Space>
          }
          extra={
            <Button icon={<PlusOutlined />} onClick={openCreateQuestionModal}>
              Add Question
            </Button>
          }
        >
          {watchedQuestionsPerAttempt &&
            watchedQuestionsPerAttempt > 0 &&
            questions.length < watchedQuestionsPerAttempt * 2 && (
              <Alert
                type="warning"
                showIcon
                title="Small question pool"
                description="For best anti-cheating results, add at least twice as many questions as the per-attempt limit so students cannot trivially leak the full answer key."
                style={{ marginBottom: 16 }}
              />
            )}
          {questions.length === 0 ? (
            <Typography.Text type="secondary">
              No questions yet. Add one to get started.
            </Typography.Text>
          ) : (
            <Space orientation="vertical" style={{ width: "100%" }} size={0}>
              {questions.map((q, index) => (
                <div
                  key={q.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "12px 0",
                    borderBottom:
                      index < questions.length - 1
                        ? "1px solid rgba(0,0,0,0.06)"
                        : undefined,
                  }}
                >
                  <Space align="start">
                    <Tag style={{ marginTop: 2 }}>{index + 1}</Tag>
                    <div>
                      <Typography.Text strong style={{ display: "block" }}>
                        {q.prompt}
                      </Typography.Text>
                      <Space size="small">
                        <Tag color="blue">{q.type.replace("_", " ")}</Tag>
                        {q.type === "multiple_choice" && q.allowMultiple && (
                          <Tag color="purple">multi-select</Tag>
                        )}
                        <Typography.Text type="secondary">
                          {q.points} pt{q.points !== 1 ? "s" : ""}
                        </Typography.Text>
                      </Space>
                    </div>
                  </Space>
                  <Space size="small">
                    <Button
                      type="text"
                      size="small"
                      icon={<EyeOutlined />}
                      aria-label="Preview question"
                      onClick={() => setPreviewQuestion(q)}
                    />
                    <Button
                      type="text"
                      size="small"
                      icon={<EditOutlined />}
                      onClick={() => openEditModal(q)}
                    />
                    <Button
                      type="text"
                      danger
                      size="small"
                      icon={<DeleteOutlined />}
                      loading={deleteQuestion.isPending}
                      onClick={() => deleteQuestion.mutate({ id: q.id })}
                    />
                  </Space>
                </div>
              ))}
            </Space>
          )}
        </Card>
      </Space>

      <Modal
        title="Question Preview"
        open={previewQuestion !== null}
        onCancel={() => setPreviewQuestion(null)}
        footer={null}
      >
        {previewQuestion && (
          <Space orientation="vertical" style={{ width: "100%" }}>
            <Typography.Text strong style={{ display: "block" }}>
              {previewQuestion.prompt}
            </Typography.Text>
            <Space size="small">
              <Tag color="blue">{previewQuestion.type.replace("_", " ")}</Tag>
              <Typography.Text type="secondary">
                {previewQuestion.points} pt
                {previewQuestion.points !== 1 ? "s" : ""}
              </Typography.Text>
            </Space>
            {previewQuestion.type === "true_false" && (
              <Space orientation="vertical">
                <Tag>True</Tag>
                <Tag>False</Tag>
              </Space>
            )}
            {isStringArray(previewQuestion.options) && (
              <Space orientation="vertical">
                {previewQuestion.options.map((option, index) => (
                  <Tag key={option}>
                    {previewQuestion.type === "ordering"
                      ? `${index + 1}. `
                      : ""}
                    {option}
                  </Tag>
                ))}
              </Space>
            )}
            {isMatchingOptions(previewQuestion.options) && (
              <Space orientation="vertical">
                {previewQuestion.options.map(({ left, right }) => (
                  <Tag key={left}>
                    {left} → {right}
                  </Tag>
                ))}
              </Space>
            )}
            {(previewQuestion.type === "short_answer" ||
              previewQuestion.type === "fill_blank" ||
              previewQuestion.type === "essay") && (
              <Input placeholder="Student answer" disabled value="" />
            )}
          </Space>
        )}
      </Modal>

      <FormModal
        form={questionForm}
        title={editingQuestion ? "Edit Question" : "Add Question"}
        open={questionModalOpen}
        onCancel={closeQuestionModal}
        confirmLoading={createQuestion.isPending || updateQuestion.isPending}
        width={600}
        initialValues={DEFAULT_QUESTION_FORM_VALUES}
        onFinish={handleQuestionSubmit}
      >
        <QuestionFormFields form={questionForm} />
      </FormModal>

      <Divider />
    </>
  );
}
