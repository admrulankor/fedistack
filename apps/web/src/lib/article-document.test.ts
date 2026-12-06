import { describe, expect, it } from "vitest";
import { validateArticleDocument } from "../../../../packages/publishing/src/document.js";
import {
  countDocumentWords,
  hasPaywallBoundary,
  normalizeEditorHref,
  normalizeTipTapDocument
} from "./article-document";

describe("apps/web TipTap article document utilities", () => {
  describe("normalizeEditorHref", () => {
    it("accepts safe URLs and auto-prefixes bare domains with https://", () => {
      expect(normalizeEditorHref("https://fedistack.org/docs")).toBe(
        "https://fedistack.org/docs"
      );
      expect(normalizeEditorHref("http://localhost:3000/org/pub/p/article")).toBe(
        "http://localhost:3000/org/pub/p/article"
      );
      expect(normalizeEditorHref("mailto:editor@fedistack.org")).toBe(
        "mailto:editor@fedistack.org"
      );
      expect(
        normalizeEditorHref("/acme/morning-dispatch/p/hello-world")
      ).toBe("/acme/morning-dispatch/p/hello-world");
      expect(normalizeEditorHref("#section-2")).toBe("#section-2");
      expect(normalizeEditorHref("fedistack.org/about")).toBe(
        "https://fedistack.org/about"
      );
    });

    it("rejects dangerous protocols, protocol-relative URLs, and control characters", () => {
      expect(normalizeEditorHref("javascript:alert(1)")).toBeNull();
      expect(normalizeEditorHref("data:text/html,<script>1</script>")).toBeNull();
      expect(normalizeEditorHref("vbscript:msgbox(1)")).toBeNull();
      expect(normalizeEditorHref("file:///etc/passwd")).toBeNull();
      expect(normalizeEditorHref("//evil.example.com/phish")).toBeNull();
      expect(normalizeEditorHref("https://example.com\n")).toBeNull();
      expect(normalizeEditorHref("   ")).toBeNull();
    });
  });

  describe("normalizeTipTapDocument", () => {
    it("normalizes TipTap v3 JSON output into canonical backend-valid ArticleDocument", () => {
      const tiptapJson = {
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 5 },
            content: [{ type: "text", text: "Clamped Heading" }]
          },
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Safe link",
                marks: [
                  { type: "bold" },
                  {
                    type: "link",
                    attrs: {
                      href: "https://fedistack.org",
                      target: "_blank",
                      rel: "noopener noreferrer nofollow",
                      class: null
                    }
                  }
                ]
              },
              { type: "hardBreak" },
              {
                type: "text",
                text: "Unsafe link stripped",
                marks: [
                  {
                    type: "link",
                    attrs: { href: "javascript:alert(1)" }
                  }
                ]
              }
            ]
          },
          {
            type: "blockquote",
            content: [
              {
                type: "heading",
                attrs: { level: 3 },
                content: [{ type: "text", text: "Quoted heading flattened" }]
              },
              {
                type: "bulletList",
                content: [
                  {
                    type: "listItem",
                    content: [
                      {
                        type: "paragraph",
                        content: [{ type: "text", text: "Quoted list item" }]
                      }
                    ]
                  }
                ]
              }
            ]
          },
          {
            type: "orderedList",
            attrs: { start: 3, type: null },
            content: [
              {
                type: "listItem",
                content: [
                  {
                    type: "paragraph",
                    content: [{ type: "text", text: "Step three" }]
                  },
                  {
                    type: "bulletList",
                    content: [
                      {
                        type: "listItem",
                        content: [
                          {
                            type: "paragraph",
                            content: [{ type: "text", text: "Nested subitem" }]
                          }
                        ]
                      }
                    ]
                  }
                ]
              }
            ]
          },
          {
            type: "codeBlock",
            attrs: { language: "ts!@#" },
            content: [
              {
                type: "text",
                text: "const ok = true;",
                marks: [{ type: "bold" }]
              }
            ]
          },
          { type: "horizontalRule" },
          { type: "paywallBoundary" },
          {
            type: "paragraph",
            content: [{ type: "text", text: "Members-only continuation." }]
          }
        ]
      };

      const normalized = normalizeTipTapDocument(tiptapJson);

      // Must pass the exact backend Zod validation in @fedistack/publishing
      const validated = validateArticleDocument(normalized);
      expect(validated).toEqual(normalized);

      // Verify specific normalizations
      expect(normalized.content[0]).toEqual({
        type: "heading",
        attrs: { level: 4 },
        content: [{ type: "text", text: "Clamped Heading" }]
      });

      const para = normalized.content[1];
      expect(para?.type).toBe("paragraph");
      if (para?.type === "paragraph") {
        expect(para.content?.[0]).toEqual({
          type: "text",
          text: "Safe link",
          marks: [
            { type: "bold" },
            {
              type: "link",
              attrs: {
                href: "https://fedistack.org",
                target: "_blank",
                rel: "noopener noreferrer"
              }
            }
          ]
        });
        expect(para.content?.[2]).toEqual({
          type: "text",
          text: "Unsafe link stripped"
        });
      }

      expect(normalized.content[3]).toEqual({
        type: "orderedList",
        attrs: { start: 3 },
        content: [
          {
            type: "listItem",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Step three" }]
              },
              {
                type: "paragraph",
                content: [{ type: "text", text: "Nested subitem" }]
              }
            ]
          }
        ]
      });

      expect(normalized.content[4]).toEqual({
        type: "codeBlock",
        attrs: { language: "ts" },
        content: [{ type: "text", text: "const ok = true;" }]
      });
    });
  });

  describe("countDocumentWords & hasPaywallBoundary", () => {
    it("counts words across all block types and detects paywallBoundary", () => {
      const doc = normalizeTipTapDocument({
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 1 },
            content: [{ type: "text", text: "Hello Fedistack" }]
          },
          {
            type: "paragraph",
            content: [{ type: "text", text: "One two three." }]
          },
          { type: "paywallBoundary" },
          {
            type: "paragraph",
            content: [{ type: "text", text: "Four five." }]
          }
        ]
      });

      expect(hasPaywallBoundary(doc)).toBe(true);
      expect(countDocumentWords(doc)).toEqual({
        words: 7,
        readingMinutes: 1
      });

      const empty = normalizeTipTapDocument({ type: "doc", content: [] });
      expect(hasPaywallBoundary(empty)).toBe(false);
      expect(countDocumentWords(empty)).toEqual({
        words: 0,
        readingMinutes: 0
      });
    });
  });
});
