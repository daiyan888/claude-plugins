import type { EngineInterface } from 'claude-code'

/**
 * What the plugin remembers between sessions, in its own store: the person's
 * latest prompts in each project, which projects it is off in, and its tally.
 * All of it stays on this machine.
 */

/** The part of `$` these functions need: this plugin's own store. */
export type Store = Pick<EngineInterface, 'store'>

export type Stats = {
  /** Model calls made for a guess. */
  calls: number
  /** Tokens read (cache reads and writes included) and written by those calls. */
  tokensIn: number
  tokensOut: number
  /** Calls whose reply offered nothing. */
  silent: number
  /** Turns after which at least one candidate was offered. */
  offered: number
  /** Offers taken as they were, taken with changes, and left for another prompt. */
  accepted: number
  edited: number
  ignored: number
}

const EMPTY_STATS: Stats = { calls: 0, tokensIn: 0, tokensOut: 0, silent: 0, offered: 0, accepted: 0, edited: 0, ignored: 0 }
const STATS_KEY = 'stats'
/** How many prompts are kept for one project, and how many the model is shown. */
const HISTORY_SIZE = 40
const HISTORY_SHOWN = 8
const HISTORY_KEY = 'history'
const PROJECT_OFF_KEY = 'projectOff'

export type HistoryEntry = { text: string; count: number; at: number }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export async function readStats($: Store): Promise<Stats> {
  const value = await $.store.get(STATS_KEY)
  if (!isRecord(value)) return { ...EMPTY_STATS }

  const stats = { ...EMPTY_STATS }
  for (const key of Object.keys(EMPTY_STATS) as (keyof Stats)[]) {
    const count = value[key]
    if (typeof count === 'number' && Number.isFinite(count)) stats[key] = count
  }
  return stats
}

export async function bumpStats($: Store, change: Partial<Stats>): Promise<void> {
  const stats = await readStats($)
  for (const key of Object.keys(change) as (keyof Stats)[]) {
    stats[key] += change[key] ?? 0
  }
  await $.store.set(STATS_KEY, stats)
}

export async function resetStats($: Store): Promise<void> {
  await $.store.set(STATS_KEY, { ...EMPTY_STATS })
}

function historyKey(root: string): string {
  return `${HISTORY_KEY}:${root}`
}

async function readHistory($: Store, root: string): Promise<HistoryEntry[]> {
  const value = await $.store.get(historyKey(root))
  if (!Array.isArray(value)) return []

  return value
    .filter(
      (entry): entry is HistoryEntry =>
        isRecord(entry) && typeof entry.text === 'string' && typeof entry.count === 'number',
    )
    .map(entry => ({ text: entry.text, count: entry.count, at: typeof entry.at === 'number' ? entry.at : 0 }))
}

/** Remembers a prompt the person sent: one count more if it was sent before. */
export async function recordPrompt($: Store, root: string, text: string, now: number): Promise<void> {
  const history = await readHistory($, root)
  const known = history.find(entry => entry.text === text)
  if (known !== undefined) {
    known.count += 1
    known.at = now
  } else {
    history.push({ text, count: 1, at: now })
  }

  const kept = history.slice(-HISTORY_SIZE)
  await $.store.set(historyKey(root), kept)
}

/** The person's latest prompts in a project, latest first, each once. */
export async function latestPrompts($: Store, root: string): Promise<string[]> {
  const history = await readHistory($, root)
  return history
    .slice()
    .sort((a, b) => b.at - a.at)
    .slice(0, HISTORY_SHOWN)
    .map(entry => entry.text)
}

/** The prompt the person sends most in a project, among their latest ones; '' when there is none. */
export async function frequentPrompt($: Store, root: string): Promise<string> {
  const history = await readHistory($, root)
  const latest = history.slice().sort((a, b) => b.at - a.at).slice(0, HISTORY_SHOWN)
  const top = latest.slice().sort((a, b) => b.count - a.count)[0]
  return top !== undefined && top.count >= 2 ? top.text : ''
}

export async function isProjectOff($: Store, root: string): Promise<boolean> {
  const value = await $.store.get(PROJECT_OFF_KEY)
  return isRecord(value) && value[root] === true
}

export async function setProjectOff($: Store, root: string, off: boolean): Promise<void> {
  const value = await $.store.get(PROJECT_OFF_KEY)
  const offs: Record<string, boolean> = {}
  if (isRecord(value)) {
    for (const [key, flag] of Object.entries(value)) {
      if (flag === true) offs[key] = true
    }
  }

  if (off) offs[root] = true
  else delete offs[root]
  await $.store.set(PROJECT_OFF_KEY, offs)
}
