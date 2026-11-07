import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

const REMARK_PLUGINS = [remarkGfm];
const COMPONENTS: Components = {
  a: ({ node: _node, ...props }) => (
    <a {...props} target="_blank" rel="noreferrer noopener" />
  ),
};

/**
 * Render an assistant response. react-markdown builds React elements from the
 * markdown (GFM tables, lists, code) and does not inject raw HTML, so model
 * output cannot execute scripts.
 *
 * Memoized because the composer re-renders the whole conversation on every
 * keystroke; the content string is stable, so previously sent replies are not
 * parsed again.
 */
export const AssistantMarkdown = memo(function AssistantMarkdown({
  content,
}: {
  content: string;
}) {
  return (
    <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={COMPONENTS}>
      {content}
    </ReactMarkdown>
  );
});
