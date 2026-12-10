"use client";

import { useState } from "react";

import { Alert, Button, message } from "antd";

import { authClient } from "~/server/better-auth/client";

interface Props {
  /** Name of the user being impersonated (the current session's user). */
  userName: string;
}

/**
 * Shown in the dashboard shell whenever the active session is an impersonation
 * session (`session.impersonatedBy` set). The stop button restores the admin's
 * own session via better-auth's `stop-impersonating` endpoint (the admin
 * session token is kept in a separate cookie by the admin plugin).
 */
export function ImpersonationBanner({ userName }: Props) {
  const [messageApi, contextHolder] = message.useMessage();
  const [stopping, setStopping] = useState(false);

  const stopImpersonating = async () => {
    setStopping(true);
    try {
      const { error } = await authClient.admin.stopImpersonating();
      if (error) {
        messageApi.error(error.message ?? "Failed to stop impersonation");
        return;
      }
      // Full navigation: the session cookie is restored to the admin's own
      // session, so every server component must re-render with it.
      window.location.assign("/admin/users");
    } catch {
      messageApi.error("Failed to stop impersonation");
    } finally {
      setStopping(false);
    }
  };

  return (
    <>
      {contextHolder}
      <Alert
        banner
        type="warning"
        showIcon
        title={
          <span>
            You are viewing the portal as <strong>{userName}</strong>. Actions
            you take are recorded in the audit log.
          </span>
        }
        action={
          <Button
            size="small"
            danger
            loading={stopping}
            onClick={() => void stopImpersonating()}
          >
            Stop impersonation
          </Button>
        }
      />
    </>
  );
}
