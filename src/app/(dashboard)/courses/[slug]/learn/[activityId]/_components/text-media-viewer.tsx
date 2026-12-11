"use client";

import { Card, Empty } from "antd";

import { MarkdownPreview } from "~/components/ui/markdown-preview";

interface Props {
  content: string | null;
}

export function TextMediaViewer({ content }: Props) {
  if (!content) {
    return (
      <Card>
        <Empty description="No content yet." />
      </Card>
    );
  }

  return (
    <Card>
      <MarkdownPreview source={content} />
    </Card>
  );
}
