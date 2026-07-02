import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Invariant 1, mechanically enforced: the domain layer never imports or mentions channels,
// components, copy, or bindings. If this test fails, presentation has leaked into the graph
// and per-channel differences will start requiring graph changes again — the exact disease
// this architecture exists to cure.
const domainDir = fileURLToPath(new URL('../../src/domain/', import.meta.url));

const ALLOWED_IMPORT = /^(zod|\.\/[a-z-]+\.js|\.\.\/shared\/[a-z-]+\.js)$/;
const FORBIDDEN_VOCABULARY = /\b(channel|channels|binding|bindings|component|components|copy|screen|screens|prompt)\b/i;

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

describe('domain blindness', () => {
  const files = readdirSync(domainDir).filter((name) => name.endsWith('.ts'));

  it('has domain files to scan', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    it(`${file} imports only zod, siblings, and shared helpers`, () => {
      const source = readFileSync(join(domainDir, file), 'utf8');
      const specifiers = [...source.matchAll(/from '([^']+)'/g)].map((match) => match[1]);
      for (const specifier of specifiers) {
        expect(specifier, `${file} imports ${String(specifier)}`).toMatch(ALLOWED_IMPORT);
      }
    });

    it(`${file} never mentions presentation vocabulary (comments included)`, () => {
      const source = readFileSync(join(domainDir, file), 'utf8');
      expect(stripComments(source)).not.toMatch(FORBIDDEN_VOCABULARY);
      // Comments are held to the same standard: a comment explaining channels inside the
      // domain is how coupling starts.
      expect(source).not.toMatch(/\bchannels?\b/i);
    });
  }
});
