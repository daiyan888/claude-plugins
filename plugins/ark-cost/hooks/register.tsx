import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import {
  displayModel,
  estimateCost,
  formatTokens,
  formatYuan,
  isPeakBeijing,
  type UsageLike,
} from './pricing'
import { languageOf, t, type Lang } from './text'

type Display = 'band' | 'log' | 'toast' | 'status' | 'off'

const COMMAND = 'ark-cost'

// 会话累计（元）。模块重载后仍保留；插件启用前完成的轮次不计入。
const total = atom({ plugin: 'ark-cost', key: 'total' } as const, 0)

let display: Display = 'log'
let showTokens = true
let showTotal = true
let languageOption: 'auto' | Lang = 'auto'
/** The language read off the person's own messages, for `language: auto`. */
let lang: Lang = 'zh'
let recentUser: string[] = []
/** Off for this session alone by `/ark-cost off`; costs still accumulate. */
let sessionOff = false
let last = { cny: 0, model: '', at: 0, priced: true }
/** The latest turn's line, for the row above the prompt (`display: band`). */
let bandText = ''

/** Per-turn totals recorded request by request, so each keeps its own band and model. */
type StepTotal = {
  cny: number
  isPriced: boolean
  model: string
  input: number
  output: number
  cacheRead: number
  cacheCreation: number
  at: number
  steps: number
}

const stepTotals = new Map<string, StepTotal>()

function recordStep(
  turnId: string,
  usage: {
    model: string
    input_tokens: number
    output_tokens: number
    cache_read_input_tokens: number
    cache_creation_input_tokens: number
  },
  cny: number,
  isPriced: boolean,
  at: number,
): void {
  const old = stepTotals.get(turnId)
  const next: StepTotal = {
    cny: (old?.cny ?? 0) + (isPriced ? cny : 0),
    isPriced: (old?.isPriced ?? false) || isPriced,
    model: usage.model,
    input: (old?.input ?? 0) + usage.input_tokens,
    output: (old?.output ?? 0) + usage.output_tokens,
    cacheRead: (old?.cacheRead ?? 0) + usage.cache_read_input_tokens,
    cacheCreation: (old?.cacheCreation ?? 0) + usage.cache_creation_input_tokens,
    at,
    steps: (old?.steps ?? 0) + 1,
  }

  stepTotals.set(turnId, next)

  // 未正常结束的轮次不会清理，给这张表一个上限。
  if (stepTotals.size > 200) {
    const oldest = stepTotals.keys().next().value

    if (oldest !== undefined) {
      stepTotals.delete(oldest)
    }
  }
}

function currentLang(): Lang {
  return languageOption === 'auto' ? lang : languageOption
}

function emit($: EngineInterface, text: string): void {
  const onBand = display === 'band' && !sessionOff

  if (onBand) {
    bandText = text
    $.ui.invalidate('ui.render')

    return
  }

  if (bandText !== '') {
    bandText = ''
    $.ui.invalidate('ui.render')
  }

  if (sessionOff || display === 'off') {
    if (display === 'status') {
      $.ui.status(undefined)
    }

    return
  }

  if (display === 'toast') {
    $.ui.toast(text)
  } else if (display === 'status') {
    $.ui.status(text)
  } else {
    $.ui.log(text)
  }
}

/** Input, cache and output counts, or nothing when token details are off. */
function tokenDetails(usage: UsageLike): string {
  if (!showTokens) {
    return ''
  }

  const l = currentLang()
  const cached = usage.cache_read_input_tokens + usage.cache_creation_input_tokens

  return t(
    l,
    `（入 ${formatTokens(usage.input_tokens)} · 缓存 ${formatTokens(cached)} · 出 ${formatTokens(usage.output_tokens)}）`,
    ` (in ${formatTokens(usage.input_tokens)} · cache ${formatTokens(cached)} · out ${formatTokens(usage.output_tokens)})`,
  )
}

function turnLine(
  cny: number,
  model: string,
  usage: UsageLike,
  accumulated: number,
  isPriced: boolean,
): string {
  const l = currentLang()
  const name = displayModel(model)
  const tokens = tokenDetails(usage)
  const spent = isPriced ? formatYuan(cny) : t(l, '未收录', 'not priced')
  const summed = showTotal
    ? t(l, ` ｜ 累计 ${formatYuan(accumulated)}`, ` | total ${formatYuan(accumulated)}`)
    : ''

  return t(
    l,
    `本轮 ${spent}${summed} ｜ ${name}${tokens}`,
    `This turn ${spent}${summed} | ${name}${tokens}`,
  )
}

/**
 * The line for the row above the prompt. It carries token details too, so the
 * `tokens` option means the same thing in every display.
 */
function bandLine(
  cny: number,
  model: string,
  usage: UsageLike,
  accumulated: number,
  isPriced: boolean,
): string {
  const l = currentLang()
  const spent = isPriced ? formatYuan(cny) : t(l, '未收录', 'not priced')
  const summed = showTotal
    ? t(l, ` ｜ 累计 ${formatYuan(accumulated)}`, ` | total ${formatYuan(accumulated)}`)
    : ''
  const tokens = tokenDetails(usage)

  return t(
    l,
    `本轮 ${spent}${summed} ｜ ${displayModel(model)}${tokens}`,
    `This turn ${spent}${summed} | ${displayModel(model)}${tokens}`,
  )
}

async function statusText($: EngineInterface): Promise<string> {
  const l = currentLang()
  const accumulated = await read($, total)
  const band = isPeakBeijing(await $.clock.now())
    ? t(l, '高峰', 'peak')
    : t(l, '空闲', 'idle')
  const lines = [
    t(
      l,
      `本会话累计：${formatYuan(accumulated)}（自插件启用起）`,
      `Session total: ${formatYuan(accumulated)} (since the plugin loaded)`,
    ),
  ]

  if (last.at === 0) {
    lines.push(t(l, '最近一轮：暂无', 'Last turn: none'))
  } else {
    const spent = last.priced ? formatYuan(last.cny) : t(l, '未收录', 'not priced')
    lines.push(
      t(
        l,
        `最近一轮：${spent} · ${displayModel(last.model)}`,
        `Last turn: ${spent} | ${displayModel(last.model)}`,
      ),
    )
  }

  lines.push(
    t(
      l,
      `当前价段：${band}（DeepSeek-V4.1-Flash 按北京时间工作日 09:00–12:00、14:00–18:00 计高峰）`,
      `Now: ${band} (DeepSeek-V4.1-Flash peaks weekdays 09:00-12:00 and 14:00-18:00 Beijing time)`,
    ),
  )
  lines.push(
    t(
      l,
      `显示：${display}${sessionOff ? '（本次会话已暂停）' : ''} ｜ 语言：${languageOption}`,
      `Display: ${display}${sessionOff ? ' (paused this session)' : ''} | Language: ${languageOption}`,
    ),
  )

  return lines.join('\n')
}

async function runCommand($: EngineInterface, args: string): Promise<string> {
  const l = currentLang()
  const verb = args.trim().toLowerCase()

  if (verb === '' || verb === 'status') {
    return statusText($)
  }

  if (verb === 'reset') {
    await update($, total, () => 0)
    last = { cny: 0, model: '', at: 0, priced: true }
    return t(l, '累计已清零。', 'The total is reset.')
  }

  if (verb === 'off') {
    sessionOff = true
    if (display === 'status') {
      $.ui.status(undefined)
    }
    return t(
      l,
      '本次会话已暂停显示（费用仍会计入累计）。',
      'Display is paused for this session; costs still accumulate.',
    )
  }

  if (verb === 'on') {
    sessionOff = false
    return t(l, '本次会话已恢复显示。', 'Display is on again for this session.')
  }

  return t(
    l,
    `不认识的参数：${args.trim()}。可用：status、reset、on、off。`,
    `Unknown arguments: ${args.trim()}. Use status, reset, on or off.`,
  )
}

export const register: Register = (on, options) => {
  const shown = String(options.display ?? 'band')
  display =
    shown === 'band' ||
    shown === 'log' ||
    shown === 'toast' ||
    shown === 'status' ||
    shown === 'off'
      ? shown
      : 'band'
  showTokens = options.tokens !== 'off'
  showTotal = options.cumulative !== 'off'

  const spoken = String(options.language ?? 'auto')
  languageOption = spoken === 'zh' || spoken === 'en' ? spoken : 'auto'

  on('session.start', async ($, e, next) => {
    const messages = await $.session.messages()
    recentUser = messages
      .filter(message => message.role === 'user')
      .map(message => message.text)
      .slice(-6)
    lang = languageOf(recentUser)
    await $.command.register({
      name: COMMAND,
      description: t(
        lang,
        '方舟费用：查看本会话累计、清零、暂停或恢复显示',
        'Ark cost: show the session total, reset it, pause or resume the line',
      ),
      argumentHint: '[status|reset|on|off]',
    })

    return next(e)
  })

  on('prompt.submit', (_$, e, next) => {
    if (e.command === undefined && e.isMeta !== true) {
      recentUser = [...recentUser, e.text].slice(-6)
      lang = languageOf(recentUser)
    }

    return next(e)
  })

  // 每个模型请求按它自己的完成时间与模型计价，而不是整轮按回合结束时间。
  on('turn.step', async function* ($, e, next) {
    const stream = next(e)

    for await (const chunk of stream) {
      yield chunk
    }

    try {
      const result = await stream.result

      if (result.usage !== null) {
        const at = await $.clock.now()
        const cost = estimateCost(result.usage.model, result.usage, at)
        recordStep(e.turnId, result.usage, cost.cny, cost.isPriced, at)
      }

      return result
    } catch {
      // 外层提前关闭流时没有结果可记。
      return
    }
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    const recorded = stepTotals.get(e.turnId)
    stepTotals.delete(e.turnId)

    let usage: UsageLike
    let cny: number
    let isPriced: boolean
    let at: number
    let model: string

    if (recorded !== undefined && recorded.steps > 0) {
      usage = {
        input_tokens: recorded.input,
        output_tokens: recorded.output,
        cache_read_input_tokens: recorded.cacheRead,
        cache_creation_input_tokens: recorded.cacheCreation,
      }
      cny = recorded.cny
      isPriced = recorded.isPriced
      at = recorded.at
      model = recorded.model
    } else if (e.usage !== undefined) {
      at = await $.clock.now()
      const cost = estimateCost(e.usage.model, e.usage, at)
      usage = e.usage
      cny = cost.cny
      isPriced = cost.isPriced
      model = e.usage.model
    } else {
      return result
    }

    // 子代理的回合：计入累计，但不单独刷屏。
    if (e.agentId !== undefined) {
      if (isPriced) {
        await update($, total, old => old + cny)
        $.ui.log(
          `ark-cost ${t(currentLang(), '子代理', 'subagent')}: ${formatYuan(cny)} (${displayModel(model)})`,
          { to: 'debug' },
        )
      }

      return result
    }

    if (isPriced) {
      await update($, total, old => old + cny)
    }

    const accumulated = await read($, total)
    last = { cny, model, at, priced: isPriced }
    const shown =
      display === 'band'
        ? bandLine(cny, model, usage, accumulated, isPriced)
        : turnLine(cny, model, usage, accumulated, isPriced)
    emit($, shown)

    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const rest = await next(e)
    const isQuiet =
      display !== 'band' ||
      sessionOff ||
      bandText === '' ||
      e.props.hasSurvey ||
      e.props.isCollapsed

    if (isQuiet) {
      return rest
    }

    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column">
        {rest}
        <Text dimColor>{bandText}</Text>
      </Box>
    )
  })

  on('session.end', ($, e, next) => {
    if (display === 'status') {
      $.ui.status(undefined)
    }

    return next(e)
  })

  on('command.run', { command: COMMAND }, async ($, e, next) => {
    return { text: await runCommand($, e.args) }
  })
}
