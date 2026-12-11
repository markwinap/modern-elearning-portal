"use client";

import { useState } from "react";
import {
  Alert,
  Button,
  Input,
  Modal,
  Space,
  Tag,
  Typography,
  message,
} from "antd";

import { authClient } from "~/server/better-auth/client";

interface SetupResult {
  totpURI: string;
  backupCodes: string[];
}

type ModalMode = "enable" | "disable" | "backup-codes";

const MODAL_TITLES: Record<ModalMode, string> = {
  enable: "Enable two-factor authentication",
  disable: "Disable two-factor authentication",
  "backup-codes": "Backup codes",
};

/** Maps better-auth error codes to user-facing copy. */
function describeError(error: { code?: string; message?: string }): string {
  if (error.code === "INVALID_PASSWORD") return "Incorrect password.";
  if (error.code === "INVALID_CODE")
    return "Invalid code. Please try again or use a backup code.";
  if (error.code === "TOTP_ALREADY_ENABLED")
    return "Two-factor authentication is already enabled on this account.";
  return error.message ?? "Something went wrong. Please try again.";
}

/**
 * Opt-in TOTP two-factor authentication (SUGGESTIONS #12). Enabled from the
 * profile with a password confirmation; the user scans/imports the otpauth
 * URI into an authenticator app, verifies one code, and stores the backup
 * codes. Disabling and backup-code regeneration also require the password.
 */
export function TwoFactorSection() {
  const { data: session } = authClient.useSession();
  const enabled = session?.user.twoFactorEnabled ?? false;

  const [messageApi, contextHolder] = message.useMessage();
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<ModalMode>("enable");
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<SetupResult | null>(null);
  const [newCodes, setNewCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function openModal(mode: ModalMode) {
    setModalMode(mode);
    setModalOpen(true);
    setPassword("");
    setSetup(null);
    setNewCodes(null);
    setCode("");
    setError(null);
  }

  function closeModal() {
    setModalOpen(false);
  }

  async function handleEnableStep1() {
    setError(null);
    setLoading(true);
    try {
      const result = await authClient.twoFactor.enable({
        password,
        method: "totp",
      });
      if (result.error) {
        setError(describeError(result.error));
        return;
      }
      const data = result.data;
      if (data && "totpURI" in data && "backupCodes" in data) {
        setSetup({
          totpURI: String(data.totpURI),
          backupCodes: Array.isArray(data.backupCodes)
            ? data.backupCodes.map(String)
            : [],
        });
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleEnableStep2() {
    setError(null);
    setLoading(true);
    try {
      const result = await authClient.twoFactor.verifyTotp({ code });
      if (result.error) {
        setError(describeError(result.error));
        return;
      }
      messageApi.success("Two-factor authentication is now enabled.");
      closeModal();
    } finally {
      setLoading(false);
    }
  }

  async function handleDisable() {
    setError(null);
    setLoading(true);
    try {
      const result = await authClient.twoFactor.disable({ password });
      if (result.error) {
        setError(describeError(result.error));
        return;
      }
      messageApi.success("Two-factor authentication is now disabled.");
      closeModal();
    } finally {
      setLoading(false);
    }
  }

  async function handleRegenerate() {
    setError(null);
    setLoading(true);
    try {
      const result = await authClient.twoFactor.generateBackupCodes({
        password,
      });
      if (result.error) {
        setError(describeError(result.error));
        return;
      }
      const data = result.data;
      if (data && "backupCodes" in data && Array.isArray(data.backupCodes)) {
        setNewCodes(data.backupCodes.map(String));
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {contextHolder}
      {/* level 2 keeps the outline valid (h1 → h2); fontSize pinned to the
          old level-5 size to preserve the visual hierarchy inside the card. */}
      <Typography.Title level={2} style={{ fontSize: 16 }}>
        Two-Factor Authentication
      </Typography.Title>
      <Space orientation="vertical" style={{ width: "100%" }}>
        <div>
          <Typography.Text type="secondary">
            Add a second login step with an authenticator app (TOTP).{" "}
          </Typography.Text>
          {enabled ? <Tag color="green">Enabled</Tag> : <Tag>Not enabled</Tag>}
        </div>

        <Space wrap>
          {!enabled && (
            <Button type="primary" onClick={() => openModal("enable")}>
              Enable two-factor authentication
            </Button>
          )}
          {enabled && (
            <>
              <Button onClick={() => openModal("backup-codes")}>
                Regenerate backup codes
              </Button>
              <Button danger onClick={() => openModal("disable")}>
                Disable two-factor authentication
              </Button>
            </>
          )}
        </Space>
      </Space>

      <Modal
        title={MODAL_TITLES[modalMode]}
        open={modalOpen}
        onCancel={closeModal}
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

        {modalMode === "enable" && setup === null && (
          <Space orientation="vertical" style={{ width: "100%" }}>
            <Typography.Paragraph type="secondary">
              Confirm your password to generate an authenticator-app secret and
              a set of backup codes.
            </Typography.Paragraph>
            <Input.Password
              placeholder="Current password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              onPressEnter={handleEnableStep1}
            />
            <Button
              type="primary"
              loading={loading}
              disabled={password.length === 0}
              onClick={handleEnableStep1}
              block
            >
              Start Setup
            </Button>
          </Space>
        )}

        {modalMode === "enable" && setup !== null && (
          <Space orientation="vertical" style={{ width: "100%" }}>
            <Alert
              type="warning"
              showIcon
              title="Save your backup codes somewhere safe — they are only shown once."
              style={{ marginBottom: 8 }}
            />
            <Typography.Text strong>Authenticator setup</Typography.Text>
            <Typography.Paragraph copyable={{ text: setup.totpURI }}>
              <Typography.Text code style={{ wordBreak: "break-all" }}>
                {setup.totpURI}
              </Typography.Text>
            </Typography.Paragraph>
            <Typography.Text strong>Backup codes</Typography.Text>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 4,
                marginBottom: 8,
              }}
            >
              {setup.backupCodes.map((backupCode) => (
                <Typography.Text
                  key={backupCode}
                  code
                  copyable={{ text: backupCode }}
                >
                  {backupCode}
                </Typography.Text>
              ))}
            </div>
            <Typography.Text strong>
              Enter a code from your authenticator app to finish
            </Typography.Text>
            <Input
              placeholder="6-digit code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              maxLength={6}
              onPressEnter={handleEnableStep2}
            />
            <Button
              type="primary"
              loading={loading}
              disabled={code.trim().length === 0}
              onClick={handleEnableStep2}
              block
            >
              Verify &amp; Enable
            </Button>
          </Space>
        )}

        {modalMode === "disable" && (
          <Space orientation="vertical" style={{ width: "100%" }}>
            <Typography.Paragraph type="secondary">
              This removes your authenticator secret and backup codes. Your
              account will rely on your password only.
            </Typography.Paragraph>
            <Input.Password
              placeholder="Current password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              onPressEnter={handleDisable}
            />
            <Button
              danger
              type="primary"
              loading={loading}
              disabled={password.length === 0}
              onClick={handleDisable}
              block
            >
              Disable Two-Factor Authentication
            </Button>
          </Space>
        )}

        {modalMode === "backup-codes" && newCodes === null && (
          <Space orientation="vertical" style={{ width: "100%" }}>
            <Typography.Paragraph type="secondary">
              Generate a fresh set of backup codes. The previous codes stop
              working immediately.
            </Typography.Paragraph>
            <Input.Password
              placeholder="Current password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              onPressEnter={handleRegenerate}
            />
            <Button
              type="primary"
              loading={loading}
              disabled={password.length === 0}
              onClick={handleRegenerate}
              block
            >
              Generate Backup Codes
            </Button>
          </Space>
        )}

        {modalMode === "backup-codes" && newCodes !== null && (
          <Space orientation="vertical" style={{ width: "100%" }}>
            <Alert
              type="warning"
              showIcon
              title="These codes replace your old ones. Save them now."
              style={{ marginBottom: 8 }}
            />
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 4,
                marginBottom: 8,
              }}
            >
              {newCodes.map((backupCode) => (
                <Typography.Text
                  key={backupCode}
                  code
                  copyable={{ text: backupCode }}
                >
                  {backupCode}
                </Typography.Text>
              ))}
            </div>
            <Button onClick={closeModal} block>
              Done
            </Button>
          </Space>
        )}
      </Modal>
    </>
  );
}
