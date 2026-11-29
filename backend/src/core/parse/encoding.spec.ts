import { decodeText } from './encoding.js';

// The same words, "Müller Größe", in both encodings.
const WORDS = 'Müller Größe';
const AS_UTF8 = Buffer.from(WORDS, 'utf-8');
const AS_WINDOWS_1252 = Buffer.from(WORDS, 'latin1');

describe('decodeText', () => {
  it('reads UTF-8 and says so', () => {
    expect(decodeText(AS_UTF8)).toEqual({ text: WORDS, encoding: 'utf-8' });
  });

  it('reads Windows-1252 and says so', () => {
    expect(decodeText(AS_WINDOWS_1252)).toEqual({
      text: WORDS,
      encoding: 'windows-1252',
    });
  });

  it('never produces the replacement character for a German export', () => {
    expect(decodeText(AS_WINDOWS_1252).text).not.toContain('�');
  });

  it('reads plain ASCII as UTF-8', () => {
    expect(decodeText(Buffer.from('a,b,c\r\n1,2,3\r\n'))).toEqual({
      text: 'a,b,c\r\n1,2,3\r\n',
      encoding: 'utf-8',
    });
  });

  it('reads an empty file as empty UTF-8 text', () => {
    expect(decodeText(new Uint8Array())).toEqual({
      text: '',
      encoding: 'utf-8',
    });
  });

  it('drops the byte order mark some programs put before UTF-8', () => {
    const withMark = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), AS_UTF8]);

    expect(decodeText(withMark)).toEqual({ text: WORDS, encoding: 'utf-8' });
  });

  it('reads the euro sign of Windows-1252, which Latin-1 does not have', () => {
    expect(decodeText(Buffer.from([0x80, 0x20, 0xfc]))).toEqual({
      text: '€ ü',
      encoding: 'windows-1252',
    });
  });

  it('keeps line endings exactly as they are', () => {
    const bytes = Buffer.from('a\r\nb\nc', 'utf-8');

    expect(decodeText(bytes).text).toBe('a\r\nb\nc');
  });
});
