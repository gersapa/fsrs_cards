import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * Render an assistant response. react-markdown builds React elements from the
 * markdown (GFM tables, lists, code) and does not inject raw HTML, so model
 * output cannot execute scripts.
 */
export function AssistantMarkdown({ content }: { content: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        a: ({ node: _node, ...props }) => (
          <a {...props} target="_blank" rel="noreferrer noopener" />
        ),
      }}
    >
      {content}
    </ReactMarkdown>
  );
}
