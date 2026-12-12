import type { EngineInterface, ModelEffort, ModelForkResult, Register, Timer } from 'claude-code'

import {
  buildPrompt,
  echoesTyped,
  effortOf,
  isAccepted,
  isEdited,
  isRememberable,
  labelOf,
  languageOf,
  parseCandidates,
  parseCommand,
  t,
  waitingLine,
  type Lang,
} from './guess'
import {
  bumpStats,
  frequentPrompt,
  isProjectOff,
  latestPrompts,
  readStats,
  recordPrompt,
  resetStats,
  setProjectOff,
} from './memory'

/** What the completion path carries of the conversation: a fork gets it whole. */
const TAIL_MESSAGES = 24
const MAX_MESSAGE_CHARS = 1500
const MAX_OPENING_CHARS = 600
/** Room for the reply's reasoning as well as its text. */
const GUESS_MAX_TOKENS = 4096

/** Wait before the guess, so the turn's own tail hooks (e.g. a slow Stop) don't race us. */
const GENERATE_DELAY_MS = 200
/**
 * How often, and for how long, to keep trying to put the text in the box when
 * the engine declines (a dialog holds it, or no box is mounted yet). No model
 * call is made on a retry: the text is already there.
 */
const RETRY_MS = 1000
const MAX_RETRIES = 14
/**
 * The guess is shown a piece at a time, so the box shows it arriving rather
 * than all at once: this many steps at most, one every TYPE_MS.
 */
const TYPE_MS = 35
const TYPE_STEPS = 30
const COMMAND = 'next-prompt'

/** The `display` option: `false` shows the guess dim for Tab to take, `true` writes it in as the draft. */
let fills = false
let effort: ModelEffort = 'high'
/** The `waitingText` option as it stands: a text, `auto`, or empty for no row. */
let waitingTextOption = 'auto'
/**
 * The `model` option. A fork always runs on the session's own model and sees
 * the whole conversation from the prompt cache, so unset means that. A named
 * model makes the guess even when the session is on another: then the request
 * is a `$.model.complete` that names it and carries the conversation itself.
 */
let guessModel = ''
/** The person's language, read off their own messages; what the mod says is written in it. */
let lang: Lang = 'en'

/** The main-loop turn whose guess may still be shown. */
let activeTurnId: string | null = null
/** The one timer used for generation and for retrying. */
let timer: Timer | null = null
let retries = 0
/** True while the guess is being made; the row above the prompt box says so. */
let waiting = false
/** In fill mode, the text this mod last wrote into the box; '' once the box holds something else. */
let filled = ''
/** Off for this session alone by `/next-prompt off`. */
let sessionOff = false
/** The candidates offered after the latest turn, until the person submits a prompt. */
let offer: string[] = []
/** True once the row of alternates was dealt with (one taken, or the person started typing). */
let rowDone = false

function cancelTimer(): void {
  timer?.cancel()
  timer = null
}

function invalidate(): void {
  activeTurnId = null
  waiting = false
  retries = 0
  filled = ''
  offer = []
  rowDone = false
  cancelTimer()
}

function redraw($: EngineInterface): void {
  $.ui.invalidate('ui.render')
}

/** Shows or hides the waiting row. */
function setWaiting($: EngineInterface, value: boolean): void {
  waiting = value
  redraw($)
}

/** True when the box holds text of the person's own. */
async function holdsOwnDraft($: EngineInterface): Promise<boolean> {
  const draft = (await $.prompt.read()).text
  return draft.trim() !== '' && !(fills && draft === filled)
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text
}

/** The conversation as plain text, for the path whose request has no transcript of its own. */
async function conversationText($: EngineInterface): Promise<string> {
  const spoken = (await $.session.messages()).filter(message => message.text.trim() !== '')
  const tail = spoken.slice(-TAIL_MESSAGES)
  const opening = spoken.find(message => message.role === 'user')

  const parts = [
    ...(opening !== undefined && !tail.includes(opening)
      ? [`[user, opening request]\n${clip(opening.text, MAX_OPENING_CHARS)}`]
      : []),
    ...tail.map(message => `[${message.role}]\n${clip(message.text, MAX_MESSAGE_CHARS)}`),
  ]
  return parts.join('\n\n')
}

/** Asks the guessing model for candidates over the conversation. */
async function ask(
  $: EngineInterface,
  typedLately: readonly string[],
  offeredLately: readonly string[],
): Promise<ModelForkResult> {
  const prompt = buildPrompt(typedLately, offeredLately)

  if (guessModel === '' || (await $.session.model()) === guessModel) {
    return $.model.fork({ prompt, effort })
  }

  $.ui.log(`next-prompt-suggestion: session is on another model, naming ${guessModel}`, { to: 'debug' })
  return $.model.complete({
    model: guessModel,
    prompt: `${await conversationText($)}\n\n${prompt}`,
    maxTokens: GUESS_MAX_TOKENS,
    effort,
  })
}

/** Counts one model call and what it read and wrote. */
async function countCall($: EngineInterface, reply: ModelForkResult): Promise<void> {
  const usage = 'usage' in reply ? reply.usage : undefined
  await bumpStats($, {
    calls: 1,
    tokensIn: (usage?.input_tokens ?? 0) + (usage?.cache_read_input_tokens ?? 0) + (usage?.cache_creation_input_tokens ?? 0),
    tokensOut: usage?.output_tokens ?? 0,
  })
}

/** Guesses for the turn `turnId` and shows the first candidate; `offeredLately` is a batch to avoid. */
async function generate($: EngineInterface, turnId: string, offeredLately: readonly string[]): Promise<void> {
  try {
    if (activeTurnId !== turnId || waiting) return
    if (sessionOff || (await isProjectOff($, await $.session.root()))) return
    // The person's own text stays.
    if (await holdsOwnDraft($)) return

    if (activeTurnId !== turnId) return
    const root = await $.session.root()
    const userTexts = (await $.session.messages())
      .filter(message => message.role === 'user' && message.text.trim() !== '')
      .map(message => message.text)
    lang = languageOf(userTexts)
    const typedLately = await latestPrompts($, root)

    setWaiting($, true)
    const reply = await ask($, typedLately, offeredLately)

    if (activeTurnId !== turnId) return
    setWaiting($, false)
    await countCall($, reply)
    $.ui.log(
      `next-prompt-suggestion: replied ${reply.isAnswered ? 'answered' : reply.reason}, effort ${
        'effort' in reply ? (reply.effort ?? 'none') : 'none'
      }, ${typedLately.length} remembered prompts in the request`,
      { to: 'debug' },
    )
    if (!reply.isAnswered) return

    let texts = parseCandidates(reply.text).filter(text => !echoesTyped(text, typedLately))
    if (texts.length === 0 && !fills) {
      // The model stayed silent: the prompt this person sends most here is still worth a dim offer.
      const fallback = await frequentPrompt($, root)
      if (fallback !== '') {
        $.ui.log(`next-prompt-suggestion: fallback "${fallback}"`, { to: 'debug' })
        texts = [fallback]
      }
    }

    if (texts.length === 0) {
      await bumpStats($, { silent: 1 })
      $.ui.log(`next-prompt-suggestion: nothing to offer: ${reply.text.slice(0, 120)}`, { to: 'debug' })
      return
    }

    await bumpStats($, { offered: 1 })
    offer = texts
    rowDone = false
    await show($, turnId, texts)
  } catch (error) {
    $.ui.log(`next-prompt-suggestion: generate failed: ${String(error)}`, { to: 'debug' })
    if (activeTurnId === turnId) setWaiting($, false)
  }
}

/**
 * Shows the first candidate in the empty box a piece at a time, dim for Tab
 * (or the right arrow) to take, or written in as the draft when `fills`;
 * never over text of the person's; and keeps trying while the engine says no
 * (the box cannot take it yet). The other candidates wait in the row above.
 */
async function show($: EngineInterface, turnId: string, texts: readonly string[]): Promise<void> {
  if (activeTurnId !== turnId) return

  let own: boolean
  try {
    own = await holdsOwnDraft($)
  } catch {
    // No box to read: nothing to show into.
    return
  }

  if (activeTurnId !== turnId) return
  if (own) {
    // The person has typed something of their own.
    cancelTimer()
    return
  }

  const text = texts[0]
  if (text === undefined) return
  const step = Math.max(1, Math.ceil(text.length / TYPE_STEPS))
  let took = false
  for (let size = step; ; size = Math.min(text.length, size + step)) {
    const part = text.slice(0, size)
    try {
      took = fills
        ? (await $.prompt.fill({ text: part })).isFilled
        : (await $.prompt.suggest({ text: part })).isShown
    } catch (error) {
      $.ui.log(`next-prompt-suggestion: showing failed: ${String(error)}`, { to: 'debug' })
      return
    }

    if (activeTurnId !== turnId) {
      // A newer turn began while the box was being written: its guess is the one to keep.
      if (fills && took && (await $.prompt.read()).text === part) {
        await $.prompt.fill({ text: '' })
      }
      return
    }

    if (!took) break
    if (fills) filled = part
    if (size >= text.length) {
      cancelTimer()
      $.ui.log(`next-prompt-suggestion: ${fills ? 'filled' : 'suggested'} "${text}"`, { to: 'debug' })
      redraw($)
      return
    }
    await $.clock.sleep(TYPE_MS)
  }

  if (retries >= MAX_RETRIES) {
    cancelTimer()
    $.ui.log(`next-prompt-suggestion: box stayed busy, dropped "${text}"`, { to: 'debug' })
    return
  }

  retries += 1
  cancelTimer()
  timer = $.clock.after(RETRY_MS, () => {
    void show($, turnId, texts)
  })
}

/** Puts one of the other candidates into the box as the draft. */
async function takeCandidate($: EngineInterface, text: string): Promise<void> {
  rowDone = true
  redraw($)
  try {
    filled = (await $.prompt.fill({ text })).isFilled ? text : ''
  } catch (error) {
    $.ui.log(`next-prompt-suggestion: taking a candidate failed: ${String(error)}`, { to: 'debug' })
  }
}

/** Asks for other candidates for the same turn. */
async function regenerate($: EngineInterface): Promise<void> {
  if (activeTurnId === null || waiting || sessionOff) return
  await generate($, activeTurnId, offer)
}

/**
 * What a digit typed into the empty box means while the row of other
 * candidates is up: `1` and `2` take one of them, `0` asks for new guesses.
 * `null` when the digit is no choice, and so is text of the person's own.
 */
function choiceFor(key: string): string | null {
  if (!/^[0-9]$/.test(key)) return null
  if (key === '0') return 'again'
  return offer[Number(key)] ?? null
}

/** Tallies what became of the offer and remembers the prompt, when it is the person's own. */
async function noteSubmission($: EngineInterface, text: string): Promise<void> {
  try {
    if (offer.length > 0) {
      if (isAccepted(text, offer)) await bumpStats($, { accepted: 1 })
      else if (isEdited(text, offer)) await bumpStats($, { edited: 1 })
      else await bumpStats($, { ignored: 1 })
    }
    offer = []
    rowDone = true

    if (isRememberable(text)) {
      await recordPrompt($, await $.session.root(), text.trim(), await $.clock.now())
    }
  } catch (error) {
    $.ui.log(`next-prompt-suggestion: noting the submission failed: ${String(error)}`, { to: 'debug' })
  }
}

/** The status line of `/next-prompt`, in the person's language. */
async function status($: EngineInterface): Promise<string> {
  const root = await $.session.root()
  const stats = await readStats($)
  const lines = [
    t(
      lang,
      `显示方式：${fills ? '直接写入输入框' : '灰字，按 Tab 采纳'}（/next-prompt suggest | fill）`,
      `Shows guesses: ${fills ? 'written into the box' : 'dim, Tab takes one'} (/next-prompt suggest | fill)`,
    ),
    t(
      lang,
      `本项目：${(await isProjectOff($, root)) ? '关闭' : '开启'}（/next-prompt project on | off）`,
      `In this project: ${(await isProjectOff($, root)) ? 'off' : 'on'} (/next-prompt project on | off)`,
    ),
    t(
      lang,
      `本次会话：${sessionOff ? '暂停' : '开启'}（/next-prompt on | off）`,
      `This session: ${sessionOff ? 'paused' : 'on'} (/next-prompt on | off)`,
    ),
    t(lang, `预测强度：${effort}（在 /config 中修改）`, `Effort: ${effort} (change it in /config)`),
    t(
      lang,
      `用量：${stats.calls} 次调用，读 ${stats.tokensIn} / 写 ${stats.tokensOut} token`,
      `Usage: ${stats.calls} calls, ${stats.tokensIn} tokens in, ${stats.tokensOut} out`,
    ),
    t(
      lang,
      `命中率：提供 ${stats.offered} 次，原样采纳 ${stats.accepted}，修改后采纳 ${stats.edited}，未采纳 ${stats.ignored}`,
      `Guesses: ${stats.offered} offered, ${stats.accepted} taken as is, ${stats.edited} taken with changes, ${stats.ignored} left`,
    ),
    t(
      lang,
      '其他：/next-prompt again 换一批，/next-prompt stats reset 清零统计',
      'Also: /next-prompt again for new guesses, /next-prompt stats reset to zero the tally',
    ),
  ]
  return lines.join('\n')
}

/** Serves `/next-prompt`. */
async function runCommand($: EngineInterface, args: string): Promise<string> {
  const command = parseCommand(args)
  const root = await $.session.root()

  switch (command.kind) {
    case 'status':
      return status($)
    case 'display': {
      const result = await $.config.set({ key: 'next-prompt-suggestion.display', value: command.value })
      if ('deny' in result) return t(lang, `没有改成：${result.deny}`, `Not changed: ${result.deny}`)
      return t(lang, '已保存，重开会话或等待插件重载后生效。', 'Saved. It applies once the plugin reloads or a new session starts.')
    }
    case 'session':
      sessionOff = !command.on
      if (sessionOff) invalidate()
      return t(lang, `本次会话已${command.on ? '开启' : '暂停'}预测。`, `Guesses are ${command.on ? 'on' : 'paused'} for this session.`)
    case 'project':
      await setProjectOff($, root, !command.on)
      if (!command.on) invalidate()
      return t(
        lang,
        `本项目已${command.on ? '开启' : '关闭'}预测，重开会话仍然有效。`,
        `Guesses are ${command.on ? 'on' : 'off'} in this project, in later sessions too.`,
      )
    case 'again':
      if (activeTurnId === null) {
        return t(lang, '本轮还没有可预测的对话：先完成一轮再试。', 'Nothing to guess from yet in this session: finish a turn first.')
      }
      void regenerate($)
      return t(lang, '正在换一批…', 'Making new guesses…')
    case 'stats':
      return status($)
    case 'reset':
      await resetStats($)
      return t(lang, '统计已清零。', 'The tally is reset.')
    case 'unknown':
      return t(
        lang,
        `不认识的参数：${command.text}。可用：suggest、fill、on、off、project on、project off、again、stats reset。`,
        `Unknown arguments: ${command.text}. Use suggest, fill, on, off, project on, project off, again or stats reset.`,
      )
  }
}

export const register: Register = (on, options) => {
  fills = options.display === 'fill'
  effort = effortOf(options.effort)
  waitingTextOption = typeof options.waitingText === 'string' ? options.waitingText.trim() : ''
  guessModel = typeof options.model === 'string' ? options.model.trim() : ''

  on('session.start', async ($, e, next) => {
    const messages = await $.session.messages()
    lang = languageOf(
      messages.filter(message => message.role === 'user').map(message => message.text),
    )
    await $.command.register({
      name: COMMAND,
      description: t(
        lang,
        '预测下一句输入的插件：显示方式、开关、换一批、用量统计',
        'The next-prompt guesser: how guesses show, on and off, new guesses, usage',
      ),
      argumentHint: '[suggest|fill|on|off|project on|off|again|stats reset]',
    })
    return next(e)
  })

  // A new turn, or a cleared session, makes any pending guess stale.
  on('turn.start', (_$, e, next) => {
    if (e.agentId === undefined) invalidate()
    return next(e)
  })

  on('session.end', (_$, e, next) => {
    if (e.reason === 'clear') invalidate()
    return next(e)
  })

  // What the person submits tells what became of the offer, and is remembered for their wording.
  on('prompt.submit', async ($, e, next) => {
    if (e.command === undefined && e.isMeta !== true) await noteSubmission($, e.text)
    return next(e)
  })

  // Once the person types, the row of alternates has had its chance.
  // A key the person types ends the row's chance, unless it is a digit that chooses from it.
  on('prompt.edit', ($, e, next) => {
    const choice = rowDone || e.text.trim() !== '' ? null : choiceFor(e.inputText)
    if (choice !== null) {
      void (choice === 'again' ? regenerate($) : takeCandidate($, choice))
      // The key is consumed: it chose, and is not text of its own.
      return { text: e.text, cursor: e.cursor }
    }

    if (!rowDone) {
      rowDone = true
      redraw($)
    }
    return next(e)
  })

  // The rows above the prompt box: the waiting one, then the one holding the other candidates.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (activeTurnId === null || e.props.hasSurvey || e.props.isCollapsed) return next(e)

    const { Box, Text, Button } = $.ui.resolve(e)

    if (waiting) {
      const line = waitingLine(waitingTextOption, lang)
      if (line === '') return next(e)
      // Read the rest first, so a plugin loaded below (e.g. ark-cost's row) draws too.
      const rest = await next(e)
      const row = h(Box, null, h(Text, { dimColor: true }, line))
      if (row === null || typeof row !== 'object') return rest
      const composed = h(Box, { flexDirection: 'column' }, rest, row)
      return composed !== null && typeof composed === 'object' ? composed : row
    }

    if (fills || rowDone || offer.length === 0) return next(e)
    const children: unknown[] = []
    for (const [index, text] of offer.slice(1).entries()) {
      children.push(
        h(Button, {
          key: `candidate-${index}`,
          label: labelOf(text),
          hotkey: String(index + 1),
          plain: true,
          dimColor: true,
          onPress: () => void takeCandidate($, text),
        }),
      )
    }
    children.push(
      h(Button, {
        key: 'again',
        label: t(lang, '换一批', 'new guesses'),
        hotkey: '0',
        plain: true,
        dimColor: true,
        onPress: () => void regenerate($),
      }),
    )
    // Read the rest first, so a plugin loaded below (e.g. ark-cost's row) draws too.
    const rest = await next(e)
    const row = h(Box, { flexDirection: 'row', gap: 2 }, ...children)
    if (row === null || typeof row !== 'object') return rest
    const composed = h(Box, { flexDirection: 'column' }, rest, row)
    return composed !== null && typeof composed === 'object' ? composed : row
  })

  on('turn.complete', ($, e, next) => {
    // Only the main loop's own answer: subagent turns and interruptions get no guess.
    if (e.agentId === undefined && e.reason === 'answer') {
      invalidate()
      activeTurnId = e.turnId

      const turnId = e.turnId
      timer = $.clock.after(GENERATE_DELAY_MS, () => {
        void generate($, turnId, [])
      })
    }

    return next(e)
  })

  on('command.run', { command: COMMAND }, async ($, e, next) => {
    return { text: await runCommand($, e.args) }
  })
}
