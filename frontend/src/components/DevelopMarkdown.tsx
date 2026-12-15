import React from 'react';

const INLINE_TOKEN_RE =
  /(`[^`\n]+`|\[[^\]\n]+\]\([^)\n]+\)|\*\*[^*\n]+?\*\*|\*[^*\n]+?\*)/g;

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  INLINE_TOKEN_RE.lastIndex = 0;
  while ((match = INLINE_TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code key={key} className="dev-md-code" dir="ltr">
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(<strong key={key}>{renderInline(token.slice(2, -2), `${key}-b`)}</strong>);
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(<em key={key}>{renderInline(token.slice(1, -1), `${key}-i`)}</em>);
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (linkMatch) {
        const [, label, href] = linkMatch;
        if (href.startsWith('http://') || href.startsWith('https://')) {
          nodes.push(
            <a key={key} href={href} target="_blank" rel="noreferrer" className="dev-md-link">
              {label}
            </a>
          );
        } else if (href.startsWith('file://')) {
          const cleanPath = href.replace(/^file:\/\//, '');
          nodes.push(
            <code key={key} className="dev-md-file" dir="ltr" title={cleanPath}>
              {label}
            </code>
          );
        } else if (href.startsWith('/')) {
          nodes.push(
            <a key={key} href={href} target="_blank" rel="noreferrer" className="dev-md-link">
              {label}
            </a>
          );
        } else {
          nodes.push(
            <code key={key} className="dev-md-file" dir="ltr" title={href}>
              {label}
            </code>
          );
        }
      } else {
        nodes.push(token);
      }
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

export function DevelopMarkdown({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block (```)
    const fenceMatch = /^```([^\s`]*)\s*$/.exec(line.trim());
    if (fenceMatch) {
      const lang = fenceMatch[1];
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        <div key={`code-${blocks.length}`} className="dev-md-codeblock" dir="ltr">
          {lang && <div className="dev-md-code-lang">{lang}</div>}
          <pre>
            <code>{codeLines.join('\n')}</code>
          </pre>
        </div>
      );
      continue;
    }

    // Blank line
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^(\*{3,}|-{3,}|_{3,})\s*$/.test(line.trim())) {
      blocks.push(<hr key={`hr-${blocks.length}`} className="dev-md-hr" />);
      i += 1;
      continue;
    }

    // Headings (# .. ######)
    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(line.trim());
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const cls = `dev-md-h dev-md-h${Math.min(level, 4)}`;
      blocks.push(
        <div key={`h-${blocks.length}`} className={cls} dir="auto">
          {renderInline(text, `h-${blocks.length}`)}
        </div>
      );
      i += 1;
      continue;
    }

    // Blockquote (> ...)
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote key={`bq-${blocks.length}`} className="dev-md-quote" dir="auto">
          {quoteLines.map((ql, qIdx) => (
            <div key={qIdx}>{renderInline(ql, `bq-${blocks.length}-${qIdx}`)}</div>
          ))}
        </blockquote>
      );
      continue;
    }

    // Unordered list (- item or * item)
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${blocks.length}`} className="dev-md-list">
          {items.map((item, itemIdx) => (
            <li key={itemIdx} dir="auto">
              {renderInline(item, `ul-${blocks.length}-${itemIdx}`)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list (1. item)
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${blocks.length}`} className="dev-md-list dev-md-list--ordered">
          {items.map((item, itemIdx) => (
            <li key={itemIdx} dir="auto">
              {renderInline(item, `ol-${blocks.length}-${itemIdx}`)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (consume consecutive non-block lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^```/.test(lines[i].trim()) &&
      !/^(#{1,6})\s+/.test(lines[i].trim()) &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i]) &&
      !/^(\*{3,}|-{3,}|_{3,})\s*$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }

    blocks.push(
      <p key={`p-${blocks.length}`} className="dev-md-p" dir="auto">
        {paraLines.map((pl, pIdx) => (
          <React.Fragment key={pIdx}>
            {pIdx > 0 && <br />}
            {renderInline(pl, `p-${blocks.length}-${pIdx}`)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return <div className="dev-md-root">{blocks}</div>;
}
