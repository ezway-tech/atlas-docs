import type { Root, Element, ElementContent } from 'hast';

// Transform text nodes only. Preserve source examples, links and fenced HTML.
export function secretReferences() {
  return (tree: Root) => {
    function walk(node: Element | Root) {
      if (node.type === 'element' && ['pre', 'code', 'a', 'script', 'style'].includes(node.tagName)) return;
      for (let i = node.children.length - 1; i >= 0; i--) {
        const child = node.children[i];
        if (child.type === 'element') walk(child);
        if (child.type !== 'text' || !child.value.includes('[[secret:')) continue;
        const parts: ElementContent[] = [];
        let start = 0;
        for (const match of child.value.matchAll(/\[\[secret:([\w-]{1,80}(?:\.[\w-]{1,80})?)\]\]/g)) {
          parts.push({ type: 'text', value: child.value.slice(start, match.index) });
          parts.push({
            type: 'element',
            tagName: 'a',
            properties: { href: '#atlas-vault=' + match[1] },
            children: [{ type: 'text', value: match[1] }],
          });
          start = match.index! + match[0].length;
        }
        if (start) node.children.splice(i, 1, ...parts, { type: 'text', value: child.value.slice(start) });
      }
    }
    walk(tree);
  };
}
