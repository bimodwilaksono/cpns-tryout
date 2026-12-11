import React from "react";
import katex from "katex";

export interface RichMathTextProps {
  text: string;
  mathFormat?: "plain" | "latex_inline";
  className?: string;
}

interface TextSegment {
  type: "text" | "math";
  content: string;
}

/**
 * Splits a string into plain text and inline `$...$` LaTeX segments without
 * relying on regex lookbehinds. Escaped `\$` sequences render as literal `$`.
 */
export function splitMathSegments(input: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let plainBuffer = "";
  let i = 0;

  while (i < input.length) {
    if (input[i] === "\\" && input[i + 1] === "$") {
      plainBuffer += "$";
      i += 2;
      continue;
    }

    if (input[i] === "$") {
      let closeIdx = -1;
      for (let j = i + 1; j < input.length; j += 1) {
        if (input[j] === "\n") {
          break;
        }
        if (input[j] === "\\" && input[j + 1] === "$") {
          j += 1;
          continue;
        }
        if (input[j] === "$") {
          closeIdx = j;
          break;
        }
      }

      if (closeIdx > i + 1) {
        const expr = input.slice(i + 1, closeIdx);
        if (expr.trim().length > 0) {
          if (plainBuffer.length > 0) {
            segments.push({ type: "text", content: plainBuffer });
            plainBuffer = "";
          }
          segments.push({ type: "math", content: expr });
          i = closeIdx + 1;
          continue;
        }
      }
    }

    plainBuffer += input[i];
    i += 1;
  }

  if (plainBuffer.length > 0) {
    segments.push({ type: "text", content: plainBuffer });
  }

  return segments;
}

export function RichMathText({
  text,
  mathFormat = "plain",
  className = "",
}: RichMathTextProps): React.ReactElement {
  if (mathFormat !== "latex_inline") {
    return (
      <span className={`whitespace-pre-wrap ${className}`.trim()}>{text}</span>
    );
  }

  const segments = splitMathSegments(text);

  return (
    <span className={`whitespace-pre-wrap ${className}`.trim()}>
      {segments.map((segment, index) => {
        if (segment.type === "text") {
          return <React.Fragment key={index}>{segment.content}</React.Fragment>;
        }

        const html = katex.renderToString(segment.content, {
          throwOnError: false,
          strict: false,
        });

        return (
          <span
            key={index}
            className="inline-block max-w-full align-middle"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </span>
  );
}
