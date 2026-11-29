export type TextEncoding = 'utf-8' | 'windows-1252';

export interface DecodedText {
  text: string;
  encoding: TextEncoding;
}

// Turns the bytes of a file into text and says which encoding they were in.
//
// One file of the export is not UTF-8. Decoding it as UTF-8 does not fail
// by default; it silently replaces every umlaut. So UTF-8 is tried strictly
// (any invalid byte is an error), and only then the bytes are read as
// Windows-1252, the single-byte encoding of German Windows systems, in
// which every byte is a character and decoding cannot fail.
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
