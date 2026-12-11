"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Input, Modal, Space, Typography, message } from "antd";
import { DeleteOutlined, DownloadOutlined } from "@ant-design/icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { authClient } from "~/server/better-auth/client";
import { useTRPC } from "~/trpc/react";

interface Props {
  role: string;
}

/**
 * Data export (portability) and self-service account deletion (erasure),
 * SUGGESTIONS #19. Deletion anonymizes the account: credentials and sessions
 * are destroyed and identity columns scrubbed, so the account can never sign
 * in again and the email is freed, while authored content stays with the
 * community it belongs to, detached from any identifiable person.
 */
export function DataPrivacySection({ role }: Props) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [messageApi, contextHolder] = message.useMessage();
  const [modalOpen, setModalOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const deleteAccount = useMutation(
    trpc.user.deleteAccount.mutationOptions({
      onSuccess: () => {
        // The account is gone; sign out so the dead session cannot linger,
        // then land on the homepage.
        void authClient.signOut({
          fetchOptions: {
            onSuccess: () => {
              router.push("/");
              router.refresh();
            },
          },
        });
      },
      onError: (err) => {
        setError(err.message);
      },
    }),
  );

  function openModal() {
    setModalOpen(true);
    setPassword("");
    setError(null);
  }

  async function handleExport() {
    setExporting(true);
    try {
      const data = await queryClient.fetchQuery(
        trpc.user.exportData.queryOptions(),
      );
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `my-data-export-${new Date()
        .toISOString()
        .slice(0, 10)}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      messageApi.success("Your data export has been downloaded.");
    } catch (err) {
      messageApi.error(
        err instanceof Error ? err.message : "Export failed. Try again.",
      );
    } finally {
      setExporting(false);
    }
  }

  function handleDelete() {
    setError(null);
    deleteAccount.mutate({ password });
  }

  return (
    <>
      {contextHolder}
      {/* level 2 keeps the outline valid (h1 → h2); fontSize pinned to the
          old level-5 size to preserve the visual hierarchy inside the card. */}
      <Typography.Title level={2} style={{ fontSize: 16 }}>
        Data &amp; Privacy
      </Typography.Title>
      <Space orientation="vertical" style={{ width: "100%" }}>
        <div>
          <Typography.Text type="secondary">
            Download a copy of everything we store about you — profile,
            enrollments, progress, grades, achievements, and messages.
          </Typography.Text>
        </div>
        <Button
          icon={<DownloadOutlined />}
          loading={exporting}
          onClick={handleExport}
        >
          Export my data
        </Button>

        {role !== "admin" && (
          <>
            <Typography.Title
              level={2}
              style={{ color: "#cf1322", fontSize: 16 }}
            >
              Danger Zone
            </Typography.Title>
            <Typography.Text type="secondary">
              Deleting your account is permanent. Your account is anonymized and
              can never sign in again; content you authored (courses, messages,
              announcements) stays with the community it belongs to, detached
              from you.
            </Typography.Text>
            <Button danger icon={<DeleteOutlined />} onClick={openModal}>
              Delete my account
            </Button>
          </>
        )}
      </Space>

      <Modal
        title="Delete account"
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        footer={null}
        destroyOnHidden
      >
        {error && (
          <Alert
            title={error}
            type="error"
            showIcon
            aria-live="assertive"
            style={{ marginBottom: 16 }}
          />
        )}
        <Typography.Paragraph>
          Enter your password to confirm. This cannot be undone.
        </Typography.Paragraph>
        <Input.Password
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="Your password"
          aria-label="Confirm password"
          onPressEnter={handleDelete}
        />
        <Space style={{ marginTop: 16 }}>
          <Button
            danger
            type="primary"
            loading={deleteAccount.isPending}
            disabled={password.length === 0}
            onClick={handleDelete}
          >
            Permanently delete my account
          </Button>
          <Button onClick={() => setModalOpen(false)}>Cancel</Button>
        </Space>
      </Modal>
    </>
  );
}
