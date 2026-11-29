/**
 * Turns the bytes of an export file into text, whichever of the two
 * encodings it was written in. A pure rule used when a file is landed: no
 * NestJS, no database.
 */

/** The encodings an export file is read in. */
export type TextEncoding = 'utf-8' | 'windows-1252';

/** A file's text, and the encoding it was read in. */
export interface DecodedText {
  text: string;
  encoding: TextEncoding;
}

/**
 * Reads a file as UTF-8, or as Windows-1252 when its bytes are not valid
 * UTF-8. Decoding a Windows-1252 file as UTF-8 does not fail by default; it
 * silently replaces every umlaut. So UTF-8 is tried strictly first, then
 * Windows-1252, in which every byte is a character.
 */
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
