/** Guard complex documents against lossy WYSIWYG round trips. */
const blocks:[RegExp,string][]=[
 [/^ {0,3}(?:`{3,}|~{3,})[ \t]*d2\b/im,'editor.visual.blocked.d2'],
 [/```\s*mermaid\b/i,'editor.visual.blocked.mermaid'],
 [/```\s*sql\b/i,'editor.visual.blocked.sql'],
 [/^ {0,3}(?:`{3,}|~{3,})[ \t]*(expandable-table|ya?ml|json|vega(?:-lite)?|csv|tsv)\b/im,'editor.visual.blocked.yamlJson'],
 [/^\s*\|.*\|\s*\n\s*\|[-:| ]+\|/m,'editor.visual.blocked.table'],
 [/^\s*- \[[ xX]\]/m,'editor.visual.blocked.checklist'],
 [/<\/?[A-Z][\w.]*/,'editor.visual.blocked.mdx'],
 [/^:::/m,'editor.visual.blocked.admonition'],
 [/\$\$[\s\S]*?\$\$/,'editor.visual.blocked.math'],
];
export function visualBlock(value:string){return blocks.find(([re])=>re.test(value))?.[1]??null;}
export function visualSafe(value:string){return !visualBlock(value);}
