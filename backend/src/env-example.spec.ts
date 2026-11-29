/**
 * Keeps `.env.example` true: it must name every setting the code and
 * Docker Compose read, and nothing they do not.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return sourceFiles(path);
    }
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')
      ? [path]
      : [];
  });
}

function names(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(pattern)].map((match) => match[1]);
}

describe('.env.example', () => {
  const example = readFileSync(join(ROOT, '.env.example'), 'utf8');
  // A setting is listed with its default, or commented out when it is
  // normally left unset.
  const listed = new Set(names(example, /^(?:# )?([A-Z][A-Z_]*)=/gm));

  const readByCode = new Set(
    sourceFiles(join(ROOT, 'backend', 'src')).flatMap((file) =>
      names(readFileSync(file, 'utf8'), /\benv\.([A-Z][A-Z_]*)/g),
    ),
  );
  const readByCompose = new Set(
    names(
      readFileSync(join(ROOT, 'docker-compose.yml'), 'utf8'),
      /\$\{([A-Z][A-Z_]*)/g,
    ),
  );
  // Read by the test support only, which this scan does not cover.
  const readByTests = new Set(['TEST_DATABASE_URL']);

  it('names every setting the code reads', () => {
    expect(readByCode.size).toBeGreaterThan(10);
    expect([...readByCode].filter((name) => !listed.has(name))).toEqual([]);
  });

  it('names every setting Docker Compose takes from the environment', () => {
    expect(readByCompose.size).toBeGreaterThan(3);
    expect([...readByCompose].filter((name) => !listed.has(name))).toEqual([]);
  });

  it('names nothing that nobody reads', () => {
    const read = new Set([...readByCode, ...readByCompose, ...readByTests]);

    expect([...listed].filter((name) => !read.has(name))).toEqual([]);
  });

  it('gives Docker Compose the defaults the code has', () => {
    const compose = readFileSync(join(ROOT, 'docker-compose.yml'), 'utf8');
    const composeDefaults = new Map(
      [...compose.matchAll(/\$\{([A-Z][A-Z_]*):-([^}]*)\}/g)].map((match) => [
        match[1],
        match[2],
      ]),
    );
    const differing = [...example.matchAll(/^([A-Z][A-Z_]*)=(.*)$/gm)]
      .filter(([, name]) => composeDefaults.has(name))
      .filter(([, name, value]) => composeDefaults.get(name) !== value)
      .map(([, name]) => name);

    expect(differing).toEqual([]);
  });
});
