import { defaultTreeAdapter as tree, html, parse, serialize, type DefaultTreeAdapterTypes } from 'parse5';
import { HTML_PREVIEW_CSP, htmlPreviewHost } from './load-preview';

export type HtmlSpan = { start: number; end: number };
type TextSpan = HtmlSpan & { index: number; value: string; exact: boolean };
type ElementSpan = { span: HtmlSpan | null; text: TextSpan[] };

// This runs inside the sandbox and communicates only with its immediate host.
function connectDraftPreview(entries: ElementSpan[]) {
  const selector = '[data-atlas-html-source]';
  const channel = 'atlas-html-draft';
  const highlightName = 'atlas-html-source';
  const marked = 'data-atlas-html-highlight';
  const blocks = new Map<Element, HtmlSpan>();
  const textNodes = new Map<Text, TextSpan>();
  let inspect = false;
  let outlined: Element | undefined;
  const send = (action: string, span?: HtmlSpan | null) => parent.postMessage({channel, action, span}, '*');

  document.addEventListener('DOMContentLoaded', () => {
    for (const element of document.querySelectorAll(`body${selector}, body ${selector}`)) {
      const entry = entries[Number(element.getAttribute('data-atlas-html-source'))];
      if (!entry) continue;
      if (entry.span) blocks.set(element, entry.span);
      for (const text of entry.text) {
        const node = element.childNodes[text.index];
        if (node instanceof Text && node.data === text.value) textNodes.set(node, text);
      }
    }
    const style = document.createElement('style');
    style.textContent = `::highlight(${highlightName}){background:Highlight;color:HighlightText}
      [${marked}]{outline:2px solid Highlight!important;outline-offset:2px!important}`;
    document.head.append(style);
  });

  function enclosingSpan(node: Node) {
    const element = node instanceof Element ? node : node.parentElement;
    return element ? blocks.get(element.closest(selector) ?? element) : undefined;
  }

  function markSource(span: HtmlSpan | null) {
    CSS.highlights?.delete(highlightName);
    outlined?.removeAttribute(marked);
    outlined = undefined;
    if (!span) return;
    const ranges: Range[] = [];
    for (const [node, text] of textNodes) {
      if (!node.isConnected || node.data !== text.value || text.end <= span.start || text.start >= span.end) continue;
      const range = new Range();
      range.setStart(node, text.exact ? Math.max(0, span.start - text.start) : 0);
      range.setEnd(node, text.exact ? Math.min(node.length, span.end - text.start) : node.length);
      if (range.getClientRects().length) ranges.push(range);
    }
    let bounds: DOMRect | undefined;
    if (ranges.length && typeof Highlight !== 'undefined') {
      CSS.highlights.set(highlightName, new Highlight(...ranges));
      bounds = ranges[0].getBoundingClientRect();
    } else {
      let smallest = Infinity;
      let target: Element | undefined;
      for (const [element, block] of blocks) {
        const size = block.end - block.start;
        if (block.start <= span.start && span.start < block.end && size < smallest && element.getClientRects().length) {
          smallest = size;
          target = element;
        }
      }
      target?.setAttribute(marked, '');
      bounds = target?.getBoundingClientRect();
      outlined = target;
    }
    if (bounds && (bounds.top < 0 || bounds.bottom > innerHeight)) scrollBy(0, bounds.top - innerHeight / 3);
  }

  document.addEventListener('selectionchange', () => {
    const selection = getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) {
      if (!inspect) send('select', null);
      return;
    }
    const range = selection.getRangeAt(0);
    const spans: HtmlSpan[] = [];
    for (const [node, text] of textNodes) {
      if (!node.isConnected || node.data !== text.value || !range.intersectsNode(node)) continue;
      const start = range.startContainer === node ? range.startOffset : 0;
      const end = range.endContainer === node ? range.endOffset : node.length;
      if (start < end) spans.push(text.exact ? {start: text.start + start, end: text.start + end} : text);
    }
    const span = spans.reduce<HtmlSpan | null>((result, item) => result
      ? {start: Math.min(result.start, item.start), end: Math.max(result.end, item.end)}
      : item, null);
    send('select', span ?? enclosingSpan(range.commonAncestorContainer) ?? null);
  });

  document.addEventListener('click', event => {
    if (!inspect || !event.isTrusted || !(event.target instanceof Node) || !getSelection()?.isCollapsed) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    send('select', enclosingSpan(event.target) ?? null);
  }, true);
  addEventListener('message', event => {
    if (event.source !== parent || event.data?.channel !== channel) return;
    if (event.data.action === 'highlight') markSource(event.data.span);
    if (event.data.action === 'inspect') inspect = event.data.enabled === true;
  });
}

const hostBridge = `<script>
  const child = document.querySelector('iframe').contentWindow;
  addEventListener('message', event => {
    if (event.data?.channel !== 'atlas-html-draft') return;
    if (event.source === parent && ['highlight', 'inspect'].includes(event.data.action)) child.postMessage(event.data, '*');
    if (event.source === child && event.data.action === 'select') parent.postMessage(event.data, '*');
  });
</script>`;

export function buildHtmlDraftPreview(source: string) {
  const document = parse(source, {sourceCodeLocationInfo: true});
  const root = document.childNodes.find(node => tree.isElementNode(node) && node.tagName === 'html') as DefaultTreeAdapterTypes.Element;
  const head = root.childNodes.find(node => tree.isElementNode(node) && node.tagName === 'head') as DefaultTreeAdapterTypes.Element;
  const body = root.childNodes.find(node => tree.isElementNode(node) && node.tagName === 'body');
  const entries: ElementSpan[] = [];

  function indexElement(node: DefaultTreeAdapterTypes.Element) {
    if (['script', 'style', 'template', 'noscript', 'textarea'].includes(node.tagName)) return;
    const location = node.sourceCodeLocation;
    const span = location ? {start: location.startOffset, end: location.endOffset} : null;
    const text = node.childNodes.flatMap((child, index) => {
      const offset = child.sourceCodeLocation;
      if (!tree.isTextNode(child) || !offset || !child.value.trim()) return [];
      const {startOffset: start, endOffset: end} = offset;
      return [{index, value: child.value, start, end, exact: source.slice(start, end) === child.value}];
    });
    if (span || text.length) {
      node.attrs = node.attrs.filter(attr => attr.name !== 'data-atlas-html-source');
      node.attrs.push({name: 'data-atlas-html-source', value: String(entries.length)});
      entries.push({span, text});
    }
    for (const child of node.childNodes) if (tree.isElementNode(child)) indexElement(child);
  }

  if (body && tree.isElementNode(body)) indexElement(body);
  const meta = tree.createElement('meta', html.NS.HTML, [
    {name: 'http-equiv', value: 'Content-Security-Policy'}, {name: 'content', value: HTML_PREVIEW_CSP},
  ]);
  const script = tree.createElement('script', html.NS.HTML, []);
  const data = JSON.stringify(entries).replaceAll('<', '\\u003c');
  tree.insertText(script, `(${connectDraftPreview.toString()})(${data});`);
  const first = head.childNodes[0];
  if (first) {
    tree.insertBefore(head, meta, first);
    tree.insertBefore(head, script, first);
  } else {
    tree.appendChild(head, meta);
    tree.appendChild(head, script);
  }
  return htmlPreviewHost(serialize(document), hostBridge);
}
