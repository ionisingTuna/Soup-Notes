// Loopback band test: plays short tones in each candidate sync band and measures
// what this device's own microphone hears, with noise floor for comparison.
export async function testBands(onUpdate:(text:string)=>void):Promise<string>{
 const rate=48000, context=new AudioContext({sampleRate:rate});
 let stream:MediaStream|undefined;
 try{
  await context.resume();
  stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
  const source=context.createMediaStreamSource(stream);
  const analyser=context.createAnalyser();analyser.fftSize=8192;analyser.smoothingTimeConstant=0;source.connect(analyser);
  const data=new Float32Array(analyser.frequencyBinCount);
  const level=(f:number)=>{analyser.getFloatFrequencyData(data);const bin=Math.round(f/rate*analyser.fftSize);return Math.max(data[bin-1]??-160,data[bin],data[bin+1]??-160);};
  const bands=[22000,20500,19000,18000,16500,15000,8000,2500,950];
  const lines:string[]=[];
  for(const f of bands){
   await new Promise(r=>setTimeout(r,120));
   const floor=Math.max(level(f),-140);
   const osc=context.createOscillator();osc.frequency.value=f;
   const gain=context.createGain();gain.gain.value=f>4000?.09:.15;
   osc.connect(gain).connect(context.destination);osc.start();
   onUpdate(`Testing ${f>=1000?(f/1000).toFixed(1)+' kHz':f+' Hz'}…`);
   await new Promise(r=>setTimeout(r,700));
   const heard=level(f);
   osc.stop();osc.disconnect();gain.disconnect();
   const ok=heard-floor>12&&heard>-70;
   lines.push(`${f>=1000?(f/1000).toFixed(1)+' kHz':f+' Hz'}: ${ok?'HEARD':'not heard'} (signal ${Math.round(heard)} dB, noise ${Math.round(floor)} dB)`);
  }
  source.disconnect();analyser.disconnect();
  return [`Soup Notes connection test · ${new Date().toISOString()}`,`Audio rate: ${context.sampleRate} Hz`,`Device: ${navigator.userAgent}`,...lines,`Quiet sync uses about 17–19 kHz. If the high bands are "not heard", quiet sync will struggle on this device and the sync should use audible or a lower band.`].join('\n');
 }finally{stream?.getTracks().forEach(t=>t.stop());void context.close();}
}
