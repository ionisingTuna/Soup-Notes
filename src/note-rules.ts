export const dueDate=(s:string)=>s.match(/(?:^|\s)due:(\d{4}-\d{2}-\d{2})$/)?.[1];
export function isDueSoon(s:string, time:number){
  if(!/^\[ \]\s/.test(s))return false;
  const stamp=dueDate(s);if(!stamp)return false;
  const date=new Date(stamp+'T00:00:00');
  if(!Number.isFinite(+date)||isoDate(+date)!==stamp)return false;
  const end=new Date(time);end.setDate(end.getDate()+7);return stamp<=isoDate(+end);
}
function isoDate(time:number){const d=new Date(time);d.setMinutes(d.getMinutes()-d.getTimezoneOffset());return d.toISOString().slice(0,10);}
export function lineCount(question:string, texts:string[]):string|null {
  const q=question.toLowerCase().trim().replace(/[?.!]$/,'');
  if(/^how many (open|unfinished|incomplete) (to-dos|todos|tasks)( (are there|do i have|are in my note))?$/.test(q) || /^how many (tasks|to-dos|todos) (are open|are unfinished)$/.test(q))return `${texts.filter(t=>/^\[ \]\s/.test(t)).length} open to-dos.`;
  if(/^how many (completed|closed|done) (to-dos|todos|tasks)( (are there|do i have|are in my note))?$/.test(q))return `${texts.filter(t=>/^\[[xX]\]\s/.test(t)).length} completed to-dos.`;
  if(/^how many (items|lines)( (are there|do i have|are in my note))?$/.test(q))return `${texts.length} lines.`;
  return null;
}
