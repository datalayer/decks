/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import type { JSX } from 'react';
import {
  BeakerIcon,
  BookIcon,
  BriefcaseIcon,
  BroadcastIcon,
  ChecklistIcon,
  ClockIcon,
  CloudIcon,
  CodeIcon,
  CommentDiscussionIcon,
  ContainerIcon,
  CpuIcon,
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
  HeartIcon,
  HistoryIcon,
  HubotIcon,
  KeyIcon,
  LawIcon,
  LightBulbIcon,
  LinkIcon,
  LockIcon,
  MailIcon,
  MegaphoneIcon,
  MilestoneIcon,
  MortarBoardIcon,
  OrganizationIcon,
  PackageIcon,
  PeopleIcon,
  PersonIcon,
  PlugIcon,
  ProjectRoadmapIcon,
  ReportIcon,
  RocketIcon,
  SearchIcon,
  ServerIcon,
  ShareIcon,
  ShieldCheckIcon,
  StackIcon,
  StarIcon,
  SyncIcon,
  TelescopeIcon,
  TerminalIcon,
  ToolsIcon,
  TrophyIcon,
  WorkflowIcon,
  ZapIcon,
  type Icon,
} from '@primer/octicons-react';

/**
 * The icons a step, a stage or a point may name (`icon`), by their Octicon
 * names; a deck names one of them too (`deck.icon`), drawn by `DeckIcon`. A closed set, as a metric's icon is: a spec says what the step is
 * about, the template says how the mark is drawn.
 */
export const STEP_ICONS: Record<string, Icon> = {
  beaker: BeakerIcon,
  book: BookIcon,
  briefcase: BriefcaseIcon,
  broadcast: BroadcastIcon,
  checklist: ChecklistIcon,
  clock: ClockIcon,
  cloud: CloudIcon,
  code: CodeIcon,
  'comment-discussion': CommentDiscussionIcon,
  container: ContainerIcon,
  cpu: CpuIcon,
  'credit-card': CreditCardIcon,
  database: DatabaseIcon,
  'device-desktop': DeviceDesktopIcon,
  'device-mobile': DeviceMobileIcon,
  eye: EyeIcon,
  file: FileIcon,
  'file-directory': FileDirectoryIcon,
  'git-branch': GitBranchIcon,
  globe: GlobeIcon,
  graph: GraphIcon,
  heart: HeartIcon,
  history: HistoryIcon,
  hubot: HubotIcon,
  key: KeyIcon,
  law: LawIcon,
  'light-bulb': LightBulbIcon,
  link: LinkIcon,
  lock: LockIcon,
  mail: MailIcon,
  megaphone: MegaphoneIcon,
  milestone: MilestoneIcon,
  'mortar-board': MortarBoardIcon,
  organization: OrganizationIcon,
  package: PackageIcon,
  people: PeopleIcon,
  person: PersonIcon,
  plug: PlugIcon,
  'project-roadmap': ProjectRoadmapIcon,
  report: ReportIcon,
  rocket: RocketIcon,
  search: SearchIcon,
  server: ServerIcon,
  share: ShareIcon,
  'shield-check': ShieldCheckIcon,
  stack: StackIcon,
  star: StarIcon,
  sync: SyncIcon,
  telescope: TelescopeIcon,
  terminal: TerminalIcon,
  tools: ToolsIcon,
  trophy: TrophyIcon,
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
