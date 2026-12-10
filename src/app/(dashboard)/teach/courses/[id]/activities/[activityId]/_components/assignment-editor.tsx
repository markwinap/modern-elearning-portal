"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from "antd";
import { EyeOutlined, SaveOutlined } from "@ant-design/icons";

import { useTRPC, type RouterOutputs } from "~/trpc/react";
import { MarkdownEditor } from "~/components/ui/markdown-editor";
import { MarkdownPreview } from "~/components/ui/markdown-preview";

type Submission = RouterOutputs["assignment"]["listSubmissions"][number];
type AssignmentSettingsData = RouterOutputs["assignment"]["getAssignment"];

interface Props {
  activityId: number;
}

const LATE_POLICIES = [
  { value: "accept_late", label: "Accept late submissions" },
  { value: "late_penalty", label: "Accept late (with penalty)" },
  { value: "reject_late", label: "Reject late submissions" },
];

function formatDateForInput(d: Date): string {
  const year = d.getFullYear().toString().padStart(4, "0");
  const month = (d.getMonth() + 1).toString().padStart(2, "0");
  const day = d.getDate().toString().padStart(2, "0");
  const hours = d.getHours().toString().padStart(2, "0");
  const minutes = d.getMinutes().toString().padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function parseInputDate(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return undefined;
  return d;
}

interface SettingsCardProps {
  activityId: number;
  assignment: AssignmentSettingsData;
}

/**
 * Settings form for an assignment. Rendered only once the settings query
 * has resolved, and initialized from the loaded assignment at mount — the
 * markdown editor only picks up its `markdown` prop on mount (later prop
 * changes are not reflected), so seeding state after mount would show a
 * blank editor.
 */
function SettingsCard({ activityId, assignment }: SettingsCardProps) {
  const trpc = useTRPC();
  const [messageApi, contextHolder] = message.useMessage();
  const queryClient = useQueryClient();

  const [instructions, setInstructions] = useState(
    assignment?.instructions ?? "",
  );
  const [dueDate, setDueDate] = useState<string | null>(
    assignment?.dueDate
      ? formatDateForInput(new Date(assignment.dueDate))
      : null,
  );
  const [latePolicy, setLatePolicy] = useState<string>(
    assignment?.latePolicy ?? "accept_late",
  );
  const [maxSubmissions, setMaxSubmissions] = useState<number | null>(
    assignment?.maxSubmissions ?? null,
  );

  const upsertAssignment = useMutation(
    trpc.assignment.upsertAssignment.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: trpc.assignment.getAssignment.queryKey({ activityId }),
        });
        void messageApi.success("Assignment settings saved!");
      },
      onError: (err: { message: string }) => void messageApi.error(err.message),
    }),
  );

  function handleSaveSettings() {
    upsertAssignment.mutate({
      activityId,
      instructions: instructions.trim() || undefined,
      dueDate: parseInputDate(dueDate ?? undefined),
      latePolicy: latePolicy as "accept_late" | "late_penalty" | "reject_late",
      maxSubmissions: maxSubmissions ?? undefined,
    });
  }

  return (
    <>
      {contextHolder}
      <Card
        title={<Typography.Text strong>Assignment Settings</Typography.Text>}
      >
        <Space orientation="vertical" style={{ width: "100%" }} size="middle">
          <div>
            <Typography.Text strong>Instructions</Typography.Text>
            <div style={{ marginTop: 8 }}>
              <MarkdownEditor
                markdown={instructions}
                onChange={setInstructions}
              />
            </div>
          </div>
          <Space wrap>
            <Space orientation="vertical" size={4}>
              <Typography.Text type="secondary">Due date</Typography.Text>
              <Input
                type="datetime-local"
                value={dueDate ?? ""}
                onChange={(e) => setDueDate(e.target.value || null)}
              />
            </Space>
            <Space orientation="vertical" size={4}>
              <Typography.Text type="secondary">Late policy</Typography.Text>
              <Select
                value={latePolicy}
                onChange={setLatePolicy}
                options={LATE_POLICIES}
                style={{ width: 240 }}
              />
            </Space>
            <Space orientation="vertical" size={4}>
              <Typography.Text type="secondary">
                Max submissions (blank = unlimited)
              </Typography.Text>
              <InputNumber
                min={1}
                max={10}
                value={maxSubmissions}
                onChange={(value) => setMaxSubmissions(value ?? null)}
              />
            </Space>
          </Space>
          <Button
            type="primary"
            icon={<SaveOutlined />}
            loading={upsertAssignment.isPending}
            onClick={handleSaveSettings}
          >
            Save settings
          </Button>
        </Space>
      </Card>
    </>
  );
}

export function AssignmentEditor({ activityId }: Props) {
  const trpc = useTRPC();
  const [messageApi, contextHolder] = message.useMessage();
  const queryClient = useQueryClient();

  const { data: assignment } = useQuery(
    trpc.assignment.getAssignment.queryOptions({ activityId }),
  );
  const { data: submissions = [] } = useQuery(
    trpc.assignment.listSubmissions.queryOptions({ activityId }),
  );

  const [selectedSubmission, setSelectedSubmission] =
    useState<Submission | null>(null);
  const [gradeOpen, setGradeOpen] = useState(false);
  const [gradeForm] = Form.useForm<{
    rawScore: number;
    maxScore: number;
    feedback: string;
  }>();

  const submitGrade = useMutation(
    trpc.gradebook.submitGrade.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: trpc.assignment.listSubmissions.queryKey({
            activityId,
          }),
        });
        void messageApi.success("Grade saved!");
        setGradeOpen(false);
        gradeForm.resetFields();
      },
      onError: (err: { message: string }) => void messageApi.error(err.message),
    }),
  );

  function openGrade(submission: Submission) {
    setSelectedSubmission(submission);
    setGradeOpen(true);
    gradeForm.setFieldsValue({
      rawScore: submission.rawScore ?? undefined,
      maxScore: submission.maxScore ?? 100,
      feedback: submission.feedback ?? "",
    });
  }

  function handleGrade(values: {
    rawScore: number;
    maxScore: number;
    feedback: string;
  }) {
    if (!selectedSubmission) return;
    submitGrade.mutate({
      activityId,
      userId: selectedSubmission.userId,
      rawScore: values.rawScore,
      maxScore: values.maxScore,
      feedback: values.feedback?.trim() || undefined,
    });
  }

  return (
    <>
      {contextHolder}
      <Space orientation="vertical" style={{ width: "100%" }} size="large">
        {assignment !== undefined && (
          <SettingsCard activityId={activityId} assignment={assignment} />
        )}

        <Card
          title={
            <Typography.Text strong>
              Submissions ({submissions.length})
            </Typography.Text>
          }
        >
          <Table<Submission>
            dataSource={submissions}
            rowKey="id"
            pagination={false}
            columns={[
              {
                title: "Student",
                render: (_, record) =>
                  record.studentName ?? record.studentEmail ?? record.userId,
              },
              {
                title: "Submitted",
                render: (_, record) =>
                  record.submittedAt
                    ? new Date(record.submittedAt).toLocaleString()
                    : "—",
              },
              {
                title: "Late",
                render: (_, record) =>
                  record.isLate ? <Tag color="orange">Late</Tag> : "—",
              },
              {
                title: "Work",
                render: (_, record) => (
                  <Space size={4}>
                    <Typography.Text ellipsis style={{ maxWidth: 220 }}>
                      {record.content}
                    </Typography.Text>
                    {record.attachmentKey && (
                      <Typography.Link
                        href={record.attachmentKey}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Attachment
                      </Typography.Link>
                    )}
                  </Space>
                ),
              },
              {
                title: "Grade",
                render: (_, record) =>
                  record.gradedAt !== null ? (
                    <Tag color="blue">
                      {record.rawScore ?? "—"}/{record.maxScore ?? "—"}
                      {record.letterGrade ? ` · ${record.letterGrade}` : ""}
                    </Tag>
                  ) : (
                    <Tag>Ungraded</Tag>
                  ),
              },
              {
                title: "Actions",
                render: (_, record) => (
                  <Space>
                    <Button
                      size="small"
                      icon={<EyeOutlined />}
                      onClick={() => setSelectedSubmission(record)}
                    >
                      View
                    </Button>
                    <Button size="small" onClick={() => openGrade(record)}>
                      {record.gradedAt !== null ? "Regrade" : "Grade"}
                    </Button>
                  </Space>
                ),
              },
            ]}
          />
        </Card>
      </Space>

      <Modal
        title="Grade submission"
        open={gradeOpen}
        onCancel={() => setGradeOpen(false)}
        onOk={() => gradeForm.submit()}
        confirmLoading={submitGrade.isPending}
      >
        {selectedSubmission && (
          <Card size="small" title="Submission" style={{ marginBottom: 16 }}>
            <MarkdownPreview source={selectedSubmission.content ?? ""} />
            {selectedSubmission.attachmentKey && (
              <Typography.Link
                href={selectedSubmission.attachmentKey}
                target="_blank"
                rel="noreferrer"
              >
                {selectedSubmission.attachmentName ?? "Attachment"}
              </Typography.Link>
            )}
          </Card>
        )}
        <Form form={gradeForm} onFinish={handleGrade} layout="vertical">
          <Space>
            <Form.Item
              label="Score"
              name="rawScore"
              rules={[{ required: true, min: 0, type: "number" }]}
            >
              <InputNumber min={0} />
            </Form.Item>
            <Form.Item
              label="Out of"
              name="maxScore"
              rules={[{ required: true, min: 1, type: "number" }]}
            >
              <InputNumber min={1} />
            </Form.Item>
          </Space>
          <Form.Item label="Feedback" name="feedback">
            <Input.TextArea rows={4} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="Submission"
        open={!!selectedSubmission && !gradeOpen}
        onCancel={() => setSelectedSubmission(null)}
        footer={null}
        width={720}
      >
        {selectedSubmission && (
          <Space orientation="vertical" style={{ width: "100%" }} size="large">
            <Typography.Text strong>
              {selectedSubmission.studentName ??
                selectedSubmission.studentEmail}
            </Typography.Text>
            <MarkdownPreview source={selectedSubmission.content ?? ""} />
            {selectedSubmission.attachmentKey && (
              <Typography.Link
                href={selectedSubmission.attachmentKey}
                target="_blank"
                rel="noreferrer"
              >
                {selectedSubmission.attachmentName ?? "Attachment"}
              </Typography.Link>
            )}
            <Typography.Text type="secondary">
              Submitted{" "}
              {new Date(selectedSubmission.submittedAt).toLocaleString()}
              {selectedSubmission.isLate ? " (late)" : ""}
            </Typography.Text>
          </Space>
        )}
      </Modal>
    </>
  );
}
