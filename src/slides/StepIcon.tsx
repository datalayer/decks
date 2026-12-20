/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import type { JSX } from 'react';
import {
  BeakerIcon,
  BriefcaseIcon,
  ChecklistIcon,
  ClockIcon,
  CloudIcon,
  CodeIcon,
  CommentDiscussionIcon,
  CreditCardIcon,
  DatabaseIcon,
  DeviceDesktopIcon,
  DeviceMobileIcon,
  EyeIcon,
  FileDirectoryIcon,
  FileIcon,
  GitBranchIcon,
  GlobeIcon,
  GraphIcon,
  HistoryIcon,
  KeyIcon,
  LawIcon,
  LinkIcon,
  LockIcon,
  OrganizationIcon,
  PackageIcon,
  PeopleIcon,
  PersonIcon,
  PlugIcon,
  RocketIcon,
  SearchIcon,
  ShareIcon,
  ShieldCheckIcon,
  SyncIcon,
  TerminalIcon,
  ToolsIcon,
  WorkflowIcon,
  ZapIcon,
  type Icon,
} from '@primer/octicons-react';

/**
 * The icons a step, a stage or a point may name (`icon`), by their Octicon
 * names. A closed set, as a metric's icon is: a spec says what the step is
 * about, the template says how the mark is drawn.
 */
export const STEP_ICONS: Record<string, Icon> = {
  beaker: BeakerIcon,
  briefcase: BriefcaseIcon,
  checklist: ChecklistIcon,
  clock: ClockIcon,
  cloud: CloudIcon,
  code: CodeIcon,
  'comment-discussion': CommentDiscussionIcon,
  'credit-card': CreditCardIcon,
  database: DatabaseIcon,
  'device-desktop': DeviceDesktopIcon,
  'device-mobile': DeviceMobileIcon,
  eye: EyeIcon,
  'file-directory': FileDirectoryIcon,
  file: FileIcon,
  'git-branch': GitBranchIcon,
  globe: GlobeIcon,
  graph: GraphIcon,
  history: HistoryIcon,
  key: KeyIcon,
  law: LawIcon,
  link: LinkIcon,
  lock: LockIcon,
  organization: OrganizationIcon,
  package: PackageIcon,
  people: PeopleIcon,
  person: PersonIcon,
  plug: PlugIcon,
  rocket: RocketIcon,
  search: SearchIcon,
  share: ShareIcon,
  'shield-check': ShieldCheckIcon,
  sync: SyncIcon,
  terminal: TerminalIcon,
  tools: ToolsIcon,
  workflow: WorkflowIcon,
  zap: ZapIcon,
};

/** The names a spec may give as an `icon`. */
export const STEP_ICON_NAMES: readonly string[] = Object.keys(STEP_ICONS);

/**
 * A step's icon in its round tile: the Octicon of that name, or, for a name
 * that is none (an emoji, a letter), the text itself.
 */
export const StepIcon = ({ name, size = 28 }: { name: string; size?: number }): JSX.Element => {
  const Octicon = STEP_ICONS[name];
  return (
    <span className="dla-step-icon" data-icon={name} aria-hidden="true">
      {Octicon ? <Octicon size={size} /> : name}
    </span>
  );
};
