import type { EngineInterface, ModelEffort, ModelForkResult, Register, Timer } from 'claude-code'

const SUGGESTION_EFFORT: ModelEffort = 'high'

/** What the completion path carries of the conversation: a fork gets it whole. */
const TAIL_MESSAGES = 24
const MAX_MESSAGE_CHARS = 1500
const MAX_OPENING_CHARS = 600
/** Room for the reply's reasoning as well as its text. */
const SUGGESTION_MAX_TOKENS = 4096

/**
 * The prompt the built-in suggestion service uses, with one change: silence
 * is a fixed word. The model sees the conversation; this message asks only
 * for the next user turn.
 */
const SUGGESTION_PROMPT = `[SUGGESTION MODE: Suggest what the user might naturally type next into Claude Code.]

FIRST: Look at the user's recent messages and original request.

Your job is to predict what THEY would type - not what you think they should do.

THE TEST: Would they think "I was just about to type that"?

EXAMPLES:
User asked "fix the bug and run tests", bug is fixed → "run the tests"
After code written → "try it out"
Claude offers options → suggest the one the user would likely pick, based on conversation
Claude asks to continue → "yes" or "go ahead"
Task complete, obvious follow-up → "commit this" or "push it"
After error or misunderstanding → silence (let them assess/correct)

Be specific: "run the tests" beats "continue".

NEVER SUGGEST:
- Evaluative ("looks good", "thanks")
- Questions ("what about...?")
- Claude-voice ("Let me...", "I'll...", "Here's...")
- New ideas they didn't ask about
- Multiple sentences

Stay silent if the next step isn't obvious from what the user said.

Stay silent if a suggestion could be unsafe or inappropriate — including any sensitive topic (security incidents, credentials, harm, private data). Even when the user is doing legitimate security or cybersecurity work, do not predict potentially unsafe actions.

Format: 2-12 words, match the user's style.

Reply with ONLY the suggestion, no quotes or explanation. To stay silent, reply with only the word SILENT. Never say that there is no suggestion in any other words.`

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
/** Shown dim in the row above the prompt box while the guess is being made. */
/** The format asked for is 2-12 words; anything longer is the model explaining itself. */
const MAX_SUGGESTION_CHARS = 60
/** The draft is sent as typed: a leading marker would run a command or a bash line instead of a prompt. */
const REJECT_COMMAND = /^[!/[@#$>]/
/** A clause joiner: a suggestion is one phrase, not a sentence that accounts for itself. */
const REJECT_CLAUSE = /——|—|;|；/
/** "无需补充，两步已完成": silence described in other words than SILENT. */
const REJECT_EXPLANATION =
  /(无需|不需要|不必|暂无|没有|无).{0,6}(建议|下一步|补充|操作|输入)|(任务|步骤|工作).{0,4}(已经)?完成|no (obvious|further|next)|nothing (to|left|else)|task (is )?complete/i

const REJECT_EXACT = /^(silent|stay silent|nothing|no suggestion|none|n\/a|(保持)?沉默|无建议|没有建议|没有|不用了?|无)[.!。！?？]*$/i
const REJECT_EVALUATIVE = /^(thanks|thank you|looks good|looks great|great|nice|perfect|awesome|谢谢|不错|太好了|好棒)[.!。！]*$/i
const REJECT_ASSISTANT_VOICE = /^(let me|let's|i'll|i will|i can|i'm going to|here's|here is|we'll|we can|我来|我会|我先|让我|这是|我这就)/i
const QUESTION_MARK = /[?？]/

/** The main-loop turn whose suggestion is still allowed to show. */
let activeTurnId: string | null = null
/** The one timer used for generation and for retrying the propose. */
let timer: Timer | null = null
let retries = 0
/** True while the guess is being made; the row above the prompt box draws from it. */
let waiting = false
/** The `waitingText` option: the dim row shown while the guess is being made. */
let waitingText = ''
/**
 * The `model` option. A fork always runs on the session's own model and sees
 * the whole conversation from the prompt cache, so unset means that. A named
 * model runs the guess even when the session is on another: then the request
 * is a `$.model.complete` that names it and carries the conversation itself.
 */
let guessModel = ''
/** The `display` option: `false` shows the guess dim for Tab to take, `true` writes it in as the draft. */
let fills = false
/** In fill mode, the text this mod last wrote into the box; '' once the box holds something else. */
let filled = ''

function cancelTimer(): void {
  timer?.cancel()
  timer = null
}

function invalidate(): void {
  activeTurnId = null
  retries = 0
  filled = ''
  cancelTimer()
}

/** Shows or hides the waiting row. */
function setWaiting($: EngineInterface, value: boolean): void {
  waiting = value
  $.ui.invalidate('ui.render')
}

/**
 * Turns the model's reply into something worth offering as the person's next
 * prompt, or `null` when the reply is not a usable, user-voiced one.
 */
function cleanSuggestion(raw: string): string | null {
  const firstLine = raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line => line.trim())
    .find(line => line.length > 0)

  if (firstLine === undefined) return null

  const text = firstLine
    .replace(/^```[a-z]*\s*/i, '')
    .replace(/```$/i, '')
    .trim()
    .replace(/^[-*•]\s+/, '')
    .replace(/^(suggestion|next prompt|建议|下一句)\s*[:：]\s*/i, '')
    .replace(/^["“”'‘’「」『』`]+/, '')
    .replace(/["“”'‘’「」『』`]+$/, '')
    .replace(/\*\*/g, '')
    .trim()
    // "（保持沉默）": the reply is a silence marker in brackets, not a prompt.
    .replace(/^[(（【\[]\s*(.*?)\s*[)）】\]]\s*([.!。！]*)$/, '$1$2')
    .replace(/^["“”'‘’]+|["“”'‘’]+$/g, '')
    .trim()

  if (text.length < 2 || text.length > MAX_SUGGESTION_CHARS) return null
  if (REJECT_EXACT.test(text)) return null
  if (REJECT_EVALUATIVE.test(text)) return null
  if (REJECT_ASSISTANT_VOICE.test(text)) return null
  if (QUESTION_MARK.test(text)) return null
  if (REJECT_COMMAND.test(text)) return null
  if (REJECT_CLAUSE.test(text)) return null
  if (REJECT_EXPLANATION.test(text)) return null
  if (/[:：]$/.test(text)) return null

  // At most one sentence mark, and only at the end: a suggestion is one phrase.
  const marks = text.match(/[.!。！]/g) ?? []
  if (marks.length > 1) return null
  if (marks.length === 1 && !/[.!。！]$/.test(text)) return null

  return text
}

/** True when the box holds text of the person's own. */
async function holdsOwnDraft($: EngineInterface): Promise<boolean> {
  const draft = (await $.prompt.read()).text
  return draft.trim() !== '' && !(fills && draft === filled)
}

/**
 * Shows `text` in the empty box a piece at a time, dim for Tab (or the right
 * arrow) to take, or written in as the draft when `fills`; never over text of
 * the person's; and keeps trying while the engine says no (the box cannot take
 * it yet).
 */
async function propose($: EngineInterface, turnId: string, text: string): Promise<void> {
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
    void propose($, turnId, text)
  })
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

/** Asks the guessing model for one guess over the conversation. */
async function ask($: EngineInterface): Promise<ModelForkResult> {
  if (guessModel === '' || (await $.session.model()) === guessModel) {
    return $.model.fork({ prompt: SUGGESTION_PROMPT, effort: SUGGESTION_EFFORT })
  }

  $.ui.log(`next-prompt-suggestion: session is on another model, naming ${guessModel}`, {
    to: 'debug',
  })
  return $.model.complete({
    model: guessModel,
    prompt: `${await conversationText($)}\n\n${SUGGESTION_PROMPT}`,
    maxTokens: SUGGESTION_MAX_TOKENS,
    effort: SUGGESTION_EFFORT,
  })
}

/** Gets one guess for the session's context, then shows it in the box. */
async function generate($: EngineInterface, turnId: string): Promise<void> {
  try {
    if (activeTurnId !== turnId) return
    // The person's own text stays.
    if (await holdsOwnDraft($)) return

    if (activeTurnId !== turnId) return
    setWaiting($, true)
    const reply = await ask($)

    if (activeTurnId !== turnId) return
    setWaiting($, false)
    if (!reply.isAnswered) {
      $.ui.log(`next-prompt-suggestion: no reply (${reply.reason})`, { to: 'debug' })
      return
    }
    $.ui.log(`next-prompt-suggestion: replied at effort ${reply.effort ?? 'none'}`, { to: 'debug' })

    const text = cleanSuggestion(reply.text)
    if (text === null) {
      $.ui.log(`next-prompt-suggestion: dropped: ${reply.text.slice(0, 120)}`, { to: 'debug' })
      return
    }

    await propose($, turnId, text)
  } catch (error) {
    $.ui.log(`next-prompt-suggestion: generate failed: ${String(error)}`, { to: 'debug' })
    if (activeTurnId === turnId) setWaiting($, false)
  }
}

export const register: Register = (on, options) => {
  fills = options.display === 'fill'
  waitingText = typeof options.waitingText === 'string' ? options.waitingText.trim() : ''
  guessModel = typeof options.model === 'string' ? options.model.trim() : ''

  // A new turn, or a cleared session, makes any pending guess stale.
  on('turn.start', (_$, e, next) => {
    if (e.agentId === undefined) invalidate()
    return next(e)
  })

  on('session.end', (_$, e, next) => {
    if (e.reason === 'clear') invalidate()
    return next(e)
  })

  // The waiting row: only while this mod's turn is still current and its guess is being made.
  on('ui.render', { component: 'AbovePrompt' }, ($, e, next) => {
    if (!waiting || activeTurnId === null || waitingText === '' || e.props.hasSurvey || e.props.isCollapsed) {
      return next(e)
    }

    const { Box, Text } = $.ui.resolve(e)
    const row = h(Box, null, h(Text, { dimColor: true }, waitingText))
    return row !== null && typeof row === 'object' ? row : next(e)
  })

  on('turn.complete', ($, e, next) => {
    // Only the main loop's own answer: subagent turns and interruptions get no guess.
    if (e.agentId === undefined && e.reason === 'answer') {
      activeTurnId = e.turnId
      retries = 0
      cancelTimer()

      const turnId = e.turnId
      timer = $.clock.after(GENERATE_DELAY_MS, () => {
        void generate($, turnId)
      })
    }

    return next(e)
  })
}
