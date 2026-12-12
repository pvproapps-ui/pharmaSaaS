/** Hands a scanned barcode from the camera screen back to whoever opened it */
let handler: ((code: string) => void) | null = null;
export const onNextScan = (fn: (code: string) => void) => { handler = fn; };
export const emitScan = (code: string) => { const h = handler; handler = null; h?.(code); };
