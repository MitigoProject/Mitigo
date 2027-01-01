// One place for the app's line icons. Lucide ships a tiny 24px stroke set and
// is already a dependency (the shadcn components use it), so the app pages
// draw from the same family instead of emoji or bare glyphs. Every icon is
// decorative: the button or link beside it carries the label.
import React from "react";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bell,
  BellRing,
  BookOpen,
  Boxes,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Compass,
  Copy,
  Download,
  Eye,
  FileText,
  FolderKanban,
  FolderOpen,
  Globe,
  GraduationCap,
  HardDrive,
  History,
  Inbox,
  Info,
  KeyRound,
  LayoutDashboard,
  Link2,
  ListChecks,
  Lock,
  LogOut,
  Moon,
  Sun,
  Map,
  Menu,
  Palette,
  PanelLeft,
  Plug,
  Plus,
  Radar,
  Rocket,
  ScrollText,
  Search,
  Server,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  TriangleAlert,
  Upload,
  User,
  UserRound,
  Users,
  Webhook,
  Workflow,
  X,
} from "lucide-react";

const ICONS = {
  dashboard: LayoutDashboard,
  reports: FileText,
  projects: FolderKanban,
  assets: Boxes,
  analytics: BarChart3,
  members: Users,
  notifications: Bell,
  inbox: Inbox,
  audit: ScrollText,
  scroll: ScrollText,
  settings: Settings,
  profile: UserRound,
  explore: Compass,
  "api-center": Server,
  docs: BookOpen,
  guide: GraduationCap,
  search: Search,
  login: Lock,
  landing: Rocket,
  storage: HardDrive,
  cloud: Cloud,
  upload: Upload,
  link: Link2,
  keys: KeyRound,
  fingerprint: ShieldCheck,
  history: History,
  shield: Shield,
  palette: Palette,
  building: Building2,
  webhook: Webhook,
  terminal: Terminal,
  plug: Plug,
  map: Map,
  radar: Radar,
  sparkles: Sparkles,
  check: Check,
  plus: Plus,
  menu: Menu,
  panel: PanelLeft,
  close: X,
  copy: Copy,
  download: Download,
  eye: Eye,
  lock: Lock,
  logout: LogOut,
  trash: Trash2,
  warn: TriangleAlert,
  info: Info,
  activity: Activity,
  bell: BellRing,
  globe: Globe,
  workflow: Workflow,
  list: ListChecks,
  chevronDown: ChevronDown,
  chevronRight: ChevronRight,
  arrowRight: ArrowRight,
  arrowLeft: ArrowLeft,
  moon: Moon,
  sun: Sun,
  folder: FolderOpen,
  user: User,
  users: Users,
  // Route names that are not their own nav item map onto the closest icon so
  // every page heading has one from Head() without listing them all.
  report: FileText,
  overview: FolderKanban,
  rules: Settings,
  "project-settings": Settings,
  editor: FileText,
  kanban: BarChart3,
  graph: Activity,
  timeline: History,
  share: Link2,
  terms: ScrollText,
  privacy: Lock,
  status: Activity,
  onboarding: Rocket,
};

/**
 * A decorative line icon, sized with `size` (default 16) and inheriting the
 * surrounding text colour. Unknown names render nothing instead of throwing.
 */
export function Icon({ name, size = 16, strokeWidth = 1.75, className = "", ...rest }) {
  const C = ICONS[name];
  if (!C) return null;
  return (
    <C
      size={size}
      strokeWidth={strokeWidth}
      className={"ic " + className}
      aria-hidden="true"
      focusable="false"
      {...rest}
    />
  );
}

export default Icon;
