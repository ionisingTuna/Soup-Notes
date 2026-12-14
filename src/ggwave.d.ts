declare module 'ggwave' {
  type Params = { sampleRateInp: number; sampleRateOut: number; sampleFormatInp: unknown; sampleFormatOut: unknown; operatingMode: number };
  export interface Modem {
    getDefaultParameters(): Params;
    init(parameters: Params): number;
    free(id: number): void;
    encode(id: number, payload: string, protocol: unknown, volume: number): Int8Array;
    decode(id: number, samples: Uint8Array): Int8Array | null;
    SampleFormat: { GGWAVE_SAMPLE_FORMAT_F32: unknown };
    ProtocolId: { GGWAVE_PROTOCOL_AUDIBLE_FAST: unknown; GGWAVE_PROTOCOL_AUDIBLE_NORMAL: unknown; GGWAVE_PROTOCOL_ULTRASOUND_NORMAL: unknown; GGWAVE_PROTOCOL_ULTRASOUND_FAST: unknown; GGWAVE_PROTOCOL_ULTRASOUND_FASTEST: unknown };
    GGWAVE_OPERATING_MODE_RX: number;
    GGWAVE_OPERATING_MODE_TX: number;
  }
  export default function factory(options?:{print:(text:string)=>void;printErr:(text:string)=>void}):Promise<Modem>;
}
