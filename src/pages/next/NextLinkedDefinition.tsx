/**
 * WordDrill Next · 可点词联查的英文释义渲染组件（对齐 Android `NextLinkedDefinition.kt`）。
 */

import type { NextCatalog, NextWord } from '../../domain';
import './next.css';

const TOKEN_RE = /[A-Za-z][A-Za-z'’-]*/g;

export interface NextLinkedDefinitionProps {
  text: string;
  primaryCatalog: NextCatalog | null;
  secondaryCatalog: NextCatalog | null;
  excludeWord?: string;
  onWordClick: (word: NextWord) => void;
}

function lookupAcrossCatalogs(
  token: string,
  primary: NextCatalog | null,
  secondary: NextCatalog | null,
): NextWord | null {
  return primary?.findWord(token) ?? secondary?.findWord(token) ?? null;
}

export function NextLinkedDefinition({
  text,
  primaryCatalog,
  secondaryCatalog,
  excludeWord,
  onWordClick,
}: NextLinkedDefinitionProps) {
  const excluded = excludeWord?.trim().toLowerCase() ?? '';
  const nodes: Array<string | { key: string; token: string; hit: NextWord }> = [];

  let lastIndex = 0;
  TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN_RE.exec(text)) !== null) {
    const start = match.index;
    const token = match[0];
    if (start > lastIndex) {
      nodes.push(text.slice(lastIndex, start));
    }
    const clean = token.replace(/^['’-]+|['’-]+$/g, '');
    const hit =
      clean.length >= 2 && clean.toLowerCase() !== excluded
        ? lookupAcrossCatalogs(clean, primaryCatalog, secondaryCatalog)
        : null;
    if (hit && hit.word.toLowerCase() !== excluded) {
      nodes.push({ key: `${start}-${token}`, token, hit });
    } else {
      nodes.push(token);
    }
    lastIndex = start + token.length;
  }
  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return (
    <span>
      {nodes.map((node, idx) =>
        typeof node === 'string' ? (
          <span key={idx}>{node}</span>
        ) : (
          <button
            key={node.key}
            type="button"
            className="next-linked-token"
            onClick={(e) => {
              e.stopPropagation();
              onWordClick(node.hit);
            }}
          >
            {node.token}
          </button>
        ),
      )}
    </span>
  );
}
