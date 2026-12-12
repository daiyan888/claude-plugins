import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import {
  displayModel,
  estimateCost,
  formatTokens,
  formatYuan,
  isPeakBeijing,
} from './pricing'
import { languageOf, t, type Lang } from './text'

type Display = 'log' | 'toast' | 'status' | 'off'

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

function currentLang(): Lang {
  return languageOption === 'auto' ? lang : languageOption
}

function emit($: EngineInterface, text: string): void {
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

function turnLine(
  cny: number,
  model: string,
  usage: {
    input_tokens: number
    output_tokens: number
    cache_read_input_tokens: number
    cache_creation_input_tokens: number
  },
  accumulated: number,
  isPriced: boolean,
): string {
  const l = currentLang()
  const name = displayModel(model)
  const cached = usage.cache_read_input_tokens + usage.cache_creation_input_tokens
  const tokens = showTokens
    ? t(
        l,
        `（入 ${formatTokens(usage.input_tokens)} · 缓存 ${formatTokens(cached)} · 出 ${formatTokens(usage.output_tokens)}）`,
        ` (in ${formatTokens(usage.input_tokens)} · cache ${formatTokens(cached)} · out ${formatTokens(usage.output_tokens)})`,
      )
    : ''
  const spent = isPriced ? formatYuan(cny) : t(l, '未收录', 'not priced')
  const summed = showTotal
    ? t(l, ` ｜ 累计 ${formatYuan(accumulated)}`, ` | total ${formatYuan(accumulated)}`)
    : ''

  return t(
    l,
    `费用：本轮 ${spent}${summed} ｜ ${name}${tokens}`,
    `Cost: this turn ${spent}${summed} | ${name}${tokens}`,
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
  const shown = String(options.display ?? 'log')
  display =
    shown === 'toast' || shown === 'status' || shown === 'off' ? shown : 'log'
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

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    const usage = e.usage

    if (usage === undefined) {
      return result
    }

    const now = await $.clock.now()
    const cost = estimateCost(usage.model, usage, now)

    // 子代理的回合：计入累计，但不单独刷屏。
    if (e.agentId !== undefined) {
      if (cost.isPriced) {
        await update($, total, old => old + cost.cny)
        $.ui.log(
          `ark-cost ${t(currentLang(), '子代理', 'subagent')}: ${formatYuan(cost.cny)} (${displayModel(usage.model)})`,
          { to: 'debug' },
        )
      }

      return result
    }

    if (cost.isPriced) {
      await update($, total, old => old + cost.cny)
    }

    const accumulated = await read($, total)
    last = { cny: cost.cny, model: usage.model, at: now, priced: cost.isPriced }
    emit($, turnLine(cost.cny, usage.model, usage, accumulated, cost.isPriced))

    return result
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
