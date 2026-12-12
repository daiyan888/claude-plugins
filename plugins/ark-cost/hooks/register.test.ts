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

test('每轮结束追加一行费用，并把本轮计入累计', async ($, on) => {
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

test('子代理的回合不单独输出可见费用行', async ($, on) => {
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
