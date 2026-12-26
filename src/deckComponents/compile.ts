/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * A deck component's source (TSX) made the JavaScript its frame runs.
 *
 * Compiling is text in, text out: the types are taken off, the JSX becomes
 * calls and the imports become `require` calls the frame answers
 * (`frame/runtime.tsx`). Nothing of the code runs here, in the page: it runs
 * in the sandboxed frame alone.
 *
 * What is checked on the way: the syntax, that every module imported is one
 * of the surface (`COMPONENT_IMPORT_SURFACE`), and that the module has a
 * default export. What is wrong is answered as a sentence, for the slide to
 * show in the component's place.
 *
 * The transformer (`sucrase`) is loaded the first time a component is
 * compiled, so a host whose decks carry no component never loads it.
 *
 * @module deckComponents/compile
 */

import { COMPONENT_IMPORT_MODULES, COMPONENT_IMPORT_SURFACE, FRAME_REACT } from './surface';

/** What compiling came to: the JavaScript, or why there is none. */
export type CompiledComponent = { code: string; error?: undefined } | { code?: undefined; error: string };

/** The transformer's one function, as `sucrase` has it. */
export type ComponentTransform = (
  source: string,
  options: {
    transforms: ('typescript' | 'jsx' | 'imports')[];
    jsxRuntime: 'classic';
    jsxPragma: string;
    jsxFragmentPragma: string;
    production: boolean;
  },
) => { code: string };

/** How large a component's source may be: a drawing, not an application. */
export const COMPONENT_CODE_LIMIT = 400_000;

/** `require('x')` as the transformer writes an import. */
const REQUIRED = /\brequire\('([^']+)'\)/g;

const refusedImport = (name: string): string =>
  `A deck component may not import "${name}". It may import: ${COMPONENT_IMPORT_MODULES.join(', ')}. ` +
  'Anything else is written in the component itself.';

/** Where a syntax error is, as a person counts it, before what it is. */
const syntaxError = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error);
  const loc = (error as { loc?: { line?: number; column?: number } } | undefined)?.loc;
  const plain = message.replace(/^SyntaxError:\s*/, '').replace(/\s*\(\d+:\d+\)\s*$/, '');
  return loc?.line !== undefined
    ? `Line ${loc.line}, column ${(loc.column ?? 0) + 1}: ${plain}`
    : plain;
};

/** Compile with a transformer in hand: what `compileDeckComponent` does once it has loaded one. */
export const compileComponentWith = (transform: ComponentTransform, source: unknown): CompiledComponent => {
  if (typeof source !== 'string' || !source.trim()) {
    return { error: 'The component has no code.' };
  }
  if (source.length > COMPONENT_CODE_LIMIT) {
    return { error: `The component's code is too long (${source.length} characters, at most ${COMPONENT_CODE_LIMIT}).` };
  }
  let code: string;
  try {
    code = transform(source, {
      transforms: ['typescript', 'jsx', 'imports'],
      jsxRuntime: 'classic',
      jsxPragma: `${FRAME_REACT}.createElement`,
      jsxFragmentPragma: `${FRAME_REACT}.Fragment`,
      production: true,
    }).code;
  } catch (error) {
    return { error: syntaxError(error) };
  }
  for (const match of code.matchAll(REQUIRED)) {
    if (!Object.prototype.hasOwnProperty.call(COMPONENT_IMPORT_SURFACE, match[1])) {
      return { error: refusedImport(match[1]) };
    }
  }
  // As the transformer writes it: `exports.default = Name`, or `exports. default = () => …`.
  if (!/\bexports\.\s*default\s*=/.test(code) && !/exports,\s*'default'/.test(code)) {
    return { error: 'The code has no default export: write `export default function Name() { … }`.' };
  }
  return { code };
};

let loading: Promise<ComponentTransform> | undefined;

/** The transformer, loaded once. */
const loadTransform = (): Promise<ComponentTransform> => {
  loading ??= import('sucrase').then(module => module.transform as unknown as ComponentTransform);
  return loading;
};

/** What was compiled before, by source: a deck draws the same component on several slides. */
const compiled = new Map<string, CompiledComponent>();
const COMPILED_KEPT = 200;

/** A component's source, compiled; never rejects. */
export const compileDeckComponent = async (source: string): Promise<CompiledComponent> => {
  const before = compiled.get(source);
  if (before) {
    return before;
  }
  let transform: ComponentTransform;
  try {
    transform = await loadTransform();
  } catch (error) {
    loading = undefined;
    return { error: `The compiler could not be loaded: ${error instanceof Error ? error.message : String(error)}` };
  }
  const result = compileComponentWith(transform, source);
  if (compiled.size >= COMPILED_KEPT) {
    compiled.delete(compiled.keys().next().value as string);
  }
  compiled.set(source, result);
  return result;
};
