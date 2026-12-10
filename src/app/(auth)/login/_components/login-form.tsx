"use client";

import { LockOutlined, MailOutlined } from "@ant-design/icons";
import { Alert, Button, Card, Form, Input, Space, Typography } from "antd";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { authClient } from "~/server/better-auth/client";

interface LoginFormValues {
  email: string;
  password: string;
}

/**
 * Sign-in form with an inline two-factor challenge stage. When the account
 * has 2FA enabled (SUGGESTIONS #12), better-auth answers the password step
 * with `{ twoFactorRedirect: true }` instead of a session and sets a
 * short-lived two-factor cookie; the code step then completes the sign-in.
 */
export function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [form] = Form.useForm<LoginFormValues>();
  // Non-null once the password step reported a pending two-factor challenge.
  const [challengeEmail, setChallengeEmail] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [useBackupCode, setUseBackupCode] = useState(false);

  async function handleSubmit(values: LoginFormValues) {
    setError(null);
    setLoading(true);
    try {
      const result = await authClient.signIn.email({
        email: values.email,
        password: values.password,
      });
      if (result.error) {
        setError(result.error.message ?? "Invalid email or password.");
        return;
      }
      const data = result.data;
      if (
        data &&
        typeof data === "object" &&
        "twoFactorRedirect" in data &&
        data.twoFactorRedirect
      ) {
        setChallengeEmail(values.email);
        setCode("");
        setUseBackupCode(false);
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify() {
    setError(null);
    setLoading(true);
    try {
      const result = useBackupCode
        ? await authClient.twoFactor.verifyBackupCode({ code })
        : await authClient.twoFactor.verifyTotp({ code });
      if (result.error) {
        const invalidCode =
          result.error.code === "INVALID_CODE" ||
          result.error.code === "INVALID_BACKUP_CODE";
        setError(
          invalidCode
            ? "Invalid code. Please try again."
            : (result.error.message ?? "Verification failed."),
        );
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  function resetToCredentials() {
    setChallengeEmail(null);
    setCode("");
    setUseBackupCode(false);
    setError(null);
  }

  if (challengeEmail !== null) {
    return (
      <Card style={{ width: 400, boxShadow: "0 2px 16px rgba(0,0,0,0.08)" }}>
        <Space orientation="vertical" size={24} style={{ width: "100%" }}>
          <div style={{ textAlign: "center" }}>
            <h1 style={{ marginBottom: 4, fontSize: 24, fontWeight: 600 }}>
              Two-Factor Verification
            </h1>
            <Typography.Text type="secondary">
              Enter the code from your authenticator app for{" "}
              <strong>{challengeEmail}</strong>.
            </Typography.Text>
          </div>

          {error && (
            <Alert title={error} type="error" showIcon aria-live="assertive" />
          )}

          <div>
            <Input
              aria-label={useBackupCode ? "Backup code" : "Verification code"}
              placeholder={useBackupCode ? "abcde-12345" : "6-digit code"}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              maxLength={useBackupCode ? 11 : 6}
              size="large"
              onPressEnter={handleVerify}
              disabled={loading}
              style={{ textAlign: "center", letterSpacing: 4 }}
            />
            <Button
              type="link"
              onClick={() => {
                setUseBackupCode((current) => !current);
                setCode("");
                setError(null);
              }}
              style={{ marginTop: 8 }}
            >
              {useBackupCode
                ? "Use an authenticator code instead"
                : "Use a backup code instead"}
            </Button>
          </div>

          <Form.Item style={{ marginBottom: 0 }}>
            <Button
              type="primary"
              size="large"
              block
              loading={loading}
              onClick={handleVerify}
              disabled={code.trim().length === 0}
            >
              Verify
            </Button>
          </Form.Item>

          <div style={{ textAlign: "center" }}>
            <Button type="link" onClick={resetToCredentials}>
              Sign in with a different account
            </Button>
          </div>
        </Space>
      </Card>
    );
  }

  return (
    <Card style={{ width: 400, boxShadow: "0 2px 16px rgba(0,0,0,0.08)" }}>
      <Space orientation="vertical" size={24} style={{ width: "100%" }}>
        <div style={{ textAlign: "center" }}>
          <h1 style={{ marginBottom: 4, fontSize: 24, fontWeight: 600 }}>
            Sign in to Modern E-Learning Portal
          </h1>
          <Typography.Text type="secondary">
            Don&apos;t have an account? <Link href="/register">Register</Link>
          </Typography.Text>
        </div>

        {error && (
          <Alert title={error} type="error" showIcon aria-live="assertive" />
        )}

        <Form
          form={form}
          layout="vertical"
          onFinish={handleSubmit}
          requiredMark={false}
        >
          <Form.Item
            name="email"
            label="Email"
            rules={[
              { required: true, message: "Email is required" },
              { type: "email", message: "Enter a valid email" },
            ]}
          >
            <Input
              prefix={<MailOutlined />}
              placeholder="you@example.com"
              size="large"
            />
          </Form.Item>

          <Form.Item
            name="password"
            label="Password"
            rules={[{ required: true, message: "Password is required" }]}
          >
            <Input.Password
              prefix={<LockOutlined />}
              placeholder="••••••••"
              size="large"
            />
          </Form.Item>

          <Form.Item style={{ marginBottom: 0 }}>
            <Button
              type="primary"
              htmlType="submit"
              size="large"
              loading={loading}
              block
            >
              Sign In
            </Button>
          </Form.Item>
        </Form>

        <div style={{ textAlign: "center" }}>
          <Link href="/forgot-password">Forgot password?</Link>
        </div>

        <div style={{ textAlign: "center" }}>
          <Button
            icon={
              <span style={{ marginRight: 8 }} aria-hidden="true">
                ⚡
              </span>
            }
            size="large"
            block
            onClick={() => authClient.signIn.social({ provider: "github" })}
            style={{ border: "1px solid #d9d9d9" }}
          >
            Continue with GitHub
          </Button>
        </div>
      </Space>
    </Card>
  );
}
