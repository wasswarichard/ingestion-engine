export type TextEncoding = 'utf-8' | 'windows-1252';

export interface DecodedText {
  text: string;
  encoding: TextEncoding;
}

// Decoding the one non-UTF-8 file as UTF-8 does not fail by default; it
// silently replaces every umlaut. So UTF-8 is tried strictly first, then
// Windows-1252, in which every byte is a character.
export function decodeText(bytes: Uint8Array): DecodedText {
  try {
    // The decoder also removes the byte order mark that some programs put
    // at the start of a UTF-8 file.
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text, encoding: 'utf-8' };
  } catch {
    const text = new TextDecoder('windows-1252').decode(bytes);
    return { text, encoding: 'windows-1252' };
  }
}
