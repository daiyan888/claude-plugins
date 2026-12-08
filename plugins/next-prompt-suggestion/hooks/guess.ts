import type { ModelEffort } from 'claude-code'

/**
 * The prompt the built-in suggestion service uses, with two changes: silence
 * is a fixed word, and the model may offer more than one guess. The model
 * sees the conversation; this message asks only for the next user turn.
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
- More than two short steps

Stay silent if the next step isn't obvious from what the user said.

Stay silent if a suggestion could be unsafe or inappropriate — including any sensitive topic (security incidents, credentials, harm, private data). Even when the user is doing legitimate security or cybersecurity work, do not predict potentially unsafe actions.

Format: 2-12 words, match the user's style. When the user's plan has two steps, one line may name both.

Reply with up to 3 candidates, the most likely first, one per line, no quotes or explanation. To stay silent, reply with only the word SILENT. Never say that there is no suggestion in any other words.`

export const MAX_CANDIDATES = 3
/** The format asked for is 2-12 words, or two short steps; anything longer is the model explaining itself. */
const MAX_SUGGESTION_CHARS = 120
/** What goes in the row above the prompt box: a candidate is cut to this and the whole text is still what a press writes. */
const MAX_LABEL_CHARS = 48

/** The draft is sent as typed: a leading marker would run a command or a bash line instead of a prompt. */
const REJECT_COMMAND = /^[!/[@#$>]/
/** "无需补充，两步已完成": silence described in other words than SILENT. */
const REJECT_EXPLANATION =
  /(无需|不需要|不必|暂无|没有|无).{0,6}(建议|下一步|补充|操作|输入)|(任务|步骤|工作).{0,4}(已经)?完成|no (obvious|further|next)|nothing (to|left|else)|task (is )?complete/i
const REJECT_SILENT = /^(silent|stay silent|nothing|no suggestion|none|n\/a|(保持)?沉默|无建议|没有建议|没有|不用了?)[.!。！?？]*$/i
const REJECT_EVALUATIVE = /^(thanks|thank you|looks good|looks great|great|nice|perfect|awesome|谢谢|不错|太好了|好棒)[.!。！]*$/i
const REJECT_ASSISTANT_VOICE = /^(let me|let's|i'll|i will|i can|i'm going to|here's|here is|we'll|we can|我来|我会|我先|让我|这是|我这就)/i

export type Lang = 'zh' | 'en'

/** The effort the guess runs at, as the `effort` option names it. */
export function effortOf(value: unknown): ModelEffort {
  return value === 'low' || value === 'medium' ? value : 'high'
}

/**
 * The prompt for one guess: the suggestion prompt, then what the person
 * typed lately in this project (their wording, not lines to copy), then
 * what was offered already and not taken.
 */
export function buildPrompt(typedLately: readonly string[], offeredLately: readonly string[]): string {
  const parts = [SUGGESTION_PROMPT]

  if (typedLately.length > 0) {
    parts.push(
      `This person typed the following lately in this project. It shows their wording and what they work on: match the style. Do not offer one of them just because it is listed: a prompt they already sent is rarely what they send again, so offer one only when what happens next plainly calls for it.\n${typedLately
        .map(text => `- ${text.replace(/\s+/g, ' ').slice(0, MAX_SUGGESTION_CHARS)}`)
        .join('\n')}`,
    )
  }

  if (offeredLately.length > 0) {
    parts.push(
      `These were offered just now and not taken. Offer different ones.\n${offeredLately
        .map(text => `- ${text.replace(/\s+/g, ' ').slice(0, MAX_SUGGESTION_CHARS)}`)
        .join('\n')}`,
    )
  }

  return parts.join('\n\n')
}

/**
 * Turns one line of the model's reply into something worth offering as the
 * person's next prompt, or `null` when it is not a usable, user-voiced one.
 */
export function cleanCandidate(raw: string): string | null {
  const text = raw
    .trim()
    .replace(/^```[a-z]*\s*/i, '')
    .replace(/```$/i, '')
    .trim()
    .replace(/^\d+[.)]\s*/, '')
    .replace(/^[-*•]\s+/, '')
    .replace(/^(suggestion|next prompt|候选|建议|下一句)\s*[:：]\s*/i, '')
    .replace(/^["“”'‘’「」『』`]+/, '')
    .replace(/["“”'‘’「」『』`]+$/, '')
    .replace(/\*\*/g, '')
    .trim()
    // "（保持沉默）": the reply is a silence marker in brackets, not a prompt.
    .replace(/^[(（【\[]\s*(.*?)\s*[)）】\]]\s*([.!。！]*)$/, '$1$2')
    .replace(/^["“”'‘’]+|["“”'‘’]+$/g, '')
    .trim()

  if (text.length < 2 || text.length > MAX_SUGGESTION_CHARS) return null
  if (REJECT_SILENT.test(text)) return null
  if (REJECT_EVALUATIVE.test(text)) return null
  if (REJECT_ASSISTANT_VOICE.test(text)) return null
  if (REJECT_COMMAND.test(text)) return null
  if (/[?？]/.test(text)) return null
  if (REJECT_EXPLANATION.test(text)) return null
  if (/[:：]$/.test(text)) return null

  // Sentence marks only where a step ends, two steps at most, and no step left empty.
  const steps = text.split(/[.!。！]+/)
  if (steps[steps.length - 1]?.trim() === '') steps.pop()
  if (steps.length > 2) return null
  if (steps.some(step => step.trim().length < 2)) return null

  return text
}

/** The candidates in the model's reply, cleaned, in its order, each once. */
export function parseCandidates(reply: string): string[] {
  const seen = new Set<string>()
  const found: string[] = []

  for (const line of reply.split(/\r?\n/)) {
    const text = cleanCandidate(line)
    if (text === null || seen.has(text)) continue
    seen.add(text)
    found.push(text)
    if (found.length >= MAX_CANDIDATES) break
  }

  return found
}

/** How long a remembered prompt has to be for the model to be taken as echoing the list when it offers that prompt again. */
const ECHO_MIN_CHARS = 12

/**
 * Whether a candidate is one of the remembered prompts word for word. Those
 * are shown to the model for its wording, and a long one coming back is the
 * model echoing the list; a short one ("继续", "run the tests") is a prompt
 * people do send again.
 */
export function echoesTyped(text: string, typedLately: readonly string[]): boolean {
  return text.length > ECHO_MIN_CHARS && typedLately.includes(text)
}

/** What a candidate is called in the row above the prompt box. */
export function labelOf(text: string): string {
  return text.length > MAX_LABEL_CHARS ? `${text.slice(0, MAX_LABEL_CHARS)}…` : text
}

/** Whether a submitted prompt is a candidate as it was offered. */
export function isAccepted(text: string, candidates: readonly string[]): boolean {
  const submitted = text.trim()
  return candidates.some(candidate => candidate === submitted)
}

/** Whether a submitted prompt is a candidate with the person's changes. */
export function isEdited(text: string, candidates: readonly string[]): boolean {
  const submitted = text.trim()
  return candidates.some(candidate => {
    const shared = Math.min(submitted.length, candidate.length)
    let prefix = 0
    while (prefix < shared && submitted[prefix] === candidate[prefix]) prefix += 1
    return prefix >= 6 || submitted.includes(candidate)
  })
}

const CJK = /[㐀-鿿豈-﫿]/g
const LETTERS = /[A-Za-z]/g

/** The language the person writes in, read off their own latest messages. */
export function languageOf(userTexts: readonly string[]): Lang {
  const sample = userTexts.slice(-6).join('')
  const cjk = (sample.match(CJK) ?? []).length
  const latin = (sample.match(LETTERS) ?? []).length
  if (cjk === 0) return 'en'
  return cjk / (cjk + latin) >= 0.2 ? 'zh' : 'en'
}

/** One string in the person's language. */
export function t(lang: Lang, zh: string, en: string): string {
  return lang === 'zh' ? zh : en
}

/**
 * The row shown while a guess is being made: the `waitingText` option as it
 * stands, for `auto` in the person's language, or none when it is empty.
 */
export function waitingLine(option: string, lang: Lang): string {
  if (option === '') return ''
  if (option !== 'auto') return option
  return t(lang, '正在预测你的下一句…', 'Predicting your next prompt…')
}

/** Whether a submitted prompt says something about the person, so is worth remembering. */
export function isRememberable(text: string): boolean {
  const trimmed = text.trim()
  return trimmed.length >= 2 && trimmed.length <= MAX_SUGGESTION_CHARS && !trimmed.startsWith('/')
}

export type Command =
  | { kind: 'status' }
  | { kind: 'display'; value: 'suggest' | 'fill' }
  | { kind: 'session'; on: boolean }
  | { kind: 'project'; on: boolean }
  | { kind: 'again' }
  | { kind: 'stats' }
  | { kind: 'reset' }
  | { kind: 'unknown'; text: string }

/** What `/next-prompt <args>` asks for. */
export function parseCommand(args: string): Command {
  const words = args.trim().toLowerCase().split(/\s+/).filter(word => word !== '')

  if (words.length === 0) return { kind: 'status' }
  const [first, second] = words

  if (words.length === 1) {
    if (first === 'suggest' || first === 'fill') return { kind: 'display', value: first }
    if (first === 'off') return { kind: 'session', on: false }
    if (first === 'on') return { kind: 'session', on: true }
    if (first === 'again') return { kind: 'again' }
    if (first === 'stats') return { kind: 'stats' }
  }
  if (words.length === 2 && first === 'stats' && second === 'reset') return { kind: 'reset' }
  if (words.length === 2 && first === 'project' && (second === 'off' || second === 'on')) {
    return { kind: 'project', on: second === 'on' }
  }

  return { kind: 'unknown', text: args.trim() }
}
