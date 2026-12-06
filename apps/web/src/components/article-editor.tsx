"use client";

import { Placeholder } from "@tiptap/extensions";
import { type Editor, EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import * as React from "react";
import {
  type ArticleDocument,
  hasPaywallBoundary,
  normalizeEditorHref,
  normalizeTipTapDocument
} from "@/lib/article-document";
import { PaywallBoundary } from "./paywall-boundary-extension";

export interface ArticleEditorProps {
  value: ArticleDocument;
  onChange: (next: ArticleDocument) => void;
  disabled?: boolean;
  visibility?: "public" | "members_only";
  onSwitchToMembersOnly?: () => void;
  editorRef?: React.MutableRefObject<Editor | null>;
}

interface FloatingToolbarPosition {
  visible: boolean;
  top: number;
  left: number;
}

interface ToolbarButtonProps {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}

function ToolbarButton({
  label,
  active = false,
  disabled = false,
  onClick,
  children
}: ToolbarButtonProps) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`inline-flex h-8 min-w-8 items-center justify-center rounded-md px-2 text-xs font-medium transition-colors ${
        active
          ? "bg-slate-900 text-white"
          : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
      } disabled:cursor-not-allowed disabled:opacity-40`}
    >
      {children}
    </button>
  );
}

function toEditorInitialContent(doc: ArticleDocument): ArticleDocument {
  if (doc.content.length === 0) {
    return {
      type: "doc",
      content: [{ type: "paragraph" }]
    };
  }
  return doc;
}

function getCurrentHeadingValue(editor: Editor): string {
  for (const level of [1, 2, 3, 4] as const) {
    if (editor.isActive("heading", { level })) {
      return `h${level}`;
    }
  }
  return "paragraph";
}

export function ArticleEditor({
  value,
  onChange,
  disabled = false,
  visibility = "public",
  onSwitchToMembersOnly,
  editorRef
}: ArticleEditorProps) {
  const shellRef = React.useRef<HTMLDivElement | null>(null);
  const linkInputRef = React.useRef<HTMLInputElement | null>(null);
  const lastEmittedRef = React.useRef<string>(JSON.stringify(value));

  const [isLinkBarOpen, setIsLinkBarOpen] = React.useState(false);
  const [linkUrlInput, setLinkUrlInput] = React.useState("");
  const [linkError, setLinkError] = React.useState<string | null>(null);
  const [floatingPos, setFloatingPos] = React.useState<FloatingToolbarPosition>({
    visible: false,
    top: 0,
    left: 0
  });

  const updateFloatingPosition = React.useCallback((ed: Editor | null) => {
    if (
      !ed ||
      !ed.isEditable ||
      ed.state.selection.empty ||
      ed.isActive("codeBlock")
    ) {
      setFloatingPos((prev) =>
        prev.visible ? { ...prev, visible: false } : prev
      );
      return;
    }

    const shell = shellRef.current;
    const domSel = window.getSelection();
    if (!shell || !domSel || domSel.rangeCount === 0) {
      return;
    }

    const range = domSel.getRangeAt(0);
    const rangeRect = range.getBoundingClientRect();
    if (rangeRect.width === 0 && rangeRect.height === 0) {
      return;
    }

    const shellRect = shell.getBoundingClientRect();
    const rawCenterLeft =
      rangeRect.left + rangeRect.width / 2 - shellRect.left;
    const clampedLeft = Math.min(
      Math.max(120, rawCenterLeft),
      Math.max(120, shellRect.width - 120)
    );
    const top = Math.max(8, rangeRect.top - shellRect.top - 44);

    setFloatingPos({
      visible: true,
      top,
      left: clampedLeft
    });
  }, []);

  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    editable: !disabled,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4] },
        underline: false,
        link: {
          openOnClick: false,
          autolink: true,
          defaultProtocol: "https",
          HTMLAttributes: {
            rel: "noopener noreferrer",
            target: "_blank"
          }
        }
      }),
      Placeholder.configure({
        placeholder:
          "Start writing your post… Use Markdown shortcuts (#, >, -, ```) or the toolbar above."
      }),
      PaywallBoundary
    ],
    content: toEditorInitialContent(value),
    editorProps: {
      attributes: {
        class: "fedistack-editor-content focus:outline-none"
      }
    },
    onUpdate({ editor: ed }) {
      const normalized = normalizeTipTapDocument(ed.getJSON());
      lastEmittedRef.current = JSON.stringify(normalized);
      onChange(normalized);
    },
    onSelectionUpdate({ editor: ed }) {
      updateFloatingPosition(ed);
    },
    onBlur() {
      setFloatingPos((prev) =>
        prev.visible ? { ...prev, visible: false } : prev
      );
    }
  });

  React.useEffect(() => {
    if (editorRef) {
      editorRef.current = editor;
    }
    return () => {
      if (editorRef) {
        editorRef.current = null;
      }
    };
  }, [editor, editorRef]);

  React.useEffect(() => {
    if (!editor) return;
    if (editor.isEditable === disabled) {
      editor.setEditable(!disabled, false);
    }
  }, [editor, disabled]);

  React.useEffect(() => {
    if (!editor) return;
    const serialized = JSON.stringify(value);
    if (serialized !== lastEmittedRef.current) {
      lastEmittedRef.current = serialized;
      editor.commands.setContent(toEditorInitialContent(value), {
        emitUpdate: false
      });
    }
  }, [editor, value]);

  function openLinkEditor() {
    if (!editor || disabled) return;
    const existingHref =
      typeof editor.getAttributes("link").href === "string"
        ? (editor.getAttributes("link").href as string)
        : "";
    setLinkUrlInput(existingHref);
    setLinkError(null);
    setIsLinkBarOpen(true);
    setTimeout(() => {
      linkInputRef.current?.focus();
      linkInputRef.current?.select();
    }, 0);
  }

  function applyLink() {
    if (!editor) return;
    const normalizedHref = normalizeEditorHref(linkUrlInput);
    if (!normalizedHref) {
      setLinkError(
        "Enter a valid http(s), mailto, hash anchor (#), or relative (/path) URL."
      );
      return;
    }

    setLinkError(null);
    const isCollapsedNonLink =
      editor.state.selection.empty && !editor.isActive("link");

    if (isCollapsedNonLink) {
      editor
        .chain()
        .focus()
        .insertContent({
          type: "text",
          text: normalizedHref,
          marks: [
            {
              type: "link",
              attrs: {
                href: normalizedHref,
                target: "_blank",
                rel: "noopener noreferrer"
              }
            }
          ]
        })
        .run();
    } else {
      editor
        .chain()
        .focus()
        .extendMarkRange("link")
        .setLink({ href: normalizedHref, target: "_blank" })
        .run();
    }

    setIsLinkBarOpen(false);
    setLinkUrlInput("");
  }

  function removeLink() {
    if (!editor) return;
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
    setIsLinkBarOpen(false);
    setLinkUrlInput("");
    setLinkError(null);
  }

  function handleHeadingChange(nextStyle: string) {
    if (!editor) return;
    if (nextStyle === "paragraph") {
      editor.chain().focus().setParagraph().run();
      return;
    }
    const level = Number.parseInt(nextStyle.replace("h", ""), 10) as
      | 1
      | 2
      | 3
      | 4;
    editor.chain().focus().setHeading({ level }).run();
  }

  function handleInsertPaywall() {
    if (!editor || disabled) return;
    editor
      .chain()
      .focus()
      .insertContent([{ type: "paywallBoundary" }, { type: "paragraph" }])
      .run();
  }

  const containsPaywall = hasPaywallBoundary(value);

  return (
    <div className="space-y-3">
      {!disabled ? (
        <div className="sticky top-14 z-20 rounded-xl border border-slate-200 bg-white/95 shadow-xs backdrop-blur-sm">
          <div className="flex flex-wrap items-center gap-1 px-2.5 py-2">
            <ToolbarButton
              label="Undo (Ctrl+Z)"
              disabled={!editor || !editor.can().undo()}
              onClick={() => editor?.chain().focus().undo().run()}
            >
              <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                <path
                  fillRule="evenodd"
                  d="M7.793 2.232a.75.75 0 0 1-.025 1.06L3.622 7.25h10.003a5.375 5.375 0 0 1 0 10.75H10.75a.75.75 0 0 1 0-1.5h2.875a3.875 3.875 0 0 0 0-7.75H3.622l4.146 3.957a.75.75 0 0 1-1.036 1.085l-5.5-5.25a.75.75 0 0 1 0-1.085l5.5-5.25a.75.75 0 0 1 1.06.025Z"
                  clipRule="evenodd"
                />
              </svg>
            </ToolbarButton>

            <ToolbarButton
              label="Redo (Ctrl+Shift+Z)"
              disabled={!editor || !editor.can().redo()}
              onClick={() => editor?.chain().focus().redo().run()}
            >
              <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                <path
                  fillRule="evenodd"
                  d="M12.207 2.232a.75.75 0 0 0 .025 1.06l4.146 3.958H6.375a5.375 5.375 0 0 0 0 10.75H9.25a.75.75 0 0 0 0-1.5H6.375a3.875 3.875 0 0 1 0-7.75h10.003l-4.146 3.957a.75.75 0 0 0 1.036 1.085l5.5-5.25a.75.75 0 0 0 0-1.085l-5.5-5.25a.75.75 0 0 0-1.06.025Z"
                  clipRule="evenodd"
                />
              </svg>
            </ToolbarButton>

            <span className="mx-1 h-5 w-px bg-slate-200" aria-hidden="true" />

            <select
              aria-label="Text block style"
              disabled={!editor}
              value={editor ? getCurrentHeadingValue(editor) : "paragraph"}
              onChange={(e) => handleHeadingChange(e.target.value)}
              className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800 focus:border-slate-900 focus:outline-hidden"
            >
              <option value="paragraph">Normal text</option>
              <option value="h1">Heading 1</option>
              <option value="h2">Heading 2</option>
              <option value="h3">Heading 3</option>
              <option value="h4">Heading 4</option>
            </select>

            <span className="mx-1 h-5 w-px bg-slate-200" aria-hidden="true" />

            <ToolbarButton
              label="Bold (Ctrl+B)"
              active={editor?.isActive("bold") ?? false}
              disabled={!editor}
              onClick={() => editor?.chain().focus().toggleBold().run()}
            >
              <span className="font-bold">B</span>
            </ToolbarButton>

            <ToolbarButton
              label="Italic (Ctrl+I)"
              active={editor?.isActive("italic") ?? false}
              disabled={!editor}
              onClick={() => editor?.chain().focus().toggleItalic().run()}
            >
              <span className="italic font-serif">I</span>
            </ToolbarButton>

            <ToolbarButton
              label="Strikethrough"
              active={editor?.isActive("strike") ?? false}
              disabled={!editor}
              onClick={() => editor?.chain().focus().toggleStrike().run()}
            >
              <span className="line-through">S</span>
            </ToolbarButton>

            <ToolbarButton
              label="Inline code"
              active={editor?.isActive("code") ?? false}
              disabled={!editor}
              onClick={() => editor?.chain().focus().toggleCode().run()}
            >
              <span className="font-mono text-[11px]">&lt;/&gt;</span>
            </ToolbarButton>

            <ToolbarButton
              label="Link"
              active={isLinkBarOpen || (editor?.isActive("link") ?? false)}
              disabled={!editor}
              onClick={openLinkEditor}
            >
              Link
            </ToolbarButton>

            <span className="mx-1 h-5 w-px bg-slate-200" aria-hidden="true" />

            <ToolbarButton
              label="Bullet list"
              active={editor?.isActive("bulletList") ?? false}
              disabled={!editor}
              onClick={() => editor?.chain().focus().toggleBulletList().run()}
            >
              &bull; List
            </ToolbarButton>

            <ToolbarButton
              label="Ordered list"
              active={editor?.isActive("orderedList") ?? false}
              disabled={!editor}
              onClick={() => editor?.chain().focus().toggleOrderedList().run()}
            >
              1. List
            </ToolbarButton>

            <ToolbarButton
              label="Blockquote"
              active={editor?.isActive("blockquote") ?? false}
              disabled={!editor}
              onClick={() => editor?.chain().focus().toggleBlockquote().run()}
            >
              &ldquo; Quote
            </ToolbarButton>

            <ToolbarButton
              label="Code block"
              active={editor?.isActive("codeBlock") ?? false}
              disabled={!editor}
              onClick={() => editor?.chain().focus().toggleCodeBlock().run()}
            >
              Code Block
            </ToolbarButton>

            <ToolbarButton
              label="Divider"
              disabled={!editor}
              onClick={() => editor?.chain().focus().setHorizontalRule().run()}
            >
              Divider
            </ToolbarButton>

            <span className="mx-1 h-5 w-px bg-slate-200" aria-hidden="true" />

            <button
              type="button"
              disabled={!editor}
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleInsertPaywall}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2.5 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100 disabled:opacity-40"
            >
              <svg
                viewBox="0 0 20 20"
                fill="currentColor"
                className="h-3.5 w-3.5"
                aria-hidden="true"
              >
                <path
                  fillRule="evenodd"
                  d="M10 2a4 4 0 0 0-4 4v2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1V6a4 4 0 0 0-4-4Zm-2 6V6a2 2 0 1 1 4 0v2H8Z"
                  clipRule="evenodd"
                />
              </svg>
              Paywall
            </button>
          </div>

          {isLinkBarOpen ? (
            <div className="space-y-1.5 border-t border-slate-200 bg-slate-50 px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={linkInputRef}
                  type="url"
                  value={linkUrlInput}
                  onChange={(e) => setLinkUrlInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      applyLink();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      setIsLinkBarOpen(false);
                      setLinkError(null);
                      editor?.chain().focus().run();
                    }
                  }}
                  placeholder="https://example.com or /org-slug/pub-slug/p/article-slug"
                  aria-label="Link URL"
                  className="min-w-[240px] flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-hidden"
                />
                <button
                  type="button"
                  onClick={applyLink}
                  className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                >
                  Apply
                </button>
                {editor?.isActive("link") ? (
                  <button
                    type="button"
                    onClick={removeLink}
                    className="rounded-md border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                  >
                    Remove link
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setIsLinkBarOpen(false);
                    setLinkError(null);
                    editor?.chain().focus().run();
                  }}
                  className="rounded-md px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-200"
                >
                  Cancel
                </button>
              </div>
              {linkError ? (
                <p role="alert" className="text-xs font-medium text-red-600">
                  {linkError}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {containsPaywall && visibility === "public" && !disabled ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <span>
            This post includes a paywall divider, but visibility is currently{" "}
            <strong>Public</strong> (all content will be shown to everyone).
          </span>
          {onSwitchToMembersOnly ? (
            <button
              type="button"
              onClick={onSwitchToMembersOnly}
              className="rounded-sm border border-amber-400 bg-white px-2.5 py-1 font-medium text-amber-950 hover:bg-amber-100"
            >
              Switch to Members only
            </button>
          ) : null}
        </div>
      ) : null}

      <div ref={shellRef} className="relative">
        {floatingPos.visible && !disabled ? (
          <div
            style={{ top: floatingPos.top, left: floatingPos.left }}
            className="absolute z-30 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border border-slate-700 bg-slate-900 px-1.5 py-1 text-white shadow-lg"
          >
            {(
              [
                {
                  key: "bold",
                  label: "B",
                  title: "Bold",
                  action: () => editor?.chain().focus().toggleBold().run()
                },
                {
                  key: "italic",
                  label: "I",
                  title: "Italic",
                  action: () => editor?.chain().focus().toggleItalic().run()
                },
                {
                  key: "strike",
                  label: "S",
                  title: "Strikethrough",
                  action: () => editor?.chain().focus().toggleStrike().run()
                },
                {
                  key: "code",
                  label: "</>",
                  title: "Code",
                  action: () => editor?.chain().focus().toggleCode().run()
                }
              ] as const
            ).map((btn) => {
              const active = editor?.isActive(btn.key) ?? false;
              return (
                <button
                  key={btn.key}
                  type="button"
                  title={btn.title}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={btn.action}
                  className={`rounded-sm px-2 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "bg-white text-slate-900"
                      : "text-slate-100 hover:bg-slate-800"
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
            <button
              type="button"
              title="Link"
              onMouseDown={(e) => e.preventDefault()}
              onClick={openLinkEditor}
              className={`rounded-sm px-2 py-1 text-xs font-medium transition-colors ${
                editor?.isActive("link")
                  ? "bg-indigo-400 text-slate-950"
                  : "text-slate-100 hover:bg-slate-800"
              }`}
            >
              Link
            </button>
          </div>
        ) : null}

        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
