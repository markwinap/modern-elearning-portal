"use client";

import { useState } from "react";
import { EditOutlined } from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  App,
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";

import { QuestionBankImporter } from "~/components/quiz/question-bank-importer";
import { QuestionFormFields } from "~/components/quiz/question-form-fields";
import { FormModal } from "~/components/ui/form-modal";
import {
  DEFAULT_QUESTION_FORM_VALUES,
  questionFormValuesToPayload,
  questionToFormValues,
  type QuestionFormSource,
  type QuestionFormValues,
} from "~/lib/question-form";
import { useTRPC } from "~/trpc/react";

interface Props {
  quizActivityId?: number;
  onQuestionsAdded?: () => void | Promise<void>;
}

interface BankQuestion extends QuestionFormSource {
  id: number;
  difficulty: "easy" | "medium" | "hard";
  tags: string[];
  explanation: string | null;
}

const BANK_DEFAULT_VALUES: QuestionFormValues = {
  ...DEFAULT_QUESTION_FORM_VALUES,
  difficulty: "medium",
  tags: "",
};

export function QuestionBankBrowser({
  quizActivityId,
  onQuestionsAdded,
}: Props) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<BankQuestion | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [randomCount, setRandomCount] = useState<number | null>(null);
  const [form] = Form.useForm<QuestionFormValues>();
  const { data = [], isLoading } = useQuery(
    trpc.questionBank.list.queryOptions({ search }),
  );

  function closeModal() {
    setOpen(false);
    setEditing(null);
    form.resetFields();
  }

  async function refreshQuestions() {
    await queryClient.invalidateQueries({
      queryKey: trpc.questionBank.list.queryKey(),
    });
  }

  const create = useMutation(
    trpc.questionBank.create.mutationOptions({
      onSuccess: async () => {
        await refreshQuestions();
        closeModal();
        message.success("Question created");
      },
      onError: (error) => message.error(error.message),
    }),
  );
  const update = useMutation(
    trpc.questionBank.update.mutationOptions({
      onSuccess: async () => {
        await refreshQuestions();
        closeModal();
        message.success("Question updated");
      },
      onError: (error) => message.error(error.message),
    }),
  );
  const remove = useMutation(
    trpc.questionBank.delete.mutationOptions({
      onSuccess: async () => {
        await refreshQuestions();
        message.success("Question deleted");
      },
      onError: (error) => message.error(error.message),
    }),
  );
  const add = useMutation(
    trpc.questionBank.addToQuiz.mutationOptions({
      onSuccess: async ({ added }) => {
        if (quizActivityId)
          await queryClient.invalidateQueries({
            queryKey: trpc.quiz.listQuestions.queryKey({
              activityId: quizActivityId,
            }),
          });
        await onQuestionsAdded?.();
        message.success(`Added ${added} questions`);
        setSelected([]);
      },
      onError: (error) => message.error(error.message),
    }),
  );

  function openCreate() {
    form.setFieldsValue(BANK_DEFAULT_VALUES);
    setEditing(null);
    setOpen(true);
  }

  function openEdit(question: BankQuestion) {
    form.setFieldsValue({
      ...questionToFormValues(question),
      difficulty: question.difficulty,
      tags: question.tags.join(", "),
      explanation: question.explanation ?? undefined,
    });
    setEditing(question);
    setOpen(true);
  }

  function submit(values: QuestionFormValues) {
    const payload = {
      ...questionFormValuesToPayload(values),
      difficulty: values.difficulty ?? "medium",
      tags:
        values.tags
          ?.split(",")
          .map((tag) => tag.trim())
          .filter(Boolean) ?? [],
      explanation: values.explanation?.trim() ?? undefined,
    };
    if (editing) update.mutate({ id: editing.id, ...payload });
    else create.mutate(payload);
  }

  return (
    <Space orientation="vertical" size="middle" style={{ width: "100%" }}>
      <Card>
        <Space wrap>
          <Input.Search
            aria-label="Search questions"
            placeholder="Search questions"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            style={{ width: 300 }}
          />
          <Button type="primary" onClick={openCreate}>
            New question
          </Button>
          <QuestionBankImporter />
          {quizActivityId && (
            <>
              <InputNumber
                min={1}
                max={selected.length || 1}
                value={randomCount}
                onChange={setRandomCount}
                placeholder="Random count"
                aria-label="Random draw count"
              />
              <Button
                disabled={!selected.length}
                loading={add.isPending}
                onClick={() =>
                  add.mutate({
                    quizActivityId,
                    questionIds: selected,
                    randomCount: randomCount ?? undefined,
                  })
                }
              >
                {randomCount ? "Draw random subset" : "Add selected to quiz"}
              </Button>
            </>
          )}
        </Space>
      </Card>
      <Table
        rowKey="id"
        loading={isLoading}
        dataSource={data}
        rowSelection={
          quizActivityId
            ? {
                selectedRowKeys: selected,
                onChange: (keys) => setSelected(keys.map(Number)),
              }
            : undefined
        }
        columns={[
          { title: "Question", dataIndex: "prompt" },
          {
            title: "Type",
            dataIndex: "type",
            render: (value: string) => <Tag>{value.replaceAll("_", " ")}</Tag>,
          },
          {
            title: "Difficulty",
            dataIndex: "difficulty",
            render: (value: string) => <Tag>{value}</Tag>,
          },
          {
            title: "Tags",
            dataIndex: "tags",
            render: (tags: string[]) =>
              tags.map((tag) => <Tag key={tag}>{tag}</Tag>),
          },
          {
            title: "Item analysis",
            render: (_, row) => (
              <Typography.Text>
                {row.attemptCount} attempts ·{" "}
                {row.correctRate === null
                  ? "No data"
                  : `${row.correctRate}% correct`}
              </Typography.Text>
            ),
          },
          { title: "Uses", dataIndex: "usageCount" },
          {
            title: "Actions",
            render: (_, row) => (
              <Space>
                <Button
                  type="text"
                  icon={<EditOutlined />}
                  aria-label="Edit question"
                  onClick={() => openEdit(row)}
                />
                <Popconfirm
                  title="Delete this question?"
                  onConfirm={() => remove.mutate({ id: row.id })}
                >
                  <Button danger type="text">
                    Delete
                  </Button>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
      <FormModal
        form={form}
        title={editing ? "Edit bank question" : "Create bank question"}
        open={open}
        onCancel={closeModal}
        confirmLoading={create.isPending || update.isPending}
        width={680}
        initialValues={BANK_DEFAULT_VALUES}
        onFinish={submit}
      >
        <QuestionFormFields form={form}>
          <Form.Item
            name="difficulty"
            label="Difficulty"
            rules={[{ required: true }]}
          >
            <Select
              options={["easy", "medium", "hard"].map((value) => ({
                value,
                label: value,
              }))}
            />
          </Form.Item>
          <Form.Item name="tags" label="Tags" extra="Comma-separated">
            <Input />
          </Form.Item>
          <Form.Item name="explanation" label="Explanation">
            <Input.TextArea rows={3} />
          </Form.Item>
        </QuestionFormFields>
      </FormModal>
    </Space>
  );
}
