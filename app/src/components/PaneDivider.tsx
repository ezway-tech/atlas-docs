'use client';
import {GripVertical} from 'lucide-react';
import type {RefObject} from 'react';
import {useT} from './LocaleProvider';

export default function PaneDivider({area,width,resize,onDrag,className,min=24,max=76}:{
  area:RefObject<HTMLDivElement|null>;
  width:number;
  resize:(width:number)=>void;
  onDrag?:(dragging:boolean)=>void;
  className:string;
  min?:number;
  max?:number;
}){
  const t=useT();
  const setWidth=(value:number)=>resize(Math.max(min,Math.min(max,Math.round(value))));
  return <div className={className} role="separator" tabIndex={0} aria-label={t('workspace.resizePanel')}
    aria-orientation="vertical" aria-valuemin={min} aria-valuemax={max} aria-valuenow={width}
    onPointerDown={event=>{
      if(event.button!==0)return;
      event.currentTarget.setPointerCapture(event.pointerId);
      onDrag?.(true);
    }}
    onPointerMove={event=>{
      if(!event.currentTarget.hasPointerCapture(event.pointerId))return;
      const bounds=area.current?.getBoundingClientRect();
      if(bounds?.width)setWidth(100*(event.clientX-bounds.left)/bounds.width);
    }}
    onLostPointerCapture={()=>onDrag?.(false)}
    onKeyDown={event=>{
      const next:Record<string,number>={ArrowLeft:width-4,ArrowRight:width+4,Home:min,End:max};
      if(next[event.key]===undefined)return;
      event.preventDefault();
      setWidth(next[event.key]);
    }}><GripVertical size={16} aria-hidden/></div>;
}

