'use client';
import React,{useLayoutEffect,useEffect,useMemo,useRef,useState} from 'react';
import {ChevronLeft,ChevronRight} from 'lucide-react';
import {Button as UiButton} from './ui/controls';
import {buildHistoryDiff,type Cell,type Row,type Segment} from '@/lib/history-diff';
import {useLocale} from './LocaleProvider';

export type DiffMode='split'|'unified';

function textOf(cell:Cell){
 return cell.spans.map((span,index)=><span key={index} className={span.mark?'diff-mark':undefined}>{span.text}</span>);
}
function Line({cell,line}:{cell:Cell;line?:number|null}){
 const sign=cell.kind==='del'?'−':cell.kind==='add'?'+':' ';
 return <div data-before={line} className={'diff-line diff-'+cell.kind}><span className="diff-no">{cell.line??''}</span><span className="diff-sign">{sign}</span><span className="diff-text">{textOf(cell)}</span></div>;
}
function unifiedLines(rows:Row[]){
 const out:React.ReactNode[]=[];
 rows.forEach((row,index)=>{
  if(row.left.kind==='same')out.push(<Line line={row.left.line} key={index+'s'} cell={row.right}/>);
  else{
   if(row.left.kind==='del')out.push(<Line line={row.left.line} key={index+'d'} cell={row.left}/>);
   if(row.right.kind==='add')out.push(<Line line={row.left.line} key={index+'a'} cell={row.right}/>);
  }
 });
 return out;
}
function SplitRows({rows}:{rows:Row[]}){
 return rows.map((row,index)=><div className="diff-split-row" data-before={row.left.line} key={index}><div className={'diff-cell diff-'+row.left.kind}>{row.left.kind==='empty'?null:<><span className="diff-no">{row.left.line??''}</span><span className="diff-sign">{row.left.kind==='del'?'−':' '}</span><span className="diff-text">{textOf(row.left)}</span></>}</div><div className={'diff-cell diff-'+row.right.kind}>{row.right.kind==='empty'?null:<><span className="diff-no">{row.right.line??''}</span><span className="diff-sign">{row.right.kind==='add'?'+':' '}</span><span className="diff-text">{textOf(row.right)}</span></>}</div></div>);
}
function scrollToHunk(root:HTMLDivElement|null,index:number){
 const el=root?.querySelector<HTMLElement>(`[data-hunk="${index}"]`);
 if(!root||!el)return;
 const head=root.querySelector('.diff-split-head');
 const headH=head?.getBoundingClientRect().height??0;
 const top=el.getBoundingClientRect().top-root.getBoundingClientRect().top+root.scrollTop-headH-4;
 root.scrollTo({top:Math.max(0,top)});
}
function Block({segment,mode,open,onToggle,expandLabel,collapseLabel}:{segment:Segment;mode:DiffMode;open:boolean;onToggle:()=>void;expandLabel:string;collapseLabel:string}){
 if(segment.type==='skip'){
  if(!open)return <UiButton type="button" className="diff-skip" onClick={onToggle}>{expandLabel}</UiButton>;
  return <div className="diff-expanded">{mode==='split'?<SplitRows rows={segment.rows}/>:<div className="diff-unified">{unifiedLines(segment.rows)}</div>}<UiButton type="button" className="diff-skip" onClick={onToggle}>{collapseLabel}</UiButton></div>;
 }
 return <div className="diff-hunk" data-hunk={segment.index}>{mode==='split'?<SplitRows rows={segment.rows}/>:<div className="diff-unified">{unifiedLines(segment.rows)}</div>}</div>;
}

export default function Diff({before,after,mode,canSplit,onMode,onShowContent,anchor}:{anchor?:React.MutableRefObject<number>;before:string;after:string;mode:DiffMode;canSplit:boolean;onMode:(mode:DiffMode)=>void;onShowContent?:()=>void}){
 const {t}=useLocale();
 const result=useMemo(()=>buildHistoryDiff(before,after),[before,after]);
 const [hunk,setHunk]=useState(0);
 const [open,setOpen]=useState<Record<string,boolean>>({});
 const scroller=useRef<HTMLDivElement>(null);
 const hunkRef=useRef(0);
 const restoring=useRef(-1);
 const saved=useRef(anchor?.current||0);
 hunkRef.current=hunk;
 useEffect(()=>{setHunk(0);setOpen({});if(scroller.current&&!anchor?.current)scroller.current.scrollTop=0;},[before,after]);
 useLayoutEffect(()=>{
  const line=anchor?.current||saved.current;
  if(line){
   const target=result.segments.find(s=>s.type==='hunk'&&s.rows.some(r=>(r.left.line||0)>=line));
   const index=target?.type==='hunk'?target.index:Math.max(0,result.hunks-1);
   setHunk(index);
   const row=scroller.current?.querySelector<HTMLElement>('[data-before="'+line+'"]');
   if(row){
    row.scrollIntoView({block:'center'});
    restoring.current=scroller.current?.scrollTop??-1;
   }else scrollToHunk(scroller.current,index);
  }else scrollToHunk(scroller.current,hunkRef.current);
 },[mode,anchor,result]);
 function go(next:number){
  const index=Math.max(0,Math.min(result.hunks-1,next));
  setHunk(index);
  scrollToHunk(scroller.current,index);
 }
 if(result.identical)return <div className="history-empty">{t('history.diff.identical')}</div>;
 if(result.tooLarge)return <div className="history-empty">{t('history.diff.tooLarge')}<div className="history-diff-actions">{onShowContent&&<UiButton className="btn ghost" type="button" onClick={onShowContent}>{t('history.diff.viewThisVersion')}</UiButton>}</div></div>;
 return <div className="history-diff">
  <div className="history-diff-bar">
   {result.hunks>1&&<span className="history-diff-nav">
    <UiButton type="button" aria-label={t('history.diff.hunkPrev')} disabled={hunk<=0} onClick={()=>go(hunk-1)}><ChevronLeft size={16}/></UiButton>
    <span className="history-diff-pos">{t('history.diff.hunkPos',{current:hunk+1,total:result.hunks})}</span>
    <UiButton type="button" aria-label={t('history.diff.hunkNext')} disabled={hunk>=result.hunks-1} onClick={()=>go(hunk+1)}><ChevronRight size={16}/></UiButton>
   </span>}
   <span className="history-mode">
    <UiButton type="button" className={mode==='split'?'active':''} aria-pressed={mode==='split'} disabled={!canSplit} onClick={()=>onMode('split')}>{t('history.diff.mode.split')}</UiButton>
    <UiButton type="button" className={mode==='unified'?'active':''} aria-pressed={mode==='unified'} onClick={()=>onMode('unified')}>{t('history.diff.mode.unified')}</UiButton>
   </span>
  </div>
  <div className="history-diff-view" ref={scroller} onScroll={e=>{
   const box=e.currentTarget;
   if(restoring.current===box.scrollTop)return;
   restoring.current=-1;
   const top=box.getBoundingClientRect().top+box.clientHeight/2;
   const rows=box.querySelectorAll<HTMLElement>('[data-before]');
   let low=0,high=rows.length;
   while(low<high){
    const mid=(low+high)>>>1;
    if(rows[mid].getBoundingClientRect().bottom<=top)low=mid+1;else high=mid;
   }
   const row=rows[low];
   if(row){saved.current=Number(row.dataset.before);if(anchor)anchor.current=saved.current}
  }}>
   {mode==='split'&&<div className="diff-split-row diff-split-head"><div>{t('history.diff.col.before')}</div><div>{t('history.diff.col.after')}</div></div>}
   {result.segments.map(segment=><Block key={segment.type==='skip'?segment.key:'h'+segment.index} segment={segment} mode={mode} open={segment.type==='skip'?!!open[segment.key]:false} onToggle={()=>segment.type==='skip'&&setOpen(state=>({...state,[segment.key]:!state[segment.key]}))} expandLabel={t('history.diff.skip.expand',{count:segment.type==='skip'?segment.count:0})} collapseLabel={t('history.diff.skip.collapse',{count:segment.type==='skip'?segment.count:0})}/>)}
  </div>
 </div>;
}
