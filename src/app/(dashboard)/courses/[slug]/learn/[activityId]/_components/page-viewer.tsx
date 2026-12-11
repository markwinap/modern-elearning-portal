"use client";

import { useEffect, useState } from "react";

import DOMPurify from "isomorphic-dompurify";
import { Card, Empty } from "antd";

interface Props {
  content: string | null;
}

export function PageViewer({ content }: Props) {
  const [safeHtml, setSafeHtml] = useState<string | null>(null);

  useEffect(() => {
    // DOMPurify removes scripts, event handlers, and unsafe URL protocols —
    // including obfuscated javascript: URLs with embedded whitespace that a
    // hand-rolled regex check would let through (browsers strip the
    // whitespace when resolving URLs).
    setSafeHtml(content ? DOMPurify.sanitize(content) : null);
  }, [content]);

  if (!content) {
    return (
      <Card>
        <Empty description="No content yet." />
      </Card>
    );
  }

  return (
    <Card>
      {safeHtml !== null && (
        <div
          className="prose"
          style={{ maxWidth: "none", lineHeight: 1.75, fontSize: 15 }}
          dangerouslySetInnerHTML={{ __html: safeHtml }}
        />
      )}
    </Card>
  );
}
