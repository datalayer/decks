/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * One declaration of the deck tools, served by both halves.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DECKS_AGENT_TOOLS, DECKS_COMMANDS, DECKS_DATA_COMMANDS } from '../plugin';
import { DEFAULT_LAYOUTS } from '../slides';

const root = resolve(__dirname, '../..');
const read = (path: string) => JSON.parse(readFileSync(resolve(root, path), 'utf8'));

describe('the agent tools bundle', () => {
  it('is the file the Python half serves', () => {
    expect(read('datalayer_decks/agent_tools.json')).toEqual(read('src/plugin/agentTools.json'));
  });

  it('names every data command and every screen command the plugin registers, once', () => {
    const commands = DECKS_AGENT_TOOLS.commands.map((tool) => tool.command);
    const registered = [...Object.values(DECKS_DATA_COMMANDS), ...Object.values(DECKS_COMMANDS)]
      // The two dialogs — new deck, rename, delete-with-a-question — are a
      // person's, not an agent's: the agent creates from a spec and deletes
      // without a dialog through the data commands.
      .filter(
        (id) =>
          ![DECKS_COMMANDS.create, DECKS_COMMANDS.rename, DECKS_COMMANDS.remove].includes(
            id as never,
          ),
      );
    expect([...commands].sort()).toEqual([...registered].sort());
    expect(new Set(DECKS_AGENT_TOOLS.toolset).size).toBe(DECKS_AGENT_TOOLS.commands.length);
  });

  it('tells the agent every slide type, and the deck fields a person edits', () => {
    const bundle = read('src/plugin/agentTools.json') as {
      commands: { name: string; parameters?: { properties?: Record<string, { description?: string }> } }[];
    };
    const described = (field: string) =>
      bundle.commands
        .map((tool) => tool.parameters?.properties?.[field]?.description)
        .filter((text): text is string => Boolean(text));
    const slides = described('slide_spec');
    expect(slides.length).toBeGreaterThan(0);
    for (const text of slides) {
      for (const type of Object.keys(DEFAULT_LAYOUTS)) expect(text).toContain(type);
      expect(text).toContain('subtitle');
    }
    const specs = described('spec');
    expect(specs.length).toBeGreaterThan(0);
    for (const text of specs) {
      for (const field of ['title', 'subtitle', 'description', 'footer']) expect(text).toContain(field);
    }
  });
});
