/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The editor's *Components* tab: the React components the deck carries as
 * code (`DeckSpec.components`).
 *
 * On the left, the deck's components, each with the slides that name it, and
 * *Add*. On the right, the one selected: its name (renaming it renames it in
 * the slides that name it), what it draws in a sentence, and two tabs:
 *
 * - **Code**: its source, TSX, in the editor the *Specification* tab uses;
 * - **Preview**: the component drawn as a slide draws it, in the same
 *   sandboxed frame, with its example props (JSON, edited under the frame).
 *
 * *Insert on a slide* adds a slide that draws it after the slide on screen;
 * *Remove* is refused while a slide names it, and says which.
 *
 * Under the list: the components the application registered (its own, and
 * those its plugins contribute), chosen from a dropdown by who provides
 * them. One selected shows what it draws, a preview with its example props
 * and the props examples it gives; *Insert on a slide* names it on a new
 * slide, and *Carry in the deck* makes it the deck's own when it gives code.
 * Then the names slides use that the deck does not carry: a registered one
 * is drawn here and nowhere else (an export does not carry it); the ones
 * nobody has can be made the deck's with one click.
 *
 * The same piece is the *Components* tab of the deck view's *Edit slide*
 * panel, `narrow`: the list above the component selected, in one column.
 *
 * @module editor/DeckComponentsPanel
 */

import type { ComponentType, CSSProperties, JSX, ReactNode } from 'react';
import { Component as ReactComponent, useEffect, useState, useSyncExternalStore } from 'react';
import { Button, Flash, FormControl, IconButton, Label, SegmentedControl, Select, Text, TextInput, Textarea } from '@primer/react';
import { Box, Card, Notice } from '@datalayer/primer-addons';
import { CodeIcon, DownloadIcon, PlusIcon, TrashIcon } from '@primer/octicons-react';
import { stringify as stringifyYaml } from 'yaml';
import { DeckComponentFrame } from '../deckComponents/DeckComponentFrame';
import { DeckComponentsProvider } from '../deckComponents/scope';
import { findDeckComponent } from '../deckComponents/spec';
import { COMPONENT_IMPORT_MODULES } from '../deckComponents/surface';
import {
  deckComponentDefinition,
  deckComponentDefinitions,
  subscribeDeckComponents,
  type DeckComponentDefinition,
} from '../registry/components';
import { cssVariables, useDeckLook } from '../runtime/DeckRenderer';
import type { DeckSpec } from '../types';
import {
  APPLICATION_PROVIDER,
  addComponent,
  carryComponent,
  changeComponent,
  componentChoices,
  componentRows,
  insertComponentSlide,
  namedElsewhere,
  propsExamples,
  propsText,
  readPropsText,
  registeredComponentRows,
  removalRefusal,
  removeComponent,
  renameComponent,
  typeComponentCode,
  type ComponentChange,
  type PropsExample,
} from './componentList';

/** What a code editor is given: the *Specification* tab's, asked for TSX. */
export type ComponentCodeEditorProps = {
  value: string;
  onChange: (text: string) => void;
  language: string;
  ariaLabel: string;
  readOnly: boolean;
};

export type DeckComponentsPanelProps = {
  spec: DeckSpec;
  /** The deck changed. Absent, the tab shows the components and changes none. */
  onChange?: (spec: DeckSpec) => void;
  /** The slide on screen, 0-based: where *Insert on a slide* adds its slide. */
  slide: number;
  /** Show a slide (0-based): the one just added, or one of the Props tab's examples. */
  onInserted?: (index: number) => void;
  /** The editor of a component's code: a plain text area when absent. */
  CodeEditor?: ComponentType<ComponentCodeEditorProps>;
  /** In a side panel: the list above the component selected, whatever the window's width. */
  narrow?: boolean;
};

/** A text area for code, when the host gave no code editor. */
export const PlainCodeEditor = ({ value, onChange, ariaLabel, readOnly }: ComponentCodeEditorProps): JSX.Element => (
  <Textarea
    block
    aria-label={ariaLabel}
    value={value}
    readOnly={readOnly}
    onChange={event => onChange(event.target.value)}
    spellCheck={false}
    resize="vertical"
    rows={28}
    sx={{ fontFamily: 'mono', fontSize: 1, 'textarea, &': { whiteSpace: 'pre', overflowWrap: 'normal' } }}
  />
);

/** A line of the list: a button with nothing of a button's look. */
const ROW: CSSProperties = {
  display: 'grid',
  gap: 4,
  padding: 8,
  textAlign: 'left',
  border: 0,
  borderRadius: 6,
  cursor: 'pointer',
  color: 'inherit',
  font: 'inherit',
  width: '100%',
};

/** How long after the last keystroke the preview draws the code. */
const PREVIEW_AFTER_MS = 400;

const slidesWord = (slides: number[]): string =>
  slides.length === 0 ? 'On no slide' : `Slide${slides.length === 1 ? '' : 's'} ${slides.join(', ')}`;

/** The component drawn as a slide draws it, on the deck's own surface. */
const ComponentPreview = ({
  spec,
  name,
  code,
  props,
  narrow,
}: {
  spec: DeckSpec;
  name: string;
  code: string;
  props?: Record<string, unknown>;
  narrow: boolean;
}): JSX.Element => {
  const { theme } = useDeckLook(spec);
  const variables = cssVariables(theme) as unknown as Record<string, string | number>;
  // The code a moment after the last keystroke: a word being typed is not drawn letter by letter.
  const [shown, setShown] = useState(code);
  useEffect(() => {
    const timer = window.setTimeout(() => setShown(code), PREVIEW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [code]);
  const surface: CSSProperties = {
    ...(variables as CSSProperties),
    background: 'var(--dla-deck-background)',
    color: 'var(--dla-deck-foreground)',
    fontFamily: 'var(--dla-deck-font)',
    fontSize: 'var(--dla-deck-body-size)',
    borderRadius: 6,
    padding: narrow ? 12 : 24,
    minHeight: narrow ? 160 : 240,
    overflow: 'auto',
  };
  return (
    <DeckComponentsProvider components={spec.components} variables={variables} eager>
      <div style={surface} data-deck-component-preview={name}>
        <DeckComponentFrame name={name} code={shown} props={props} minHeight={120} />
      </div>
    </DeckComponentsProvider>
  );
};

/**
 * What keeps a registered component's failure its own: one that throws while
 * drawing is replaced by a notice saying so, and the panel around it stays.
 * Keyed by the component it draws, so choosing another starts afresh.
 */
class RegisteredPreviewBoundary extends ReactComponent<
  { name: string; provider: string; children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown): { error: Error } {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <Notice tone="danger" data-deck-component-preview-failed={this.props.name}>
        <Box display="grid" gap={1}>
          <Text sx={{ fontSize: 1, fontWeight: 'semibold' }}>
            {this.props.name} could not be drawn: {this.props.provider} is who provides it.
          </Text>
          <Text sx={{ fontFamily: 'mono', fontSize: 0, wordBreak: 'break-word' }}>{error.message || error.name}</Text>
        </Box>
      </Notice>
    );
  }
}

/** A registered component drawn as a slide draws it: in the page, on the deck's own surface. */
const RegisteredPreview = ({
  spec,
  definition,
  narrow,
}: {
  spec: DeckSpec;
  definition: DeckComponentDefinition;
  narrow: boolean;
}): JSX.Element => {
  const { theme } = useDeckLook(spec);
  const { Component } = definition;
  const surface: CSSProperties = {
    ...(cssVariables(theme) as unknown as CSSProperties),
    background: 'var(--dla-deck-background)',
    color: 'var(--dla-deck-foreground)',
    fontFamily: 'var(--dla-deck-font)',
    fontSize: 'var(--dla-deck-body-size)',
    borderRadius: 6,
    padding: narrow ? 12 : 24,
    minHeight: narrow ? 160 : 240,
    overflow: 'auto',
  };
  return (
    <RegisteredPreviewBoundary key={definition.name} name={definition.name} provider={definition.provider ?? APPLICATION_PROVIDER}>
      <div style={surface} data-deck-component-preview={definition.name}>
        <Component {...(definition.props ?? {})} />
      </div>
    </RegisteredPreviewBoundary>
  );
};

/** The examples of the props a component is given, each as the lines a slide writes. */
const PropsExamples = ({
  examples,
  onShow,
  onUse,
}: {
  examples: PropsExample[];
  /** Show the slide an example is from (0-based). */
  onShow?: (slide: number) => void;
  /** Preview with a slide's props; offered where this answers a function for the example. */
  onUse?: (example: PropsExample) => (() => void) | undefined;
}): JSX.Element => (
  <Box display="grid" gap={2} data-deck-component-props-examples="">
    {examples.length === 0 ? (
      <Text sx={{ fontSize: 1, color: 'fg.muted' }}>
        No example yet: the component has no example props, and no slide gives it any. Write some under Preview,
        or name the component on a slide.
      </Text>
    ) : (
      examples.map((example, at) => {
        const isExample = example.slide === undefined;
        const use = isExample ? undefined : onUse?.(example);
        return (
          <Card key={at} border shadow="none" p={2} gap={2} data-deck-component-props-example={isExample ? 'example' : example.slide}>
            <Box display="flex" alignItems="center" justifyContent="space-between" gap={2} sx={{ flexWrap: 'wrap' }}>
              <Text sx={{ fontWeight: 'semibold', fontSize: 1 }}>{example.label}</Text>
              <Box display="flex" gap={1}>
                {!isExample && onShow && (
                  <Button size="small" variant="invisible" onClick={() => onShow(example.slide as number)}>
                    Show the slide
                  </Button>
                )}
                {use && (
                  <Button size="small" onClick={use} data-deck-component-props-use="">
                    Preview with these
                  </Button>
                )}
              </Box>
            </Box>
            <Box
              as="pre"
              sx={{ m: 0, p: 2, fontFamily: 'mono', fontSize: 0, bg: 'canvas.inset', borderRadius: 2, overflowX: 'auto', whiteSpace: 'pre' }}
            >
              {example.written}
            </Box>
          </Card>
        );
      })
    )}
  </Box>
);

export const DeckComponentsPanel = ({
  spec,
  onChange,
  slide,
  onInserted,
  CodeEditor = PlainCodeEditor,
  narrow = false,
}: DeckComponentsPanelProps): JSX.Element => {
  const readOnly = !onChange;
  const rows = componentRows(spec);
  const elsewhere = namedElsewhere(spec);
  // What the application registered, again when a plugin registers or withdraws one.
  const definitions = useSyncExternalStore(subscribeDeckComponents, deckComponentDefinitions, deckComponentDefinitions);
  const registeredRows = registeredComponentRows(spec, definitions);
  const [selected, setSelected] = useState<string | undefined>(rows[0]?.name);
  const [tab, setTab] = useState<'code' | 'preview' | 'props'>('code');
  const [problem, setProblem] = useState<string | undefined>();
  // A registered component selected, when the deck carries none of that name.
  const registered =
    selected && !findDeckComponent(spec, selected) && registeredRows.some(row => row.name === selected)
      ? deckComponentDefinition(selected)
      : undefined;
  const current = registered
    ? undefined
    : (selected && findDeckComponent(spec, selected)) || findDeckComponent(spec, rows[0]?.name ?? '');
  const currentName = current?.name;
  const [registeredTab, setRegisteredTab] = useState<'preview' | 'props'>('preview');

  // The name and the example props as typed: kept here until they read as what they are.
  const [nameText, setNameText] = useState(currentName ?? '');
  const [exampleText, setExampleText] = useState(propsText(current?.props));
  const [exampleProblem, setExampleProblem] = useState<string | undefined>();
  useEffect(() => {
    setNameText(currentName ?? '');
    setExampleText(propsText(currentName ? findDeckComponent(spec, currentName)?.props : undefined));
    setExampleProblem(undefined);
    setProblem(undefined);
    // Again when another component is selected, not on each change of the one being edited.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentName]);

  const apply = (change: ComponentChange): boolean => {
    if (change.problem !== undefined) {
      setProblem(change.problem);
      return false;
    }
    setProblem(undefined);
    setSelected(change.selected);
    onChange?.(change.spec);
    if (change.slide !== undefined) {
      onInserted?.(change.slide);
    }
    return true;
  };

  const rename = () => {
    if (!currentName || nameText.trim() === currentName) {
      setNameText(currentName ?? '');
      return;
    }
    if (!apply(renameComponent(spec, currentName, nameText))) {
      setNameText(currentName);
    }
  };

  const refusal = currentName ? removalRefusal(spec, currentName) : undefined;

  return (
    <Box
      display="grid"
      gap={3}
      data-deck-components={narrow ? 'narrow' : ''}
      sx={{
        gridTemplateColumns: narrow ? 'minmax(0, 1fr)' : ['1fr', '1fr', 'minmax(220px, 280px) minmax(0, 1fr)'],
        alignItems: 'start',
      }}
    >
      <Box display="grid" gap={2}>
        <Card border p={2} gap={1} as="nav" aria-label="The deck's components">
          {rows.length === 0 ? (
            <Text sx={{ fontSize: 1, color: 'fg.muted', p: 2 }}>
              This deck carries no component yet. A component is a React component written here, which slides name
              and which travels with the deck.
            </Text>
          ) : (
            rows.map(row => (
              <button
                key={row.name}
                type="button"
                onClick={() => setSelected(row.name)}
                aria-current={row.name === currentName ? 'true' : undefined}
                data-deck-component-row={row.name}
                style={{
                  ...ROW,
                  background: row.name === currentName ? 'var(--bgColor-accent-muted, rgba(9, 105, 218, 0.1))' : 'transparent',
                }}
              >
                <Box display="flex" alignItems="center" gap={2}>
                  <CodeIcon size={16} />
                  <Text sx={{ fontFamily: 'mono', fontSize: 1, fontWeight: 'semibold' }}>{row.name}</Text>
                </Box>
                {row.description ? <Text sx={{ fontSize: 0, color: 'fg.muted' }}>{row.description}</Text> : null}
                <Text sx={{ fontSize: 0, color: 'fg.muted' }}>
                  {slidesWord(row.slides)} · {row.lines} line{row.lines === 1 ? '' : 's'}
                </Text>
              </button>
            ))
          )}
        </Card>
        {!readOnly && (
          <Button size="small" leadingVisual={PlusIcon} onClick={() => apply(addComponent(spec))} data-deck-component-add="">
            Add a component
          </Button>
        )}
        {registeredRows.length > 0 && (
          <FormControl>
            <FormControl.Label>Registered components</FormControl.Label>
            <Select
              block
              value={registered?.name ?? ''}
              onChange={event => {
                setProblem(undefined);
                setSelected(event.target.value || rows[0]?.name);
              }}
              data-deck-components-registered=""
            >
              <Select.Option value="">Choose one…</Select.Option>
              {componentChoices([], definitions.filter(definition => registeredRows.some(row => row.name === definition.name))).map(group => (
                <Select.OptGroup key={group.label} label={group.label}>
                  {group.names.map(name => (
                    <Select.Option key={name} value={name}>
                      {name}
                    </Select.Option>
                  ))}
                </Select.OptGroup>
              ))}
            </Select>
            <FormControl.Caption>
              Drawn by this application and its plugins, where the deck is opened with them. A slide names one as it
              names a component of the deck.
            </FormControl.Caption>
          </FormControl>
        )}
        {elsewhere.length > 0 && (
          <Notice tone="attention" data-deck-components-elsewhere="">
            <Box display="grid" gap={2}>
              <Text sx={{ fontSize: 1, fontWeight: 'semibold' }}>Named by slides, not carried by the deck</Text>
              {elsewhere.map(each => (
                <Box key={each.name} display="flex" alignItems="center" gap={2} sx={{ flexWrap: 'wrap' }}>
                  <Text sx={{ fontFamily: 'mono', fontSize: 1 }}>{each.name}</Text>
                  <Label variant={each.registered ? 'secondary' : 'danger'}>
                    {each.registered ? (each.provider ? `provided by ${each.provider}` : 'this application’s') : 'nobody’s'}
                  </Label>
                  <Text sx={{ fontSize: 0, color: 'fg.muted' }}>{slidesWord(each.slides)}</Text>
                  {!readOnly && !each.registered && (
                    <Button
                      size="small"
                      variant="invisible"
                      onClick={() => apply(addComponent(spec, each.name))}
                      data-deck-component-adopt={each.name}
                    >
                      Write it
                    </Button>
                  )}
                  {!readOnly && each.carriable && (
                    <Button
                      size="small"
                      variant="invisible"
                      onClick={() => apply(carryComponent(spec, each.name))}
                      data-deck-component-carry={each.name}
                    >
                      Carry in the deck
                    </Button>
                  )}
                </Box>
              ))}
              <Text sx={{ fontSize: 0, color: 'fg.muted' }}>
                A component of this application or of one of its plugins is drawn here only: an exported deck names it
                and does not carry it.
              </Text>
            </Box>
          </Notice>
        )}
      </Box>

      {current && currentName ? (
        <Box display="grid" gap={2} minWidth={0} data-deck-component-selected={currentName}>
          <Box display="flex" alignItems="flex-end" gap={2} sx={{ flexWrap: 'wrap' }}>
            <FormControl>
              <FormControl.Label>Name</FormControl.Label>
              <TextInput
                value={nameText}
                readOnly={readOnly}
                onChange={event => setNameText(event.target.value)}
                onBlur={rename}
                onKeyDown={event => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    rename();
                  }
                }}
                sx={{ fontFamily: 'mono' }}
                data-deck-component-name=""
              />
            </FormControl>
            <Box flex={1} minWidth={narrow ? 0 : 200} sx={narrow ? { flexBasis: '100%' } : undefined}>
              <FormControl>
                <FormControl.Label>What it draws</FormControl.Label>
                <TextInput
                  block
                  value={current.description ?? ''}
                  readOnly={readOnly}
                  onChange={event => apply(changeComponent(spec, currentName, { description: event.target.value || null }))}
                  data-deck-component-description=""
                />
              </FormControl>
            </Box>
            {!readOnly && (
              <>
                <Button
                  size="small"
                  leadingVisual={PlusIcon}
                  onClick={() => apply(insertComponentSlide(spec, currentName, slide))}
                  data-deck-component-insert=""
                >
                  Insert on a slide
                </Button>
                <IconButton
                  icon={TrashIcon}
                  aria-label={refusal ?? `Remove ${currentName}`}
                  variant="danger"
                  size="small"
                  onClick={() => apply(removeComponent(spec, currentName))}
                  data-deck-component-remove=""
                />
              </>
            )}
          </Box>
          {problem !== undefined && (
            <Flash variant="danger" data-deck-component-problem="">
              {problem}
            </Flash>
          )}
          <Box display="flex" alignItems="center" gap={2} sx={{ flexWrap: 'wrap' }}>
            <SegmentedControl aria-label="Component pane" size="small">
              <SegmentedControl.Button selected={tab === 'code'} onClick={() => setTab('code')}>
                Code
              </SegmentedControl.Button>
              <SegmentedControl.Button selected={tab === 'preview'} onClick={() => setTab('preview')}>
                Preview
              </SegmentedControl.Button>
              <SegmentedControl.Button selected={tab === 'props'} onClick={() => setTab('props')}>
                Props
              </SegmentedControl.Button>
            </SegmentedControl>
            <Text sx={{ fontSize: 0, color: 'fg.muted' }}>
              {tab === 'code'
                ? `TSX, one default export. It may import: ${COMPONENT_IMPORT_MODULES.join(', ')}.`
                : tab === 'preview'
                  ? 'Drawn as a slide draws it: in a sandboxed frame, with the example props.'
                  : 'Examples of the props it is given, as a slide writes them.'}
            </Text>
          </Box>
          {tab === 'code' ? (
            <CodeEditor
              value={current.code}
              // As typed, empty included: Save is what refuses a component with no code.
              onChange={code => apply(typeComponentCode(spec, currentName, code))}
              language="tsx"
              ariaLabel={`Code of ${currentName} (TSX)`}
              readOnly={readOnly}
            />
          ) : tab === 'props' ? (
            <PropsExamples
              examples={propsExamples(spec, currentName, value => stringifyYaml(value))}
              onShow={onInserted}
              onUse={example =>
                readOnly || JSON.stringify(example.props) === JSON.stringify(current.props ?? {})
                  ? undefined
                  : () => {
                      apply(changeComponent(spec, currentName, { props: example.props }));
                      setTab('preview');
                    }
              }
            />
          ) : (
            <Box display="grid" gap={2}>
              <ComponentPreview spec={spec} name={currentName} code={current.code} props={current.props} narrow={narrow} />
              <FormControl>
                <FormControl.Label>Example props (JSON)</FormControl.Label>
                <Textarea
                  block
                  rows={5}
                  value={exampleText}
                  readOnly={readOnly}
                  spellCheck={false}
                  onChange={event => {
                    const text = event.target.value;
                    setExampleText(text);
                    const read = readPropsText(text);
                    setExampleProblem(read.problem);
                    if (read.problem === undefined) {
                      apply(changeComponent(spec, currentName, { props: read.props }));
                    }
                  }}
                  sx={{ fontFamily: 'mono', fontSize: 1 }}
                  data-deck-component-props=""
                />
                {exampleProblem !== undefined ? (
                  <FormControl.Validation variant="error">{exampleProblem}</FormControl.Validation>
                ) : (
                  <FormControl.Caption>What the preview draws the component with. A slide gives its own.</FormControl.Caption>
                )}
              </FormControl>
            </Box>
          )}
        </Box>
      ) : registered ? (
        <Box display="grid" gap={2} minWidth={0} data-deck-component-registered={registered.name}>
          <Box display="flex" alignItems="center" gap={2} sx={{ flexWrap: 'wrap' }}>
            <CodeIcon size={16} />
            <Text sx={{ fontFamily: 'mono', fontSize: 1, fontWeight: 'semibold' }}>{registered.name}</Text>
            <Label variant="secondary" data-deck-component-provider="">
              {registered.provider ? `provided by ${registered.provider}` : APPLICATION_PROVIDER}
            </Label>
          </Box>
          {registered.description ? <Text sx={{ fontSize: 1, color: 'fg.muted' }}>{registered.description}</Text> : null}
          {!readOnly && (
            <Box display="flex" gap={2} sx={{ flexWrap: 'wrap' }}>
              <Button
                size="small"
                leadingVisual={PlusIcon}
                onClick={() => apply(insertComponentSlide(spec, registered.name, slide))}
                data-deck-component-insert=""
              >
                Insert on a slide
              </Button>
              {registered.code ? (
                <Button
                  size="small"
                  leadingVisual={DownloadIcon}
                  onClick={() => apply(carryComponent(spec, registered.name))}
                  data-deck-component-carry={registered.name}
                >
                  Carry in the deck
                </Button>
              ) : null}
            </Box>
          )}
          <Text sx={{ fontSize: 0, color: 'fg.muted' }} data-deck-component-travels="">
            {registered.code
              ? 'Drawn here by its provider. An exported deck names it and does not carry it, until it is carried in the deck: its code then travels with the deck.'
              : `Drawn here by ${registered.provider ?? 'this application'}, in the page. An exported deck names it and does not carry it: it is drawn where ${registered.provider ?? 'this application'} is.`}
          </Text>
          {problem !== undefined && (
            <Flash variant="danger" data-deck-component-problem="">
              {problem}
            </Flash>
          )}
          <SegmentedControl aria-label="Registered component pane" size="small">
            <SegmentedControl.Button selected={registeredTab === 'preview'} onClick={() => setRegisteredTab('preview')}>
              Preview
            </SegmentedControl.Button>
            <SegmentedControl.Button selected={registeredTab === 'props'} onClick={() => setRegisteredTab('props')}>
              Props
            </SegmentedControl.Button>
          </SegmentedControl>
          {registeredTab === 'preview' ? (
            <RegisteredPreview spec={spec} definition={registered} narrow={narrow} />
          ) : (
            <PropsExamples examples={propsExamples(spec, registered.name, value => stringifyYaml(value))} onShow={onInserted} />
          )}
        </Box>
      ) : (
        <Box />
      )}
    </Box>
  );
};

export default DeckComponentsPanel;
