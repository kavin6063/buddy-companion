// Every icon the app uses, by meaning. Pages import from here, so changing an icon is a one-line edit.
import {
  Code, AlarmClock, AlarmClockOff, BatteryLow, Sunrise, Headphones, CloudSun, SmilePlus, SpellCheck, Archive, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Bell, BellOff, Blocks, Bot, Brain, CalendarClock, CalendarDays, Check,
  ChevronDown, ChevronRight, ChevronUp, Copy, Database, Dices, Droplet, Eraser, FlaskConical, Flame, Footprints, Hand, House, Info, Keyboard,
  LayoutDashboard, Lightbulb, ListChecks, MessageCircle, Minus, Music, MessageSquare, Mic, Moon, NotebookPen, OctagonX, Palette, PartyPopper, Pause,
  Pencil, PanelLeftClose, PanelLeftOpen, Play, Plus, Repeat, Repeat2, RotateCcw, RotateCw, Crosshair, ScrollText, Search, SendHorizontal, Settings, Shield, SlidersHorizontal, Sparkles,
  Sprout, Square, Star, Target, Trash2, TriangleAlert, Undo2, Volume2, VolumeX, Webhook, Workflow, Wrench, X, Zap,
  type LucideIcon,
} from "lucide-react";

export type { LucideIcon };

export const I = {
  // actions
  check: Check, plus: Plus, edit: Pencil, close: X, delete: Trash2, clear: Eraser, undo: Undo2, archive: Archive, search: Search,
  play: Play, pause: Pause, stop: Square, send: SendHorizontal, reset: RotateCcw, rotateLeft: RotateCcw, rotateRight: RotateCw, center: Crosshair, up: ArrowUp, down: ArrowDown, left: ArrowLeft, arrowRight: ArrowRight, minus: Minus,
  // status / hints
  warning: TriangleAlert, error: OctagonX, info: Info, tip: Lightbulb, sparkles: Sparkles, party: PartyPopper, star: Star,
  panelClose: PanelLeftClose, panelOpen: PanelLeftOpen,
  chevronRight: ChevronRight, chevronUp: ChevronUp, chevronDown: ChevronDown, options: SlidersHorizontal,
  // tasks and reminders
  due: CalendarClock, date: CalendarDays, bell: Bell, bellOff: BellOff, alarm: AlarmClock, snooze: AlarmClockOff, sleep: Moon,
  repeat: Repeat, recurring: Repeat2, water: Droplet, streak: Flame, focus: Target, habit: Sprout,
  // voice and chat
  mic: Mic, volumeOn: Volume2, volumeOff: VolumeX, reply: MessageCircle, bubble: MessageSquare, dashboard: LayoutDashboard,
  approval: Hand, auto: Zap, grammar: SpellCheck, copy: Copy,
  // recipes
  builder: Blocks, test: FlaskConical, runLog: ScrollText,
} satisfies Record<string, LucideIcon>;

/** How the buddy announces a reminder. */
export const ALERT_ICONS = { swing: Webhook, walk: Footprints, random: Dices, bubble: MessageSquare } satisfies Record<string, LucideIcon>;

export const NAV_ICONS = { home: House, tasks: ListChecks, habits: Sprout, mood: SmilePlus, recipes: Workflow, developer: Code, settings: Settings, tools: Wrench, local: Shield } satisfies Record<string, LucideIcon>;

export const SECTION_ICONS = {
  "set-buddy": Bot, "set-look": Palette, "set-ai": Brain, "set-voice": Mic, "set-sounds": Music, "set-shortcuts": Keyboard,
  "set-memory": NotebookPen, "set-data": Database,
  "set-talk": MessageCircle, "set-dnd": Moon, "set-briefing": Sunrise, "set-battery": BatteryLow,
  "set-audio": Headphones, "set-weather": CloudSun, "set-mood": SmilePlus,
} satisfies Record<string, LucideIcon>;
