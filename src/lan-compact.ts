const enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
const hex=(x:string)=>Uint8Array.from(x.match(/.{2}/g)??[],s=>parseInt(s,16));
const b64=(a:Uint8Array)=>btoa(String.fromCharCode(...a));
// Preserve all usable UDP host candidates. Unknown SDP shapes retain the original pairing code.
export function compactDescription(d:RTCSessionDescriptionInit):string|undefined{
 const lines=(d.sdp??'').split(/\r?\n/), find=(k:string)=>lines.find(l=>l.startsWith(k))?.slice(k.length);
 const f=find('a=fingerprint:sha-256 ')?.replaceAll(':',''),u=find('a=ice-ufrag:'),p=find('a=ice-pwd:'),setup=find('a=setup:'),mid=find('a=mid:');
 if(!f||!/^[a-f\d]{64}$/i.test(f)||!u||!p||u.length>32||p.length>96||mid!=='0'||find('a=sctp-port:')!=='5000'||!['active','passive','actpass'].includes(setup??'')||lines.filter(l=>l.startsWith('m=')).length!==1)return;
 const all=lines.filter(x=>x.startsWith('a=candidate:'));if(!all.length||all.length>8)return;
 const candidates:number[][]=[];
 for(const line of all){
  const m=/^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host(?: |$)/i.exec(line);if(!m)return;
  const host=m[1],port=Number(m[2]);let addr:number[]=[];
  const mdns=/^([a-f\d]{8})-([a-f\d]{4})-([a-f\d]{4})-([a-f\d]{4})-([a-f\d]{12})\.local$/i.exec(host);
  if(mdns)addr=[1,...hex(mdns.slice(1).join(''))];
  else if(/^\d{1,3}(\.\d{1,3}){3}$/.test(host)&&host.split('.').every(x=>Number(x)<=255))addr=[0,...host.split('.').map(Number)];
  else if(/^[a-f\d:]{2,39}$/i.test(host))addr=[2,host.length,...enc.encode(host)];else return;
  if(port<1||port>65535)return;candidates.push([port>>8,port&255,...addr]);
 }
 return 'SOUPLAN3:'+b64(Uint8Array.of(d.type==='offer'?0:setup==='active'?1:2,u.length,p.length,candidates.length,...hex(f),...enc.encode(u),...enc.encode(p),...candidates.flat()));
}
export function expandDescription(raw:string,type:'offer'|'answer'):RTCSessionDescriptionInit{
 const bytes=Uint8Array.from(atob(raw.slice(9)),c=>c.charCodeAt(0));const [mode,ul,pl,n]=bytes;
 if(bytes.length<42||!ul||ul>32||!pl||pl>96||!n||n>8||(type==='offer'?mode!==0:mode!==1&&mode!==2))throw new Error('Invalid compact code');
 let at=36;const take=(n:number)=>{if(at+n>bytes.length)throw new Error('Truncated code');const b=bytes.slice(at,at+n);at+=n;return b;};
 const fp=Array.from(bytes.slice(4,36),b=>b.toString(16).padStart(2,'0').toUpperCase()).join(':');
 const u=dec.decode(take(ul)),p=dec.decode(take(pl));if(!/^[\w+/]+$/.test(u)||!/^[\w+/]+$/.test(p))throw new Error('Invalid credentials');
 const candidates=[];
 for(let i=0;i<n;i++){
  const [p1,p2,tag]=take(3),port=p1*256+p2;let host:string;
  if(tag===0)host=[...take(4)].join('.');else if(tag===1){const h=[...take(16)].map(b=>b.toString(16).padStart(2,'0')).join('');host=`${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}.local`;}else if(tag===2){host=dec.decode(take(take(1)[0]));if(!/^[a-f\d:]{2,39}$/i.test(host))throw new Error('Invalid IPv6');}else throw new Error('Invalid host');
  if(!port)throw new Error('Invalid port');candidates.push(`a=candidate:${i+1} 1 udp ${2113937151-i*256} ${host} ${port} typ host`);
 }
 if(at!==bytes.length)throw new Error('Trailing bytes');
 return {type,sdp:['v=0','o=- 1 2 IN IP4 127.0.0.1','s=-','t=0 0','a=group:BUNDLE 0','m=application 9 UDP/DTLS/SCTP webrtc-datachannel','c=IN IP4 0.0.0.0',...candidates,`a=ice-ufrag:${u}`,`a=ice-pwd:${p}`,`a=fingerprint:sha-256 ${fp}`,`a=setup:${mode===0?'actpass':mode===1?'active':'passive'}`,'a=mid:0','a=sctp-port:5000','a=max-message-size:262144',''].join('\r\n')};
}
