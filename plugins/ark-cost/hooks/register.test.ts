import { expect, test } from 'claude-code/testing'

const USAGE = {
  model: 'deepseek-v4-1-flash-261017',
  input_tokens: 1_000_000,
  output_tokens: 100_000,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
}

const turn = (turnId: string) => ({
  answer: 'ok',
  durationMs: 1,
  isAborted: false,
  turnId,
  reason: 'answer' as const,
  usage: USAGE,
})

const IDLE = Date.parse('2026-12-14T20:00:00+08:00')
const PEAK = Date.parse('2026-12-14T10:00:00+08:00')

test(
  '每轮结束追加一行费用，并把本轮计入累计',
  { options: { display: 'log' } },
  async ($, on) => {
  on('turn.complete', () => ({ text: 'ok' }))
  on('clock.now', () => ({ value: IDLE }))

  const lines: string[] = []
  on('ui.log', (_, e) => {
    lines.push(e.text)
    return { value: undefined }
  })

  await $.turn.complete(turn('t-1'))
  await $.turn.complete(turn('t-2'))

  expect(lines.length).toBe(2)
  expect(lines[0]).toContain('本轮 ¥1.40')
  expect(lines[0]).toContain('累计 ¥1.40')
  expect(lines[1]).toContain('累计 ¥2.80')
  expect(lines[1]).toContain('deepseek-v4-1-flash')
})

test(
  '子代理的回合不单独输出可见费用行',
  { options: { display: 'log' } },
  async ($, on) => {
  on('turn.complete', () => ({ text: 'ok' }))
  on('clock.now', () => ({ value: IDLE }))

  const lines: string[] = []
  on('ui.log', (_, e) => {
    if (e.to === 'transcript') {
      lines.push(e.text)
    }
    return { value: undefined }
  })

  await $.turn.complete({ ...turn('t-3'), agentId: 'a-1' })

  expect(lines.length).toBe(0)
})

test(
  'display=toast 时改走弹出提示',
  { options: { display: 'toast' } },
  async ($, on) => {
    on('turn.complete', () => ({ text: 'ok' }))
    on('clock.now', () => ({ value: IDLE }))

    const toasts: string[] = []
    on('ui.toast', (_, e) => {
      toasts.push(e.text)
      return { value: undefined }
    })

    await $.turn.complete(turn('t-4'))

    expect(toasts.length).toBe(1)
    expect(toasts[0]).toContain('¥1.40')
  },
)

test(
  'display=off 时不显示但仍计入累计',
  { options: { display: 'off' } },
  async ($, on) => {
    on('turn.complete', () => ({ text: 'ok' }))
    on('clock.now', () => ({ value: IDLE }))

    const lines: string[] = []
    on('ui.log', (_, e) => {
      lines.push(e.text)
      return { value: undefined }
    })

    await $.turn.complete(turn('t-5'))

    expect(lines.length).toBe(0)
  },
)

test(
  '每个请求按自己的完成时间计价，而不是整轮按回合结束时间',
  { options: { display: 'log' } },
  async ($, on) => {
  const times = [PEAK, IDLE]
  on('clock.now', () => ({ value: times.shift() ?? IDLE }))
  on('turn.step', async function* (_, e) {
    return {
      turnId: e.turnId,
      index: e.index,
      answer: '',
      toolUses: [],
      stopReason: 'end_turn' as const,
      usage: USAGE,
    }
  })
  on('turn.complete', () => ({ text: 'ok' }))

  const lines: string[] = []
  on('ui.log', (_, e) => {
    lines.push(e.text)
    return { value: undefined }
  })

  for (const index of [0, 1]) {
    const stream = $.turn.step({
      turnId: 't-steps',
      index,
      model: 'deepseek-v4.1-flash',
      messageCount: index + 1,
    })
    for await (const _chunk of stream) {
      // 只为把流读到底，让 result 落地。
    }
  }

  await $.turn.complete(turn('t-steps'))

  expect(lines.length).toBe(1)
  expect(lines[0]).toContain('本轮 ¥4.20')
  expect(lines[0]).toContain('累计 ¥4.20')
})

test(
  'band 模式把最近一轮画在提示框上方',
  { options: { display: 'band' } },
  async ($, on) => {
    on('turn.complete', () => ({ text: 'ok' }))
    on('clock.now', () => ({ value: IDLE }))

    await $.turn.complete(turn('t-band'))

    const ui = await $.ui.mount({
      plugin: 'ark-cost',
      component: 'AbovePrompt',
      surface: 'terminal',
      props: {
        hasSurvey: false,
        isCollapsed: false,
        isWorking: false,
        maxRows: 2,
        bodyColumns: 80,
        scroll: { offset: 0, bodyRows: 2 },
        view: {},
      },
    })

    const row = await ui.find({ type: 'Text', text: /本轮 ¥1\.40/ })
    expect(row?.text).toContain('累计 ¥1.40')
    expect(row?.text).toContain('入 1.00M')
    expect(row?.text).toContain('缓存 0')
    expect(row?.text).toContain('出 100.0k')
    await ui.unmount()
  },
)

test(
  'band 模式在关闭 token 明细时只显示金额和模型',
  { options: { display: 'band', tokens: 'off' } },
  async ($, on) => {
    on('turn.complete', () => ({ text: 'ok' }))
    on('clock.now', () => ({ value: IDLE }))

    await $.turn.complete(turn('t-band-off'))

    const ui = await $.ui.mount({
      plugin: 'ark-cost',
      component: 'AbovePrompt',
      surface: 'terminal',
      props: {
        hasSurvey: false,
        isCollapsed: false,
        isWorking: false,
        maxRows: 2,
        bodyColumns: 80,
        scroll: { offset: 0, bodyRows: 2 },
        view: {},
      },
    })

    const row = await ui.find({ type: 'Text', text: /本轮 ¥1\.40/ })
    expect(row?.text).toContain('deepseek-v4-1-flash')
    expect(row?.text).not.toContain('入 ')
    expect(row?.text).not.toContain('出 ')
    await ui.unmount()
  },
)
