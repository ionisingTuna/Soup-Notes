import {useRef,useState} from 'react';
export function PatternLock({onDraw,label}:{onDraw:(pattern:string)=>void;label:string}){
 const [selected,setSelected]=useState<number[]>([]);
 const path=useRef<number[]>([]);
 const drawing=useRef(false);
 const begin=(dot:number)=>{drawing.current=true;path.current=[dot];setSelected([dot]);};
 const add=(dot:number)=>{if(!drawing.current||path.current.includes(dot))return;path.current=[...path.current,dot];setSelected(path.current);};
 const end=()=>{if(!drawing.current)return;drawing.current=false;if(path.current.length>=2)onDraw(path.current.join('-'));path.current=[];setSelected([]);};
 const move=(e:React.PointerEvent)=>{if(!drawing.current)return;const el=document.elementFromPoint(e.clientX,e.clientY)?.closest('.pattern-dot');const dot=el?Number((el as HTMLElement).dataset.dot):0;if(dot)add(dot);};
 return <div className="pattern-lock" role="group" aria-label={label} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onPointerLeave={end}>
  {[1,2,3,4,5,6,7,8,9].map(dot=><button key={dot} type="button" data-dot={dot} aria-label={`Dot ${dot}${selected.includes(dot)?', selected':''}`} aria-pressed={selected.includes(dot)} className={`pattern-dot${selected.includes(dot)?' selected':''}`}
   onPointerDown={e=>{e.preventDefault();begin(dot);}}
   onContextMenu={e=>e.preventDefault()}/>)}
 </div>;
}
