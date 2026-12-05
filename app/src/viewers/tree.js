import { parse } from 'yaml';
import { tree, xml } from './dom';
function branch(node) {
  return {
    name: node.nodeName,
    attributes: Object.fromEntries(Array.from(node.attributes, (a) => [a.name, a.value])),
    children: Array.from(node.childNodes)
      .filter((n) => n.nodeType === 1 || n.textContent.trim())
      .map((n) => (n.nodeType === 1 ? branch(n) : n.textContent)),
  };
}
export function render({ name, text }) {
  tree(
    /\.xml$/i.test(name)
      ? branch(xml(text).documentElement)
      : /\.ya?ml$/i.test(name)
        ? parse(text)
        : JSON.parse(text),
  );
}
