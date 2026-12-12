declare module 'bwip-js' {
  interface ToBufferOptions {
    bcid: string;
    text: string;
    scale?: number;
    height?: number;
    includetext?: boolean;
    textxalign?: string;
    textsize?: number;
    [key: string]: unknown;
  }
  const bwipjs: {
    toBuffer(opts: ToBufferOptions): Promise<Buffer>;
  };
  export default bwipjs;
}
