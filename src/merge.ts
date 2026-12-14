import { plainLine, type Line } from './storage';

export function compareIncoming(local: Line[], incoming: Line[]) {
  const seen = new Set(local.map(plainLine));
  const added: Line[]=[];
  let duplicates=0;
  for(const line of incoming){
    const text=plainLine(line);
    if(seen.has(text)){duplicates++;continue;}
    seen.add(text);added.push(line);
  }
  const states=new Map<string,number>();
  const task=(line:Line)=>line.text.match(/^\[([xX ])\]\s+(.+)$/);
  for(const line of local){const match=task(line);if(match)states.set(match[2],(states.get(match[2])??0)|(match[1]===' '?1:2));}
  const conflicts=new Set<string>();
  for(const line of added){const match=task(line);if(!match)continue;const next=(states.get(match[2])??0)|(match[1]===' '?1:2);states.set(match[2],next);if(next===3)conflicts.add(match[2]);}
  return {added,duplicates,conflicts:[...conflicts]};
}
