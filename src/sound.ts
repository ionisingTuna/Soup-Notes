import {packSoundNote,unpackSoundNote} from './sound-compression';
import factory from 'ggwave';
import type {SoundCheckpoint} from './sound-checkpoint';
import { Assembly } from './sound-protocol';
const modem = () => factory({print:()=>{},printErr:()=>{}});
const pause = 0.6;
export type SoundProgress = (count:number,total:number) => void;
function audioContext(rate=48000) {
  const context=new AudioContext({sampleRate:rate});
  if(context.sampleRate!==rate){void context.close();throw new Error('Requested audio sample rate unavailable');}
  return context;
}
export function sendSound(frames:string[],onProgress:SoundProgress,onDone:()=>void,onError:()=>void, slow=false) {
  if(!frames.length)throw new Error("No chunks to send");
  const context=audioContext();
  let closed=false, free:(()=>void)|undefined;
  const stop=()=>{if(closed)return;closed=true;free?.();void context.close();};
  const ready=(async()=>{
    await context.resume();
    const g=await modem();
    if(closed)return;
    const p=g.getDefaultParameters();
    p.operatingMode=g.GGWAVE_OPERATING_MODE_TX;p.sampleRateOut=context.sampleRate;p.sampleFormatOut=g.SampleFormat.GGWAVE_SAMPLE_FORMAT_F32;
    const id=g.init(p);
    if(id<0) throw new Error('Audio initialization failed');
    free=()=>g.free(id);
    const play=(i:number, start:number)=>{
      if(closed)return;
      const encoded=g.encode(id,frames[i],slow ? g.ProtocolId.GGWAVE_PROTOCOL_AUDIBLE_NORMAL : g.ProtocolId.GGWAVE_PROTOCOL_AUDIBLE_FAST,18);
      if(!encoded?.length) throw new Error('Audio encoding failed');
      const pcm=new Float32Array(new Uint8Array(encoded).buffer);
      const buffer=context.createBuffer(1,pcm.length,context.sampleRate);buffer.copyToChannel(pcm,0);
      const source=context.createBufferSource();source.buffer=buffer;source.connect(context.destination);
      source.onended=()=>{
        source.disconnect();
        if(closed)return;
        try {
          onProgress(i+1,frames.length);
          if(i+1===frames.length){stop();onDone();}
          else play(i+1,context.currentTime+pause);
        } catch {stop();onError();}
      };
      source.start(start);
    };
    onProgress(0,frames.length);
    play(0,context.currentTime+0.1);
  })().catch(error=>{stop();throw error;});
  return {stop,ready};
}
export function receiveSound(onNote:(note:string)=>void,onProgress:SoundProgress,onTimeout:(missing:number[])=>void, assembly=new Assembly()) {
  const context=audioContext();
  let stream:MediaStream|undefined, closed=false, free:(()=>void)|undefined, timer:ReturnType<typeof setTimeout>|undefined;
  const stop=()=>{if(closed)return;closed=true;clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop());free?.();void context.close();};
  function wait(ms:number){clearTimeout(timer);timer=setTimeout(()=>{stop();onTimeout(assembly.missing());},ms);}
  const ready=(async()=>{
    await context.resume();
    stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
    if(closed){stream.getTracks().forEach(t=>t.stop());return;}
    const g=await modem();
    if(closed)return;
    await context.audioWorklet.addModule(new URL('audio-capture.js',document.baseURI));
    if(closed)return;
    const p=g.getDefaultParameters();p.operatingMode=g.GGWAVE_OPERATING_MODE_RX;p.sampleRateInp=context.sampleRate;p.sampleFormatInp=g.SampleFormat.GGWAVE_SAMPLE_FORMAT_F32;
    const id=g.init(p);
    if(id<0) throw new Error('Audio initialization failed');
    free=()=>g.free(id);
    const capture=new AudioWorkletNode(context,'soup-capture');
    capture.port.onmessage=({data}:MessageEvent<Float32Array>)=>{
      if(closed)return;
      const result=assembly.add(g.decode(id,new Uint8Array(data.buffer)));
      if(result){
        onProgress(result.received,result.total);
        if(result.text!==undefined){stop();onNote(result.text);}
        else wait(30_000);
      }
    };
    context.createMediaStreamSource(stream).connect(capture);
    capture.connect(context.destination);
    wait(45_000);
  })().catch(error=>{stop();throw error;});
  return {stop,ready};
}

export async function testPing(quiet=false){
 const context=audioContext();
 try {await context.resume();const tone=context.createOscillator();const gain=context.createGain();gain.gain.setValueAtTime(.08,context.currentTime);tone.frequency.value=quiet?18_000:950;tone.connect(gain).connect(context.destination);tone.onended=()=>{void context.close();};tone.start();tone.stop(context.currentTime+1);}
 catch(error){void context.close();throw error;}
}

import { pairSound } from './sound-pair';
export type SoundBand='high'|'mid'|'audible';
export function syncSound(note:string, status:(s:string)=>void, progress:(dir:'send'|'receive',n:number,total:number)=>void, done:(s:string)=>void, fail:(s:string)=>void, slow=false, band:SoundBand='high', resume?:SoundCheckpoint, checkpoint?:(value:SoundCheckpoint)=>void,quality?:(verified:number,total:number)=>void, pairingOnly=false, soft=false) {
  const quiet=band!=='audible';
  // Clock the modem's sample stream faster in the high band, moving its tones up.
  // Both peers use the same rate; the browser resamples to physical hardware.
  const context=audioContext(band==='high'?54000:48000);
  let closed=false, stream:MediaStream|undefined, dispose:(()=>void)|undefined, pair:ReturnType<typeof pairSound>|undefined;
  let playback:AudioBufferSourceNode|undefined;
  const stop=()=>{if(closed)return;closed=true;pair?.stop();stream?.getTracks().forEach(t=>t.stop());try{playback?.stop();}catch{/* already ended */}dispose?.();void context.close();};
  const ready=(async()=>{
    await context.resume();
    stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
    if(closed){stream.getTracks().forEach(t=>t.stop());return;}
    const g=await modem(); if(closed)return;
    await context.audioWorklet.addModule(new URL('audio-capture.js',document.baseURI));if(closed)return;
    const rp=g.getDefaultParameters(),tp=g.getDefaultParameters();
    rp.operatingMode=g.GGWAVE_OPERATING_MODE_RX;rp.sampleRateInp=48000;rp.sampleFormatInp=g.SampleFormat.GGWAVE_SAMPLE_FORMAT_F32;
    tp.operatingMode=g.GGWAVE_OPERATING_MODE_TX;tp.sampleRateOut=48000;tp.sampleFormatOut=g.SampleFormat.GGWAVE_SAMPLE_FORMAT_F32;
    let rx=g.init(rp);const tx=g.init(tp);
    let recentEnergy=performance.now(), availableAt=performance.now();
    const nearBand=(data:Float32Array)=>{
      // About one bin per modem width, limited to the active tone band.
      const low=band==='high'?17250:band==='mid'?14000:1650, high=band==='high'?19300:band==='mid'?17500:3850, step=100;
      for(const [lo,hi] of quiet?[[low,high],[1800,4400]]:[[low,high]])for(let f=lo;f<=hi;f+=step){
        const w=2*Math.PI*f/context.sampleRate, coeff=2*Math.cos(w);let a=0,b=0;
        for(let i=0;i<data.length;i++){const v=data[i]+coeff*a-b;b=a;a=v;}
        if((a*a+b*b-coeff*a*b)/(data.length*data.length)>0.0000015)return true;
      }
      return false;
    };
    async function listenBeforeTalk(){
      while(!closed&&performance.now()-Math.max(recentEnergy,availableAt)<220){
        await new Promise<void>(next=>setTimeout(next,240+Math.random()*170));
      }
    }
    dispose=()=>{if(rx>=0)g.free(rx);if(tx>=0)g.free(tx);};
    if(rx<0||tx<0)throw new Error('Could not start sound');
    const id=resume?.id??Array.from(crypto.getRandomValues(new Uint8Array(3)),n=>n.toString(16).padStart(2,'0')).join('');
    const wireNote=await packSoundNote(note);if(closed)return;
    pair=pairSound(note,id,{status,progress,checkpoint,quality,readyToPlay:listenBeforeTalk,done:text=>{stop();void unpackSoundNote(text).then(done,()=>fail('Could not read the compressed note. No changes made.'));},fail:text=>{stop();fail(text);},play:(text,fast,audible,turbo,level=12)=>new Promise<void>((resolve,reject)=>{
      if(closed)return resolve();
      const encoded=g.encode(tx,text,quiet&&!audible&&text.startsWith('SN2')?(soft?g.ProtocolId.GGWAVE_PROTOCOL_ULTRASOUND_NORMAL:turbo?g.ProtocolId.GGWAVE_PROTOCOL_ULTRASOUND_FASTEST:fast?g.ProtocolId.GGWAVE_PROTOCOL_ULTRASOUND_FAST:g.ProtocolId.GGWAVE_PROTOCOL_ULTRASOUND_NORMAL):slow?g.ProtocolId.GGWAVE_PROTOCOL_AUDIBLE_NORMAL:g.ProtocolId.GGWAVE_PROTOCOL_AUDIBLE_FAST,level);
      if(!encoded?.length)return reject(new Error('Could not encode tone'));
      // Reset the decoder between turns so our own tone tail never enters its state.
      if(rx>=0){g.free(rx);rx=-1;}
      const pcm=new Float32Array(new Uint8Array(encoded).buffer);
      // Raised-cosine ramps at the edges: abrupt amplitude steps make audible
      // clicks even when the tones themselves are ultrasonic.
      const ramp=Math.min(Math.floor(context.sampleRate*0.02),pcm.length>>2);
      for(let i=0;i<ramp;i++){const t=.5-.5*Math.cos(Math.PI*i/ramp);pcm[i]*=t;pcm[pcm.length-1-i]*=t;}
      const buffer=context.createBuffer(1,pcm.length,context.sampleRate);
      buffer.copyToChannel(pcm,0);const source=context.createBufferSource();playback=source;source.buffer=buffer;source.connect(context.destination);
      source.onended=()=>{source.disconnect();playback=undefined;availableAt=performance.now();if(!closed){rx=g.init(rp);if(rx<0){reject(new Error('Could not resume microphone'));return;}}resolve();};source.start();
    })},Math.random,{resume,quiet,slow,wireNote,wireVersion:pairingOnly?7:6});
    const capture=new AudioWorkletNode(context,'soup-capture');
    capture.port.onmessage=({data}:MessageEvent<Float32Array>)=>{
      if(closed||rx<0)return;if(nearBand(data))recentEnergy=performance.now();const packet=g.decode(rx,new Uint8Array(data.buffer));
      if(packet?.length)void pair?.receive(packet).catch(()=>{stop();fail('Sound Sync stopped early. No changes made.');});
    };
    context.createMediaStreamSource(stream).connect(capture);capture.connect(context.destination);pair.start();
  })().catch(error=>{stop();throw error;});
  return {stop,ready};
}
