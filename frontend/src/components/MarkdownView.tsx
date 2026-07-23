import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/**
 * Renders generated Markdown (PR descriptions, summary markdown) with
 * GFM support and styles that fit the dashboard theme.
 */
export function MarkdownView({ content }: { content: string }) {
  return (
    <div className="text-sm leading-relaxed text-slate-700 dark:text-slate-200 space-y-2">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h2: ({ children }) => <h2 className="label mt-4 first:mt-0">{children}</h2>,
          h3: ({ children }) => <h3 className="text-sm font-semibold mt-3">{children}</h3>,
          p: ({ children }) => <p className="text-sm">{children}</p>,
          ul: ({ children }) => <ul className="list-disc pl-5 text-sm space-y-1">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal pl-5 text-sm space-y-1">{children}</ol>,
          code: ({ children }) => (
            <code className="rounded bg-black/10 dark:bg-white/10 px-1 py-0.5 text-xs font-mono">{children}</code>
          ),
          pre: ({ children }) => (
            <pre className="rounded-lg bg-black/5 dark:bg-black/40 p-3 text-xs overflow-x-auto">{children}</pre>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
