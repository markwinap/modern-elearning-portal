"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Card,
  Empty,
  Space,
  Tag,
  Typography,
  Upload,
  message,
} from "antd";
import {
  UploadOutlined,
  PaperClipOutlined,
  CheckCircleOutlined,
} from "@ant-design/icons";
import { upload } from "@vercel/blob/client";
import type { UploadProps } from "antd";

import { useTRPC } from "~/trpc/react";
import { MarkdownEditor } from "~/components/ui/markdown-editor";
import { MarkdownPreview } from "~/components/ui/markdown-preview";

type UploadRequestOption = NonNullable<
  Parameters<NonNullable<UploadProps["customRequest"]>>[0]
>;

interface Props {
  activityId: number;
  isCompleted: boolean;
  onComplete: () => void;
}

const LATE_POLICY_LABELS: Record<string, string> = {
  accept_late: "Late submissions accepted",
  late_penalty: "Late submissions accepted with a penalty",
  reject_late: "Late submissions are not accepted",
};

export function AssignmentViewer({
  activityId,
  isCompleted,
  onComplete,
}: Props) {
  const trpc = useTRPC();
  const [messageApi, contextHolder] = message.useMessage();
  const queryClient = useQueryClient();

  const [content, setContent] = useState("");
  const [attachment, setAttachment] = useState<{
    url: string;
    name: string;
  } | null>(null);
  const [uploading, setUploading] = useState(false);

  const { data: assignment, isLoading } = useQuery(
    trpc.assignment.getAssignment.queryOptions({ activityId }),
  );
  const { data: submissions = [] } = useQuery(
    trpc.assignment.listSubmissions.queryOptions({ activityId }),
  );

  const submit = useMutation(
    trpc.assignment.submit.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: trpc.assignment.listSubmissions.queryKey({
            activityId,
          }),
        });
        void messageApi.success("Submission saved!");
        setContent("");
        setAttachment(null);
        onComplete();
      },
      onError: (err: { message: string }) => {
        void messageApi.error(err.message);
      },
    }),
  );

  const handleUpload = async (options: UploadRequestOption) => {
    const file = options.file as File;
    setUploading(true);
    try {
      const blob = await upload(`assignment-submissions/${file.name}`, file, {
        access: "public",
        handleUploadUrl: "/api/upload/assignment",
      });
      setAttachment({ url: blob.url, name: file.name });
      void messageApi.success("Attachment uploaded");
    } catch (err) {
      void messageApi.error((err as Error).message ?? "Upload failed");
      options.onError?.(err as Error);
    } finally {
      setUploading(false);
    }
  };

  if (isLoading) {
    return (
      <>
        {contextHolder}
        <Card loading />
      </>
    );
  }

  if (!assignment) {
    return (
      <>
        {contextHolder}
        <Empty description="This assignment is not configured yet." />
      </>
    );
  }

  const now = new Date();
  const isPastDue =
    assignment.dueDate !== null && now > new Date(assignment.dueDate);
  const rejectsLate = isPastDue && assignment.latePolicy === "reject_late";
  const canSubmit =
    !rejectsLate &&
    (assignment.maxSubmissions === null ||
      submissions.length < assignment.maxSubmissions);

  const latest = submissions[0] ?? null;

  return (
    <>
      {contextHolder}
      <Space orientation="vertical" style={{ width: "100%" }} size="large">
        <Card title="Instructions">
          {assignment.instructions ? (
            <MarkdownPreview source={assignment.instructions} />
          ) : (
            <Typography.Text type="secondary">
              No instructions provided.
            </Typography.Text>
          )}
          <Space wrap style={{ marginTop: 12 }}>
            <Tag color="gold">{LATE_POLICY_LABELS[assignment.latePolicy]}</Tag>
            {assignment.dueDate && (
              <Typography.Text type="secondary">
                Due: {new Date(assignment.dueDate).toLocaleString()}
                {isPastDue ? " (past due)" : ""}
              </Typography.Text>
            )}
            {assignment.maxSubmissions !== null && (
              <Typography.Text type="secondary">
                Up to {assignment.maxSubmissions} submission
                {assignment.maxSubmissions === 1 ? "" : "s"}
              </Typography.Text>
            )}
          </Space>
        </Card>

        {canSubmit && (
          <Card title="Submit your work">
            <Space
              orientation="vertical"
              style={{ width: "100%" }}
              size="middle"
            >
              <MarkdownEditor markdown={content} onChange={setContent} />
              <Space wrap>
                <Upload
                  accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.csv,.jpg,.jpeg,.png,.webp"
                  showUploadList={false}
                  customRequest={handleUpload}
                >
                  <Button icon={<UploadOutlined />} loading={uploading}>
                    {attachment ? "Replace attachment" : "Attach a file"}
                  </Button>
                </Upload>
                {attachment && (
                  <Typography.Link
                    href={attachment.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <PaperClipOutlined /> {attachment.name}
                  </Typography.Link>
                )}
              </Space>
              <Button
                type="primary"
                loading={submit.isPending}
                disabled={(!content.trim() && !attachment) || uploading}
                onClick={() =>
                  submit.mutate({
                    activityId,
                    content: content.trim() || undefined,
                    attachmentKey: attachment?.url,
                    attachmentName: attachment?.name,
                  })
                }
              >
                Submit
              </Button>
            </Space>
          </Card>
        )}

        {!canSubmit && (
          <Card>
            <Typography.Text type="secondary">
              {rejectsLate
                ? "The due date has passed and late submissions are not accepted for this assignment."
                : "You have reached the maximum number of submissions for this assignment."}
            </Typography.Text>
          </Card>
        )}

        {latest && (
          <Card title="Your latest submission">
            <Space orientation="vertical" style={{ width: "100%" }}>
              <Typography.Text type="secondary">
                Submitted {new Date(latest.submittedAt).toLocaleString()}
                {latest.isLate ? " (late)" : ""}
              </Typography.Text>
              {latest.content && <MarkdownPreview source={latest.content} />}
              {latest.attachmentKey && (
                <Typography.Link
                  href={latest.attachmentKey}
                  target="_blank"
                  rel="noreferrer"
                >
                  <PaperClipOutlined /> {latest.attachmentName ?? "Attachment"}
                </Typography.Link>
              )}
              {latest.gradedAt !== null ? (
                <Card size="small" title="Grade">
                  <Space wrap>
                    <Tag color="blue">
                      {latest.rawScore ?? "—"}/{latest.maxScore ?? "—"} (
                      {latest.percentage !== null
                        ? `${Math.round(latest.percentage)}%`
                        : "—"}
                      {latest.letterGrade ? ` · ${latest.letterGrade}` : ""})
                    </Tag>
                    {isCompleted && (
                      <Tag icon={<CheckCircleOutlined />} color="success">
                        Completed
                      </Tag>
                    )}
                  </Space>
                  {latest.feedback && (
                    <Typography.Paragraph style={{ marginTop: 8 }}>
                      {latest.feedback}
                    </Typography.Paragraph>
                  )}
                </Card>
              ) : (
                <Typography.Text type="secondary">
                  Awaiting grading.
                </Typography.Text>
              )}
            </Space>
          </Card>
        )}

        {submissions.length > 1 && (
          <Card title="Previous submissions">
            <Space orientation="vertical" style={{ width: "100%" }}>
              {submissions.slice(1).map((submission) => (
                <Typography.Text key={submission.id} type="secondary">
                  {new Date(submission.submittedAt).toLocaleString()}
                  {submission.isLate ? " (late)" : ""}
                  {submission.gradedAt !== null
                    ? ` — graded ${submission.rawScore ?? "—"}/${
                        submission.maxScore ?? "—"
                      }`
                    : " — awaiting grading"}
                </Typography.Text>
              ))}
            </Space>
          </Card>
        )}
      </Space>
    </>
  );
}
