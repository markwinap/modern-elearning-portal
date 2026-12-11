"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Avatar,
  Button,
  Card,
  Col,
  Divider,
  Form,
  Input,
  Row,
  Select,
  Space,
  Switch,
  Tag,
  Typography,
  message,
  theme,
} from "antd";
import { LockOutlined, MailOutlined, UserOutlined } from "@ant-design/icons";

import { authClient } from "~/server/better-auth/client";
import { useTRPC } from "~/trpc/react";

import { DataPrivacySection } from "./data-privacy-section";
import { TwoFactorSection } from "./two-factor-section";

interface User {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: string | null;
}

interface Props {
  user: User;
}

interface ProfileFormValues {
  name: string;
}

interface PasswordFormValues {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

const ROLE_COLORS: Record<string, string> = {
  admin: "red",
  teacher: "blue",
  student: "green",
};

const DIGEST_OPTIONS = [
  { label: "Off", value: "off" },
  { label: "Daily", value: "daily" },
  { label: "Weekly", value: "weekly" },
];

function NotificationPreferencesSection() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [emailEnabled, setEmailEnabled] = useState(true);
  const [digestFrequency, setDigestFrequency] = useState<
    "off" | "daily" | "weekly"
  >("daily");

  const { data: preferences, isLoading } = useQuery(
    trpc.notification.getPreferences.queryOptions(),
  );

  const updatePreferences = useMutation(
    trpc.notification.updatePreferences.mutationOptions({
      onSuccess: async () => {
        message.success("Notification preferences saved.");
        await queryClient.invalidateQueries({
          queryKey: trpc.notification.getPreferences.queryKey(),
        });
      },
      onError: (error) => {
        message.error(error.message);
      },
    }),
  );

  useEffect(() => {
    if (preferences) {
      setEmailEnabled(preferences.emailEnabled);
      setDigestFrequency(preferences.digestFrequency);
    }
  }, [preferences]);

  function handleSave() {
    updatePreferences.mutate({ emailEnabled, digestFrequency });
  }

  return (
    <>
      {/* level 2 keeps the outline valid (h1 → h2); fontSize pinned to the
          old level-5 size to preserve the visual hierarchy inside the card. */}
      <Typography.Title level={2} style={{ fontSize: 16 }}>
        Email Notifications
      </Typography.Title>
      <Space orientation="vertical" style={{ width: "100%" }}>
        <div>
          <Switch
            checked={emailEnabled}
            onChange={setEmailEnabled}
            checkedChildren="On"
            unCheckedChildren="Off"
          />
          <Typography.Text style={{ marginLeft: 12 }}>
            Send me email notifications
          </Typography.Text>
        </div>

        <div>
          <Typography.Text style={{ display: "block", marginBottom: 8 }}>
            Digest frequency
          </Typography.Text>
          <Select
            value={digestFrequency}
            onChange={(value) => setDigestFrequency(value)}
            options={DIGEST_OPTIONS}
            style={{ width: 200 }}
            disabled={!emailEnabled}
            aria-label="Digest frequency"
          />
        </div>

        <Button
          type="primary"
          onClick={handleSave}
          loading={updatePreferences.isPending || isLoading}
        >
          Save Preferences
        </Button>
      </Space>
    </>
  );
}

export function ProfileForm({ user }: Props) {
  const [messageApi, contextHolder] = message.useMessage();
  const [profileForm] = Form.useForm<ProfileFormValues>();
  const [passwordForm] = Form.useForm<PasswordFormValues>();
  const { token } = theme.useToken();

  async function handleProfileSave(values: ProfileFormValues) {
    try {
      await authClient.updateUser({ name: values.name });
      messageApi.success("Profile updated!");
    } catch {
      messageApi.error("Failed to update profile.");
    }
  }

  async function handlePasswordChange(values: PasswordFormValues) {
    try {
      await authClient.changePassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
        revokeOtherSessions: false,
      });
      messageApi.success("Password changed!");
      passwordForm.resetFields();
    } catch {
      messageApi.error(
        "Failed to change password. Check your current password.",
      );
    }
  }

  return (
    <>
      {contextHolder}
      {/* Raw h1 (not Typography.Title) so the page has a level-one heading
          without the 38px Title size; matches the dashboard page pattern. */}
      <h1 style={{ marginBottom: 24, fontSize: 30, fontWeight: 600 }}>
        My Profile
      </h1>

      <Row gutter={[24, 24]}>
        {/* Avatar card */}
        <Col xs={24} md={8}>
          <Card>
            <Space
              orientation="vertical"
              align="center"
              style={{ width: "100%" }}
            >
              <Avatar
                size={96}
                src={user.image}
                icon={<UserOutlined />}
                style={{ background: token.colorPrimary }}
              />
              {/* Not a heading — keeps the document outline flat (h1 page
                  title, h2 sections) so heading-order never skips a level. */}
              <Typography.Text strong style={{ fontSize: 20 }}>
                {user.name}
              </Typography.Text>
              <Typography.Text type="secondary">{user.email}</Typography.Text>
              <Tag color={ROLE_COLORS[user.role ?? "student"] ?? "default"}>
                {user.role ?? "student"}
              </Tag>
            </Space>
          </Card>
        </Col>

        {/* Edit forms */}
        <Col xs={24} md={16}>
          <Card title="Account Details">
            <Form
              form={profileForm}
              layout="vertical"
              initialValues={{ name: user.name, email: user.email }}
              onFinish={handleProfileSave}
            >
              <Form.Item
                name="name"
                label="Display Name"
                rules={[
                  { required: true, min: 1, message: "Name is required" },
                ]}
              >
                <Input prefix={<UserOutlined />} placeholder="Your name" />
              </Form.Item>

              {/* name="email" so the Form.Item label is associated with the
                  (disabled) input — axe `label` requires an association. */}
              <Form.Item label="Email" name="email">
                <Input
                  prefix={<MailOutlined />}
                  disabled
                  style={{ color: token.colorTextSecondary }}
                />
              </Form.Item>

              <Form.Item style={{ marginBottom: 0 }}>
                <Button type="primary" htmlType="submit">
                  Save Changes
                </Button>
              </Form.Item>
            </Form>

            <Divider />

            {/* level 2 keeps the outline valid (h1 → h2); fontSize pinned to
                the old level-5 size to preserve the visual hierarchy. */}
            <Typography.Title level={2} style={{ fontSize: 16 }}>
              Change Password
            </Typography.Title>
            <Form
              form={passwordForm}
              layout="vertical"
              onFinish={handlePasswordChange}
            >
              <Form.Item
                name="currentPassword"
                label="Current Password"
                rules={[
                  { required: true, message: "Enter your current password" },
                ]}
              >
                <Input.Password prefix={<LockOutlined />} />
              </Form.Item>

              <Form.Item
                name="newPassword"
                label="New Password"
                rules={[
                  { required: true, message: "Enter a new password" },
                  { min: 8, message: "Password must be at least 8 characters" },
                ]}
              >
                <Input.Password prefix={<LockOutlined />} />
              </Form.Item>

              <Form.Item
                name="confirmPassword"
                label="Confirm New Password"
                dependencies={["newPassword"]}
                rules={[
                  { required: true, message: "Confirm your new password" },
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      if (!value || getFieldValue("newPassword") === value) {
                        return Promise.resolve();
                      }
                      return Promise.reject(
                        new Error("Passwords do not match"),
                      );
                    },
                  }),
                ]}
              >
                <Input.Password prefix={<LockOutlined />} />
              </Form.Item>

              <Form.Item style={{ marginBottom: 0 }}>
                <Button htmlType="submit">Change Password</Button>
              </Form.Item>
            </Form>

            <Divider />

            <NotificationPreferencesSection />

            <Divider />

            <TwoFactorSection />

            <Divider />

            <DataPrivacySection role={user.role ?? "student"} />
          </Card>
        </Col>
      </Row>
    </>
  );
}
