"use client";

import dynamic from "next/dynamic";
import rehypeSanitize from "rehype-sanitize";

// MDEditor.Markdown is the read-only preview bundled with @uiw/react-md-editor
const MDPreview = dynamic(
  () =>
    import("@uiw/react-md-editor").then((mod) => ({
      default: mod.default.Markdown,
    })),
  { ssr: false },
);

interface Props {
  source: string;
}

export function MarkdownPreview({ source }: Props) {
  return (
    <div data-color-mode="light">
      <MDPreview
        source={source}
        // @uiw/react-markdown-preview enables rehype-raw unconditionally, so
        // raw HTML in markdown would render as-is. rehype-sanitize runs after
        // rehype-raw in the plugin pipeline and strips scripts, iframes,
        // event handlers, and unsafe URL protocols from the tree.
        rehypePlugins={[rehypeSanitize]}
        style={{ padding: "8px 0", fontSize: 15, lineHeight: 1.75 }}
      />
    </div>
  );
}
