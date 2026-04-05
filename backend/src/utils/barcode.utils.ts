import bwipjs from 'bwip-js';

export const generateBarcodeBuffer = async (text: string): Promise<Buffer> => {
  return bwipjs.toBuffer({
    bcid: 'code128',
    text,
    scale: 3,
    height: 10,
    includetext: true,
    textxalign: 'center',
    textsize: 10,
  });
};
