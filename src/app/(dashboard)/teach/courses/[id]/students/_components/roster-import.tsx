"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTRPC } from "~/trpc/react";

import { useState } from "react";
import {
  Alert,
  Button,
  Input,
  Modal,
  Space,
  Typography,
  Upload,
  message,
} from "antd";
import { UploadOutlined } from "@ant-design/icons";

import { type RouterOutputs } from "~/trpc/react";

interface Props {
  courseId: number;
}

type ImportResult = RouterOutputs["enrollment"]["importRoster"];

const MAX_REPORTED_ERRORS = 10;

export function RosterImport({ courseId }: Props) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [messageApi, contextHolder] = message.useMessage();
  const [open, setOpen] = useState(false);
  const [csv, setCsv] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);

  const importRoster = useMutation(
    trpc.enrollment.importRoster.mutationOptions({
      onSuccess: (res) => {
        setResult(res);
        void queryClient.invalidateQueries({
          queryKey: trpc.enrollment.getStudents.queryKey({ courseId }),
        });
        messageApi.success(`Enrolled ${res.enrolled} student(s)`);
      },
      onError: (err) => messageApi.error(err.message),
    }),
  );

  const handleFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      setCsv(typeof reader.result === "string" ? reader.result : "");
      setResult(null);
    };
    reader.readAsText(file);
  };

  const closeModal = () => {
    setOpen(false);
    setCsv("");
    setResult(null);
  };

  return (
    <>
      {contextHolder}
      <Button icon={<UploadOutlined />} onClick={() => setOpen(true)}>
        Import Roster
      </Button>
      <Modal
        title="Import roster from CSV"
        open={open}
        onCancel={closeModal}
        onOk={() => importRoster.mutate({ courseId, csv })}
        okText="Import"
        confirmLoading={importRoster.isPending}
        okButtonProps={{ disabled: csv.trim().length === 0 }}
        cancelText="Cancel"
      >
        <Space orientation="vertical" style={{ width: "100%" }} size="middle">
          <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
            One student per line: <Typography.Text code>email</Typography.Text>,
            with an optional name in a second column. A header row is optional.
            Students are matched to existing accounts by email — unknown emails
            are reported, not created. Existing enrollments are skipped
            (previously rejected students are re-admitted).
          </Typography.Paragraph>

          <Upload
            accept=".csv,text/csv"
            maxCount={1}
            showUploadList={false}
            beforeUpload={(file) => {
              handleFile(file);
              return false;
            }}
          >
            <Button>Choose CSV file…</Button>
          </Upload>

          <Input.TextArea
            rows={6}
            value={csv}
            onChange={(e) => {
              setCsv(e.target.value);
              setResult(null);
            }}
            placeholder={
              "email,name\nalice@example.com,Alice\nbob@example.com,Bob"
            }
          />

          {result && (
            <Alert
              type={result.enrolled > 0 ? "success" : "info"}
              showIcon
              message={`Enrolled ${result.enrolled}, skipped ${result.skipped}, ${result.errors.length} error${result.errors.length === 1 ? "" : "s"}`}
              description={
                result.errors.length > 0 ? (
                  <ul style={{ margin: 0, paddingInlineStart: 18 }}>
                    {result.errors.slice(0, MAX_REPORTED_ERRORS).map((err) => (
                      <li key={`${err.line}-${err.email}`}>
                        Line {err.line}: {err.email} — {err.reason}
                      </li>
                    ))}
                    {result.errors.length > MAX_REPORTED_ERRORS && (
                      <li>
                        …and {result.errors.length - MAX_REPORTED_ERRORS} more
                      </li>
                    )}
                  </ul>
                ) : null
              }
            />
          )}
        </Space>
      </Modal>
    </>
  );
}
