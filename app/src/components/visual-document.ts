import type {Editor,JSONContent} from '@tiptap/core';
import type {Node as ProseNode} from '@tiptap/pm/model';
import {visualBlocks} from '@/lib/headings';
import {stripMediaSessionsInMarkdown} from '@/lib/media-url';
import {visualSafe} from './visual-safe';

type Piece={before:string;raw:string};
const editable=new Set(['paragraph','heading','blockquote','list','thematicBreak']);

function parseBlock(editor:Editor,type:string,raw:string):JSONContent {
  // Never feed unsupported syntax through a lossy Markdown conversion.
  if(editable.has(type)&&visualSafe(raw)&&!/(?:\[\[|\]\[|<!--|<\/?[a-z][^>]*>|\[\^|~~~|```|^\s*[-+*\d.()]+\s+\[[ x]\])/im.test(raw)){
    try {
      const nodes=editor.markdown!.parse(raw).content;
      if(nodes?.length===1){
        const node=editor.schema.nodeFromJSON(nodes[0]);
        node.check();
        if(node.isBlock)return nodes[0];
      }
    } catch { /* Preserve the source even for incomplete Markdown. */ }
  }
  return {type:'atlasBlock',attrs:{raw}};
}

// Keep the exact source of unchanged ProseMirror nodes, including separators.
// Undo can bring back an earlier node, so keep its original spelling by identity.
export class VisualDocument {
  private original:Piece[]=[];
  private initial:ProseNode[]=[];
  private pieces=new WeakMap<ProseNode,Piece>();
  private previous:ProseNode[]=[];
  private tail='';
  private newline='\n';
  source='';

  load(editor:Editor,source:string):JSONContent{
    this.source=source;
    this.newline=source.includes('\r\n')?'\r\n':'\n';
    this.original=[];
    this.initial=[];
    this.previous=[];
    this.pieces=new WeakMap();
    let end=0;
    const content=visualBlocks(source).map(block=>{
      const raw=source.slice(block.start,block.end);
      this.original.push({before:source.slice(end,block.start),raw});
      end=block.end;
      return parseBlock(editor,block.type,raw);
    });
    this.tail=source.slice(end);
    // Leave a typing position after an atomic block without adding a newline
    // to the stored document until someone actually types there.
    if(!content.length||content.at(-1)?.type==='atlasBlock')content.push({type:'paragraph'});
    return {type:'doc',content};
  }

  write(editor:Editor,before:ProseNode){
    if(!this.previous.length){
      before.forEach((node,_,i)=>{
        this.initial.push(node);
        this.previous.push(node);
        if(this.original[i])this.pieces.set(node,this.original[i]);
      });
    }
    const next:ProseNode[]=[];
    const parts:string[]=[];
    const doc=editor.state.doc;
    doc.forEach((node,_,index)=>{
      next.push(node);
      const prior=this.previous[index];
      let piece=this.pieces.get(node);
      if(!piece&&this.initial[index]?.eq(node))piece=this.original[index];
      if(!piece&&prior?.eq(node))piece=this.pieces.get(prior);
      if(!piece&&index===doc.childCount-1&&node.type.name==='paragraph'&&!node.content.size&&
        (!index||next[index-1].type.name==='atlasBlock'))return;
      if(!piece){
        const neighbor=doc.childCount===this.previous.length&&prior?this.pieces.get(prior):undefined;
        const raw=node.type.name==='atlasBlock'?node.attrs.raw:
          stripMediaSessionsInMarkdown(editor.markdown!.serialize({type:'doc',content:[node.toJSON()]})).replace(/\r?\n/g,this.newline);
        piece={before:neighbor?.before??(index?this.newline.repeat(2):''),raw};
      }
      this.pieces.set(node,piece);
      const gap=index&&!piece.before.includes('\n')?this.newline.repeat(2):'';
      parts.push(gap,piece.before,piece.raw);
    });
    this.previous=next;
    this.source=parts.join('')+this.tail;
    return this.source;
  }
}
