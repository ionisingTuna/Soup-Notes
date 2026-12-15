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

export type MetaLine = { text: string; ts: number };
const tsMs = (line: Line): number => Date.parse(line.touched ?? line.created ?? '') || 0;
const taskKeyOf = (text: string): string | null => { const m = text.match(/^\[[xX ]\]\s+(.+)$/); return m ? m[1] : null; };
// Latest-change-wins merge for timestamped sync payloads. Deletions arrive as
// tombstones; a tombstone removes a line only when the line's own timestamp is
// not newer, so an older copy never resurrects a deletion and a newer local
// edit never gets removed by an older tombstone. Task toggles are one logical
// line: newer state replaces older, equal or unknown order stays a review.
export function reconcile(local: Line[], incoming: MetaLine[], tombs: MetaLine[], makeLine: (text: string) => Line, localTombs: MetaLine[] = []) {
  const tombMap = new Map(localTombs.map(t => [t.text, t.ts]));
  for (const t of tombs) tombMap.set(t.text, Math.max(tombMap.get(t.text) ?? 0, t.ts));
  const localByText = new Map(local.map(l => [plainLine(l), l]));
  const added: Line[] = [], removed: Line[] = [], conflicts: string[] = [];
  for (const t of tombs) { const line = localByText.get(t.text); if (line && tsMs(line) <= t.ts) removed.push(line); }
  for (const inc of incoming) {
    const tomb = tombMap.get(inc.text);
    if (tomb !== undefined && tomb >= inc.ts) continue;
    if (localByText.has(inc.text)) continue;
    const key = taskKeyOf(inc.text);
    if (key) {
      const rival = local.find(l => taskKeyOf(plainLine(l)) === key);
      if (rival) {
        const rt = tsMs(rival);
        if (rt >= inc.ts) { if (plainLine(rival) !== inc.text) conflicts.push(key); continue; }
        removed.push(rival); added.push(makeLine(inc.text)); continue;
      }
    }
    added.push(makeLine(inc.text));
  }
  return { added, removed, conflicts };
}
