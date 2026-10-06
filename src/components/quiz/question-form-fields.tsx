"use client";

import type { ReactNode } from "react";
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import {
  Button,
  Checkbox,
  Form,
  Input,
  InputNumber,
  Select,
  Space,
} from "antd";
import type { FormInstance } from "antd";

import type { QuestionFormValues } from "~/lib/question-form";
import { QUIZ_QUESTION_TYPE_OPTIONS, type QuizQuestionType } from "~/lib/quiz";

interface Props {
  form: FormInstance<QuestionFormValues>;
  children?: ReactNode;
}

const requiredListRule = {
  validator: (_: unknown, values: string[] | undefined) =>
    values && values.length >= 2 && values.every((value) => value.trim())
      ? Promise.resolve()
      : Promise.reject(new Error("Provide at least two non-empty options")),
};

const uniqueListRule = {
  validator: (_: unknown, values: string[] | undefined) =>
    values &&
    new Set(values.map((value) => value.trim())).size !== values.length
      ? Promise.reject(new Error("Items must be unique"))
      : Promise.resolve(),
};

export function QuestionFormFields({ form, children }: Props) {
  const questionType = Form.useWatch("type", form);
  const allowMultiple = Form.useWatch("allowMultiple", form) ?? false;
  const choiceOptions = Form.useWatch("choiceOptions", form) ?? [];

  function resetTypeFields(type: QuizQuestionType) {
    form.setFieldsValue({
      allowMultiple: false,
      choiceOptions: type === "multiple_choice" ? ["", ""] : undefined,
      matchingOptions:
        type === "matching"
          ? [
              { left: "", right: "" },
              { left: "", right: "" },
            ]
          : undefined,
      orderingOptions: type === "ordering" ? ["", ""] : undefined,
      correctAnswer: undefined,
    });
  }

  return (
    <>
      <Form.Item name="type" label="Question Type" rules={[{ required: true }]}>
        <Select
          options={[...QUIZ_QUESTION_TYPE_OPTIONS]}
          onChange={resetTypeFields}
        />
      </Form.Item>
      <Form.Item
        name="prompt"
        label="Question Prompt"
        rules={[{ required: true, whitespace: true }]}
      >
        <Input.TextArea rows={3} placeholder="Enter the question text…" />
      </Form.Item>

      {questionType === "multiple_choice" && (
        <>
          <Form.Item label="Answer Options" required>
            <Form.List name="choiceOptions" rules={[requiredListRule]}>
              {(fields, { add, remove }, { errors }) => (
                <Space orientation="vertical" style={{ width: "100%" }}>
                  {fields.map((field, index) => (
                    <Space key={field.key} style={{ width: "100%" }}>
                      <Form.Item
                        name={field.name}
                        noStyle
                        rules={[
                          { required: true, whitespace: true },
                          {
                            validator: (_, value: string) =>
                              choiceOptions.filter(
                                (option) => option.trim() === value?.trim(),
                              ).length > 1
                                ? Promise.reject(
                                    new Error("Options must be unique"),
                                  )
                                : Promise.resolve(),
                          },
                        ]}
                      >
                        <Input placeholder={`Option ${index + 1}`} />
                      </Form.Item>
                      <Button
                        type="text"
                        danger
                        icon={<DeleteOutlined />}
                        aria-label={`Remove option ${index + 1}`}
                        disabled={fields.length <= 2}
                        onClick={() => remove(field.name)}
                      />
                    </Space>
                  ))}
                  <Button icon={<PlusOutlined />} onClick={() => add("")}>
                    Add option
                  </Button>
                  <Form.ErrorList errors={errors} />
                </Space>
              )}
            </Form.List>
          </Form.Item>
          <Form.Item name="allowMultiple" valuePropName="checked">
            <Checkbox
              onChange={() => form.setFieldValue("correctAnswer", undefined)}
            >
              Allow multiple correct answers
            </Checkbox>
          </Form.Item>
          <Form.Item
            name="correctAnswer"
            label="Correct Answer"
            rules={[{ required: true, message: "Select a correct answer" }]}
          >
            <Select
              mode={allowMultiple ? "multiple" : undefined}
              options={choiceOptions
                .filter((option) => option.trim())
                .map((option) => ({ value: option, label: option }))}
              placeholder="Select correct answer"
              notFoundContent="Enter options above first"
            />
          </Form.Item>
        </>
      )}

      {questionType === "true_false" && (
        <Form.Item
          name="correctAnswer"
          label="Correct Answer"
          rules={[{ required: true }]}
        >
          <Select
            options={[
              { value: "true", label: "True" },
              { value: "false", label: "False" },
            ]}
          />
        </Form.Item>
      )}

      {(questionType === "short_answer" || questionType === "fill_blank") && (
        <Form.Item
          name="correctAnswer"
          label="Expected Answer"
          extra="Student answer must match exactly (case-sensitive)"
          rules={[{ required: true, whitespace: true }]}
        >
          <Input placeholder="Enter expected answer" />
        </Form.Item>
      )}

      {questionType === "matching" && (
        <Form.Item label="Matching Pairs" required>
          <Form.List
            name="matchingOptions"
            rules={[
              {
                validator: (_, values: { left: string; right: string }[]) => {
                  if (
                    !values ||
                    values.length < 2 ||
                    !values.every(
                      (value) => value.left?.trim() && value.right?.trim(),
                    )
                  )
                    return Promise.reject(
                      new Error("Provide at least two complete pairs"),
                    );
                  const left = values.map((value) => value.left.trim());
                  const right = values.map((value) => value.right.trim());
                  return new Set(left).size === left.length &&
                    new Set(right).size === right.length
                    ? Promise.resolve()
                    : Promise.reject(
                        new Error("Matching values must be unique"),
                      );
                },
              },
            ]}
          >
            {(fields, { add, remove }, { errors }) => (
              <Space orientation="vertical" style={{ width: "100%" }}>
                {fields.map((field, index) => (
                  <Space key={field.key} style={{ width: "100%" }}>
                    <Form.Item
                      name={[field.name, "left"]}
                      noStyle
                      rules={[{ required: true, whitespace: true }]}
                    >
                      <Input placeholder="Prompt" />
                    </Form.Item>
                    <Form.Item
                      name={[field.name, "right"]}
                      noStyle
                      rules={[{ required: true, whitespace: true }]}
                    >
                      <Input placeholder="Match" />
                    </Form.Item>
                    <Button
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      aria-label={`Remove pair ${index + 1}`}
                      disabled={fields.length <= 2}
                      onClick={() => remove(field.name)}
                    />
                  </Space>
                ))}
                <Button
                  icon={<PlusOutlined />}
                  onClick={() => add({ left: "", right: "" })}
                >
                  Add pair
                </Button>
                <Form.ErrorList errors={errors} />
              </Space>
            )}
          </Form.List>
        </Form.Item>
      )}

      {questionType === "ordering" && (
        <Form.Item
          label="Items in Correct Order"
          required
          extra="Enter items in the order students should arrange them."
        >
          <Form.List
            name="orderingOptions"
            rules={[requiredListRule, uniqueListRule]}
          >
            {(fields, { add, remove }, { errors }) => (
              <Space orientation="vertical" style={{ width: "100%" }}>
                {fields.map((field, index) => (
                  <Space key={field.key} style={{ width: "100%" }}>
                    <span>{index + 1}.</span>
                    <Form.Item
                      name={field.name}
                      noStyle
                      rules={[{ required: true, whitespace: true }]}
                    >
                      <Input placeholder={`Item ${index + 1}`} />
                    </Form.Item>
                    <Button
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      aria-label={`Remove item ${index + 1}`}
                      disabled={fields.length <= 2}
                      onClick={() => remove(field.name)}
                    />
                  </Space>
                ))}
                <Button icon={<PlusOutlined />} onClick={() => add("")}>
                  Add item
                </Button>
                <Form.ErrorList errors={errors} />
              </Space>
            )}
          </Form.List>
        </Form.Item>
      )}

      <Form.Item name="points" label="Points" rules={[{ required: true }]}>
        <InputNumber min={1} style={{ width: 120 }} />
      </Form.Item>
      <Form.Item
        name="recommendedTimeMins"
        label="Recommended Time (minutes)"
        extra="Estimated time a student should spend on this question."
        rules={[{ required: true }]}
      >
        <InputNumber min={0} style={{ width: 120 }} />
      </Form.Item>
      {children}
    </>
  );
}
