import factory from 'ggwave';
import { Assembly } from './sound-protocol';
const modem = () => factory({print:()=>{},printErr:()=>{}});
const pause = 0.6;
export type SoundProgress = (count:number,total:number) => void;
function audioContext() {
  const context=new AudioContext({sampleRate:48000});
  if(context.sampleRate!==48000){void context.close();throw new Error('48 kHz audio unavailable');}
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

export async function testPing(){
 const context=audioContext();
 try {await context.resume();const tone=context.createOscillator();const gain=context.createGain();gain.gain.setValueAtTime(.08,context.currentTime);tone.frequency.value=950;tone.connect(gain).connect(context.destination);tone.onended=()=>{void context.close();};tone.start();tone.stop(context.currentTime+1);}
 catch(error){void context.close();throw error;}
}
