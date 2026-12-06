"use client";

import { Node } from "@tiptap/core";
import {
  NodeViewWrapper,
  type ReactNodeViewProps,
  ReactNodeViewRenderer
} from "@tiptap/react";
import * as React from "react";

function PaywallBoundaryNodeView({
  editor,
  deleteNode,
  selected
}: ReactNodeViewProps) {
  return (
    <NodeViewWrapper
      as="div"
      data-type="paywall-boundary"
      className="my-6 select-none"
    >
      <div
        contentEditable={false}
        className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-dashed px-4 py-3 transition-colors ${
          selected
            ? "border-amber-600 bg-amber-50 ring-2 ring-amber-400/40"
            : "border-amber-400 bg-amber-50/80"
        }`}
      >
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-800"
          >
            <svg
              viewBox="0 0 20 20"
              fill="currentColor"
              className="h-4 w-4"
            >
              <path
                fillRule="evenodd"
                d="M10 2a4 4 0 0 0-4 4v2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1V6a4 4 0 0 0-4-4Zm-2 6V6a2 2 0 1 1 4 0v2H8Z"
                clipRule="evenodd"
              />
            </svg>
          </span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-950">
              Paywall — Free preview ends here
            </p>
            <p className="text-xs text-amber-800">
              Content below is shown only to entitled members when visibility is
              Members only.
            </p>
          </div>
        </div>

        {editor.isEditable ? (
          <button
            type="button"
            onClick={() => deleteNode()}
            className="rounded-sm border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100"
          >
            Remove
          </button>
        ) : null}
      </div>
    </NodeViewWrapper>
  );
}

export const PaywallBoundary = Node.create({
  name: "paywallBoundary",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,

  parseHTML() {
    return [{ tag: 'div[data-type="paywall-boundary"]' }];
  },

  renderHTML() {
    return ["div", { "data-type": "paywall-boundary" }];
  },

  addNodeView() {
    return ReactNodeViewRenderer(PaywallBoundaryNodeView);
  }
});
