/**
 * Wiki-link `[[target]]` support for Milkdown via remark + node schema.
 * Click invokes the host navigator callback.
 */

import { $remark, $nodeSchema, $prose } from '@milkdown/kit/utils';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';

interface MdastNode {
  type?: string;
  value?: string;
  children?: MdastNode[];
  target?: string;
}

const WIKI_RE = /\[\[([^\]]+)\]\]/g;

function visitWikiLinks(tree: MdastNode): void {
  if (!tree.children) return;
  const next: MdastNode[] = [];
  for (const child of tree.children) {
    if (child.type === 'text' && typeof child.value === 'string' && child.value.includes('[[')) {
      let last = 0;
      const text = child.value;
      WIKI_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = WIKI_RE.exec(text)) !== null) {
        if (m.index > last) {
          next.push({ type: 'text', value: text.slice(last, m.index) });
        }
        next.push({
          type: 'wikiLink',
          target: m[1]!.trim(),
          children: [{ type: 'text', value: m[1]!.trim() }],
        });
        last = m.index + m[0].length;
      }
      if (last < text.length) {
        next.push({ type: 'text', value: text.slice(last) });
      }
    } else {
      visitWikiLinks(child);
      next.push(child);
    }
  }
  tree.children = next;
}

export const remarkWikiLinkPlugin = $remark('nexus-wiki', () => {
  return function wikiRemarkPlugin() {
    return (tree: MdastNode) => {
      visitWikiLinks(tree);
    };
  };
});

export const wikiLinkSchema = $nodeSchema('wikiLink', () => ({
  inline: true,
  group: 'inline',
  atom: true,
  attrs: {
    target: { default: '' },
  },
  parseDOM: [
    {
      tag: 'span[data-wiki-link]',
      getAttrs: (dom) => ({
        target: (dom as HTMLElement).getAttribute('data-wiki-link') ?? '',
      }),
    },
  ],
  toDOM: (node: ProseNode) => [
    'span',
    {
      'data-wiki-link': node.attrs.target as string,
      class: 'md-wiki-link',
      contenteditable: 'false',
    },
    node.attrs.target as string,
  ],
  parseMarkdown: {
    match: (node) => node.type === 'wikiLink',
    runner: (state, node, type) => {
      state.addNode(type, {
        target: (node as { target?: string }).target ?? '',
      });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'wikiLink',
    runner: (state, node) => {
      // Emit as raw `html` so remark-stringify does not escape the brackets
      // (`text` would serialize to `\[\[target]]`). On re-parse the raw
      // `[[target]]` is read back as text and re-split into a wikiLink by
      // `remarkWikiLinkPlugin`, giving a stable round-trip.
      state.addNode('html', undefined, `[[${node.attrs.target as string}]]`);
    },
  },
}));

export function createWikiClickPlugin(onWikiLink?: (target: string) => void) {
  return $prose(() => {
    return new Plugin({
      key: new PluginKey('nexus-wiki-click'),
      props: {
        handleClick(_view, _pos, event) {
          const el = (event.target as HTMLElement | null)?.closest?.(
            '[data-wiki-link]',
          ) as HTMLElement | null;
          if (!el) return false;
          const target = el.getAttribute('data-wiki-link');
          if (!target || !onWikiLink) return false;
          event.preventDefault();
          onWikiLink(target);
          return true;
        },
      },
    });
  });
}
