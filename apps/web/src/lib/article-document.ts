import { z } from "zod";

export const articleMarkSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("bold") }),
  z.object({ type: z.literal("italic") }),
  z.object({ type: z.literal("strike") }),
  z.object({ type: z.literal("code") }),
  z.object({
    type: z.literal("link"),
    attrs: z.object({
      href: z.string(),
      target: z.enum(["_blank", "_self"]).nullable().optional(),
      rel: z.string().nullable().optional()
    })
  })
]);

export const articleInlineNodeSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("text"),
    text: z.string(),
    marks: z.array(articleMarkSchema).optional()
  }),
  z.object({
    type: z.literal("hardBreak")
  })
]);

export const paragraphBlockNodeSchema = z.object({
  type: z.literal("paragraph"),
  content: z.array(articleInlineNodeSchema).optional()
});

export const headingBlockNodeSchema = z.object({
  type: z.literal("heading"),
  attrs: z.object({
    level: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)])
  }),
  content: z.array(articleInlineNodeSchema).optional()
});

export const blockquoteBlockNodeSchema = z.object({
  type: z.literal("blockquote"),
  content: z.array(paragraphBlockNodeSchema)
});

export const listItemNodeSchema = z.object({
  type: z.literal("listItem"),
  content: z.array(paragraphBlockNodeSchema)
});

export const bulletListBlockNodeSchema = z.object({
  type: z.literal("bulletList"),
  content: z.array(listItemNodeSchema)
});

export const orderedListBlockNodeSchema = z.object({
  type: z.literal("orderedList"),
  attrs: z
    .object({
      start: z.number().int().min(1).optional()
    })
    .optional(),
  content: z.array(listItemNodeSchema)
});

export const codeBlockNodeSchema = z.object({
  type: z.literal("codeBlock"),
  attrs: z
    .object({
      language: z.string().nullable().optional()
    })
    .optional(),
  content: z
    .array(
      z.object({
        type: z.literal("text"),
        text: z.string()
      })
    )
    .optional()
});

export const articleBlockNodeSchema = z.discriminatedUnion("type", [
  paragraphBlockNodeSchema,
  headingBlockNodeSchema,
  blockquoteBlockNodeSchema,
  bulletListBlockNodeSchema,
  orderedListBlockNodeSchema,
  codeBlockNodeSchema,
  z.object({ type: z.literal("horizontalRule") }),
  z.object({ type: z.literal("paywallBoundary") })
]);

export const articleDocumentSchema = z.object({
  type: z.literal("doc"),
  content: z.array(articleBlockNodeSchema)
});

export type ArticleMark = z.infer<typeof articleMarkSchema>;
export type ArticleInlineNode = z.infer<typeof articleInlineNodeSchema>;
export type ParagraphBlockNode = z.infer<typeof paragraphBlockNodeSchema>;
export type ListItemNode = z.infer<typeof listItemNodeSchema>;
export type ArticleBlockNode = z.infer<typeof articleBlockNodeSchema>;
export type ArticleDocument = z.infer<typeof articleDocumentSchema>;

const CONTROL_CHAR_PATTERN = /[\u0000-\u001F\u007F]/;

export function isSafeEditorHref(rawHref: string): boolean {
  if (CONTROL_CHAR_PATTERN.test(rawHref)) {
    return false;
  }
  const trimmed = rawHref.trim();
  if (trimmed.length === 0 || trimmed.length > 2048) {
    return false;
  }
  if (trimmed.startsWith("#")) {
    return trimmed.length > 1;
  }
  if (trimmed.startsWith("/")) {
    return !trimmed.startsWith("//");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol === "https:" || protocol === "http:") {
    return Boolean(parsed.hostname);
  }
  if (protocol === "mailto:") {
    return parsed.pathname.includes("@");
  }

  return false;
}

/**
 * Normalizes user-entered URLs in the editor link popover. Bare hostnames such
 * as `fedistack.org/about` default to `https://`, while unsafe schemes like
 * `javascript:` or `data:` return `null`.
 */
export function normalizeEditorHref(rawInput: string): string | null {
  if (CONTROL_CHAR_PATTERN.test(rawInput)) {
    return null;
  }
  const trimmed = rawInput.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (
    trimmed.startsWith("/") ||
    trimmed.startsWith("#") ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
  ) {
    return isSafeEditorHref(trimmed) ? trimmed : null;
  }

  const withHttps = `https://${trimmed}`;
  return isSafeEditorHref(withHttps) ? withHttps : null;
}

interface RawNode {
  type?: unknown;
  text?: unknown;
  attrs?: Record<string, unknown>;
  marks?: unknown[];
  content?: unknown[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeMarks(rawMarks: unknown): ArticleMark[] | undefined {
  if (!Array.isArray(rawMarks) || rawMarks.length === 0) {
    return undefined;
  }

  const normalized: ArticleMark[] = [];
  for (const rawMark of rawMarks) {
    if (!isRecord(rawMark) || typeof rawMark.type !== "string") {
      continue;
    }
    switch (rawMark.type) {
      case "bold":
      case "italic":
      case "strike":
      case "code":
        normalized.push({ type: rawMark.type });
        break;
      case "link": {
        if (!isRecord(rawMark.attrs) || typeof rawMark.attrs.href !== "string") {
          break;
        }
        const rawHref = rawMark.attrs.href;
        if (!isSafeEditorHref(rawHref)) {
          break;
        }
        const target =
          rawMark.attrs.target === "_blank" || rawMark.attrs.target === "_self"
            ? rawMark.attrs.target
            : "_blank";
        normalized.push({
          type: "link",
          attrs: {
            href: rawHref.trim(),
            target,
            rel: "noopener noreferrer"
          }
        });
        break;
      }
      default:
        break;
    }
    if (normalized.length >= 16) {
      break;
    }
  }

  return normalized.length > 0 ? normalized : undefined;
}

function normalizeInlineNodes(rawContent: unknown): ArticleInlineNode[] {
  if (!Array.isArray(rawContent)) {
    return [];
  }

  const nodes: ArticleInlineNode[] = [];
  for (const item of rawContent) {
    if (!isRecord(item) || typeof item.type !== "string") {
      continue;
    }
    if (item.type === "hardBreak") {
      nodes.push({ type: "hardBreak" });
    } else if (item.type === "text" && typeof item.text === "string") {
      const marks = normalizeMarks(item.marks);
      nodes.push({
        type: "text",
        text: item.text.slice(0, 50000),
        ...(marks ? { marks } : {})
      });
    }
  }
  return nodes;
}

function extractParagraphsFromRawNodes(rawNodes: unknown): ParagraphBlockNode[] {
  if (!Array.isArray(rawNodes)) {
    return [];
  }

  const paragraphs: ParagraphBlockNode[] = [];

  for (const item of rawNodes) {
    if (!isRecord(item) || typeof item.type !== "string") {
      continue;
    }
    const node = item as RawNode;

    if (node.type === "paragraph" || node.type === "heading") {
      const inline = normalizeInlineNodes(node.content);
      paragraphs.push(
        inline.length > 0
          ? { type: "paragraph", content: inline }
          : { type: "paragraph" }
      );
    } else if (
      node.type === "blockquote" ||
      node.type === "bulletList" ||
      node.type === "orderedList" ||
      node.type === "listItem"
    ) {
      paragraphs.push(...extractParagraphsFromRawNodes(node.content));
    } else if (node.type === "codeBlock") {
      const text = Array.isArray(node.content)
        ? node.content
            .map((child) =>
              isRecord(child) && typeof child.text === "string" ? child.text : ""
            )
            .join("")
        : "";
      paragraphs.push({
        type: "paragraph",
        content: text ? [{ type: "text", text }] : []
      });
    }
  }

  return paragraphs;
}

function normalizeListItems(rawContent: unknown): ListItemNode[] {
  if (!Array.isArray(rawContent)) {
    return [];
  }

  const items: ListItemNode[] = [];
  for (const item of rawContent) {
    if (!isRecord(item) || item.type !== "listItem") {
      continue;
    }
    const paragraphs = extractParagraphsFromRawNodes(item.content);
    items.push({
      type: "listItem",
      content: paragraphs.length > 0 ? paragraphs : [{ type: "paragraph" }]
    });
  }
  return items;
}

/**
 * Normalizes arbitrary TipTap/ProseMirror JSON output into the canonical
 * `ArticleDocument` schema expected by `@fedistack/publishing`.
 */
export function normalizeTipTapDocument(raw: unknown): ArticleDocument {
  if (!isRecord(raw) || raw.type !== "doc" || !Array.isArray(raw.content)) {
    return {
      type: "doc",
      content: [{ type: "paragraph" }]
    };
  }

  const blocks: ArticleBlockNode[] = [];

  for (const rawBlock of raw.content) {
    if (!isRecord(rawBlock) || typeof rawBlock.type !== "string") {
      continue;
    }

    switch (rawBlock.type) {
      case "paragraph": {
        const inline = normalizeInlineNodes(rawBlock.content);
        blocks.push(
          inline.length > 0
            ? { type: "paragraph", content: inline }
            : { type: "paragraph" }
        );
        break;
      }
      case "heading": {
        const rawLevel = isRecord(rawBlock.attrs)
          ? Number(rawBlock.attrs.level)
          : 2;
        const clamped = Math.min(
          4,
          Math.max(1, Number.isFinite(rawLevel) ? Math.round(rawLevel) : 2)
        ) as 1 | 2 | 3 | 4;
        const inline = normalizeInlineNodes(rawBlock.content);
        blocks.push({
          type: "heading",
          attrs: { level: clamped },
          ...(inline.length > 0 ? { content: inline } : {})
        });
        break;
      }
      case "blockquote": {
        const paragraphs = extractParagraphsFromRawNodes(rawBlock.content);
        blocks.push({
          type: "blockquote",
          content: paragraphs.length > 0 ? paragraphs : [{ type: "paragraph" }]
        });
        break;
      }
      case "bulletList": {
        const items = normalizeListItems(rawBlock.content);
        if (items.length > 0) {
          blocks.push({
            type: "bulletList",
            content: items
          });
        }
        break;
      }
      case "orderedList": {
        const items = normalizeListItems(rawBlock.content);
        if (items.length > 0) {
          const rawStart = isRecord(rawBlock.attrs)
            ? Number(rawBlock.attrs.start)
            : NaN;
          const validStart =
            Number.isInteger(rawStart) && rawStart >= 1 && rawStart <= 10000
              ? rawStart
              : undefined;
          blocks.push({
            type: "orderedList",
            ...(validStart !== undefined && validStart !== 1
              ? { attrs: { start: validStart } }
              : {}),
            content: items
          });
        }
        break;
      }
      case "codeBlock": {
        const rawLang =
          isRecord(rawBlock.attrs) && typeof rawBlock.attrs.language === "string"
            ? rawBlock.attrs.language.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40)
            : "";
        const text = Array.isArray(rawBlock.content)
          ? rawBlock.content
              .map((child) =>
                isRecord(child) && typeof child.text === "string"
                  ? child.text
                  : ""
              )
              .join("")
          : "";
        blocks.push({
          type: "codeBlock",
          ...(rawLang.length > 0 ? { attrs: { language: rawLang } } : {}),
          ...(text.length > 0 ? { content: [{ type: "text", text }] } : {})
        });
        break;
      }
      case "horizontalRule":
        blocks.push({ type: "horizontalRule" });
        break;
      case "paywallBoundary":
        blocks.push({ type: "paywallBoundary" });
        break;
      default:
        break;
    }
  }

  return {
    type: "doc",
    content: blocks
  };
}

export function extractInlineText(
  nodes: ArticleInlineNode[] | undefined
): string {
  if (!nodes || nodes.length === 0) {
    return "";
  }
  return nodes
    .map((node) => (node.type === "hardBreak" ? "\n" : node.text))
    .join("");
}

export function textToInlineNodes(
  text: string,
  marks?: ArticleMark[]
): ArticleInlineNode[] {
  if (text.length === 0) {
    return [];
  }
  const lines = text.split("\n");
  const nodes: ArticleInlineNode[] = [];
  lines.forEach((line, index) => {
    if (line.length > 0) {
      nodes.push({
        type: "text",
        text: line,
        ...(marks && marks.length > 0 ? { marks } : {})
      });
    }
    if (index < lines.length - 1) {
      nodes.push({ type: "hardBreak" });
    }
  });
  return nodes;
}

export function createParagraphNode(
  text = "",
  marks?: ArticleMark[]
): ParagraphBlockNode {
  return {
    type: "paragraph",
    content: textToInlineNodes(text, marks)
  };
}

export function hasPaywallBoundary(doc: ArticleDocument): boolean {
  return doc.content.some((block) => block.type === "paywallBoundary");
}

export function countDocumentWords(doc: ArticleDocument): {
  words: number;
  readingMinutes: number;
} {
  const chunks: string[] = [];

  for (const block of doc.content) {
    switch (block.type) {
      case "paragraph":
      case "heading":
        chunks.push(extractInlineText(block.content));
        break;
      case "blockquote":
        for (const p of block.content) {
          chunks.push(extractInlineText(p.content));
        }
        break;
      case "bulletList":
      case "orderedList":
        for (const item of block.content) {
          for (const p of item.content) {
            chunks.push(extractInlineText(p.content));
          }
        }
        break;
      case "codeBlock":
        for (const t of block.content ?? []) {
          chunks.push(t.text);
        }
        break;
      case "horizontalRule":
      case "paywallBoundary":
        break;
    }
  }

  const combined = chunks.join(" ").trim();
  if (!combined) {
    return { words: 0, readingMinutes: 0 };
  }

  const words = combined.split(/\s+/).filter(Boolean).length;
  return {
    words,
    readingMinutes: words === 0 ? 0 : Math.max(1, Math.ceil(words / 225))
  };
}
