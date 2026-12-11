"use client";

import dynamic from "next/dynamic";

// Dynamically import to avoid SSR issues — MDXEditor uses browser-only APIs
const MDXEditor = dynamic(
  () =>
    import("@mdxeditor/editor").then(
      ({
        MDXEditor: Editor,
        headingsPlugin,
        listsPlugin,
        quotePlugin,
        thematicBreakPlugin,
        markdownShortcutPlugin,
        linkPlugin,
        linkDialogPlugin,
        toolbarPlugin,
        UndoRedo,
        Separator,
        BoldItalicUnderlineToggles,
        BlockTypeSelect,
        ListsToggle,
        CreateLink,
        InsertThematicBreak,
      }) => {
        function MDXEditorWrapper({
          markdown,
          onChange,
        }: {
          markdown: string;
          onChange: (v: string) => void;
        }) {
          return (
            <Editor
              markdown={markdown}
              onChange={onChange}
              plugins={[
                headingsPlugin(),
                listsPlugin(),
                quotePlugin(),
                thematicBreakPlugin(),
                markdownShortcutPlugin(),
                linkPlugin(),
                linkDialogPlugin(),
                toolbarPlugin({
                  toolbarContents: () => (
                    <>
                      <UndoRedo />
                      <Separator />
                      <BoldItalicUnderlineToggles />
                      <Separator />
                      <BlockTypeSelect />
                      <ListsToggle />
                      <CreateLink />
                      <InsertThematicBreak />
                    </>
                  ),
                }),
              ]}
            />
          );
        }
        return { default: MDXEditorWrapper };
      },
    ),
  { ssr: false },
);

interface Props {
  markdown: string;
  onChange: (v: string) => void;
}

export function MarkdownEditor({ markdown, onChange }: Props) {
  // NOTE: MDXEditor only reads `markdown` when the component mounts — a
  // changed prop on an already-mounted editor is ignored. Callers must pass
  // a stable `key` per document (e.g. the page id) so switching documents
  // remounts the editor with the new content.
  return <MDXEditor markdown={markdown} onChange={onChange} />;
}
