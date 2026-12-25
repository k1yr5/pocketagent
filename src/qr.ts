import qrcode from 'qrcode-terminal';

/** Renders `text` as a UTF-8 half-block QR code and returns it as a string. */
export function renderQr(text: string, small = true): string {
  let out = '';
  qrcode.generate(text, { small }, (qr: string) => {
    out = qr;
  });
  return out.replace(/\s+$/, '');
}

export function indentLines(text: string, prefix: string): string {
  return text
    .split('\n')
    .map((line) => `${prefix}${line}`)
    .join('\n');
}
