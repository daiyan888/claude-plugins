import { expect, test } from 'claude-code/testing'

import {
  displayModel,
  estimateCost,
  isPeakBeijing,
  normalizeModel,
} from './pricing'

const MILLION_INPUT = {
  input_tokens: 1_000_000,
  output_tokens: 100_000,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
}

const MONDAY_PEAK = Date.parse('2026-12-14T10:00:00+08:00')
const MONDAY_IDLE = Date.parse('2026-12-14T20:00:00+08:00')
const SATURDAY_IDLE = Date.parse('2026-12-12T10:00:00+08:00')

test('模型名归一：去掉 [1m]、日期和后缀差异', async () => {
  expect(normalizeModel('deepseek-v4.1-flash[1m]')).toBe(
    'deepseek.v4.1.flash',
  )
  expect(normalizeModel('deepseek-v4-1-flash-economy-261017')).toBe(
    'deepseek.v4.1.flash.economy',
  )
  expect(normalizeModel('glm-5-3-261017')).toBe('glm.5.3')
  expect(normalizeModel('kimi-k3.1-pro')).toBe('kimi.k3.1.pro')
})

test('高峰时段只覆盖北京时间工作日的两个区间', async () => {
  expect(isPeakBeijing(MONDAY_PEAK)).toBe(true)
  expect(isPeakBeijing(MONDAY_IDLE)).toBe(false)
  expect(isPeakBeijing(SATURDAY_IDLE)).toBe(false)
  expect(isPeakBeijing(Date.parse('2026-12-14T08:59:00+08:00'))).toBe(false)
  expect(isPeakBeijing(Date.parse('2026-12-14T12:00:00+08:00'))).toBe(false)
  expect(isPeakBeijing(Date.parse('2026-12-14T14:00:00+08:00'))).toBe(true)
  expect(isPeakBeijing(Date.parse('2026-12-14T18:00:00+08:00'))).toBe(false)
})

test('DeepSeek-V4.1-Flash 标准版空闲/高峰', async () => {
  expect(estimateCost('deepseek-v4.1-flash', MILLION_INPUT, MONDAY_IDLE)).toEqual(
    { cny: 1.4, isPriced: true },
  )
  expect(estimateCost('deepseek-v4.1-flash', MILLION_INPUT, MONDAY_PEAK)).toEqual(
    { cny: 2.8, isPriced: true },
  )
})

test('经济版按标准版 8 折，并用 API 返回的部署 id 识别', async () => {
  expect(
    estimateCost(
      'deepseek-v4-1-flash-economy-261017',
      MILLION_INPUT,
      MONDAY_IDLE,
    ),
  ).toEqual({ cny: 1.12, isPriced: true })
  expect(
    estimateCost(
      'deepseek-v4.1-flash-economy[1m]',
      MILLION_INPUT,
      MONDAY_PEAK,
    ),
  ).toEqual({ cny: 2.24, isPriced: true })
})

test('缓存命中按命中价计费', async () => {
  expect(
    estimateCost(
      'deepseek-v4.1-flash-economy',
      {
        input_tokens: 0,
        output_tokens: 0,
        cache_read_input_tokens: 1_000_000,
        cache_creation_input_tokens: 0,
      },
      MONDAY_IDLE,
    ),
  ).toEqual({ cny: 0.016, isPriced: true })
})

test('GLM 与 Kimi 的固定价', async () => {
  expect(estimateCost('glm-5.3-flash', MILLION_INPUT, MONDAY_IDLE)).toEqual({
    cny: 1.08,
    isPriced: true,
  })
  expect(estimateCost('kimi-k3.1-pro', MILLION_INPUT, MONDAY_IDLE)).toEqual({
    cny: 19.8,
    isPriced: true,
  })
})

test('豆包 2.0 按输入长度分段', async () => {
  const usage = {
    input_tokens: 200_000,
    output_tokens: 14_000,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
  }

  expect(estimateCost('doubao-seed-2-0-pro-261017', usage, MONDAY_IDLE)).toEqual({
    cny: 2.592,
    isPriced: true,
  })
})

test('未收录的模型只报 token，不计入累计', async () => {
  expect(estimateCost('mystery-model', MILLION_INPUT, MONDAY_IDLE)).toEqual({
    cny: 0,
    isPriced: false,
  })
})

test('展示名去掉部署日期但保留模型名', async () => {
  expect(displayModel('deepseek-v4-1-flash-economy-261017')).toBe(
    'deepseek-v4-1-flash-economy',
  )
  expect(displayModel('glm-5.4[1m]')).toBe('glm-5.4')
})
