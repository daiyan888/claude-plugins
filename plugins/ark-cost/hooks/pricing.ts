// 火山方舟（Ark）模型单价表，单位为「元 / 百万 token」。
// 数据来源：方舟「模型价格」文档（更新于 2026-05-27）。
// 只负责纯计算：不读文件、不发请求，方便单元测试。

export type Price = {
  /** 未命中缓存的输入，元/M token */
  input: number
  /** 命中缓存的输入，元/M token */
  cache: number
  /** 输出，元/M token */
  output: number
}

export type UsageLike = {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
}

export type Estimate = {
  cny: number
  isPriced: boolean
}

const FLAT: Record<string, Price> = {
  'doubao.seed.evolving': { input: 6, cache: 1.2, output: 30 },
  'doubao.seed.2.1.pro': { input: 6, cache: 1.2, output: 30 },
  'doubao.seed.2.1.lite': { input: 0.8, cache: 0.16, output: 2.7 },
  'doubao.seed.2.1.turbo': { input: 3, cache: 0.6, output: 15 },
  'deepseek.v4.flash': { input: 3, cache: 0.1, output: 9 },
  'deepseek.v4.pro': { input: 9, cache: 0.3, output: 27 },
  'glm.5.2': { input: 8, cache: 2, output: 28 },
  'glm.5.3': { input: 8, cache: 2, output: 28 },
  'glm.5.4': { input: 8, cache: 2, output: 28 },
  'glm.5.3.flash': { input: 0.8, cache: 0.23, output: 2.8 },
  'kimi.k3.1.pro': { input: 13, cache: 1.3, output: 68 },
}

/** DeepSeek-V4.1-Flash 按请求完成时间分高峰/空闲，经济版为标准版的 8 折。 */
const DEEPSEEK_V41_FLASH: Record<string, { idle: Price; peak: Price }> = {
  'deepseek.v4.1.flash': {
    idle: { input: 1, cache: 0.02, output: 4 },
    peak: { input: 2, cache: 0.04, output: 8 },
  },
  'deepseek.v4.1.flash.economy': {
    idle: { input: 0.8, cache: 0.016, output: 3.2 },
    peak: { input: 1.6, cache: 0.032, output: 6.4 },
  },
}

/** 豆包 2.0 系列按输入长度分段计价，upTo 的单位是 K token。 */
const TIERED: Record<string, Array<{ upTo: number; price: Price }>> = {
  'doubao.seed.2.0.pro': [
    { upTo: 32, price: { input: 3.2, cache: 0.64, output: 16 } },
    { upTo: 128, price: { input: 4.8, cache: 0.96, output: 24 } },
    { upTo: 256, price: { input: 9.6, cache: 1.92, output: 48 } },
  ],
  'doubao.seed.2.0.lite': [
    { upTo: 32, price: { input: 0.6, cache: 0.12, output: 3.6 } },
    { upTo: 128, price: { input: 0.9, cache: 0.18, output: 5.4 } },
    { upTo: 256, price: { input: 1.8, cache: 0.36, output: 10.8 } },
  ],
  'doubao.seed.2.0.mini': [
    { upTo: 32, price: { input: 0.2, cache: 0.04, output: 2 } },
    { upTo: 128, price: { input: 0.4, cache: 0.08, output: 4 } },
    { upTo: 256, price: { input: 0.8, cache: 0.16, output: 8 } },
  ],
}

const MILLION = 1_000_000

/**
 * 把模型名归一成价目表的键：
 * - 去掉 `[1m]` 之类的后缀；
 * - 统一用 `.` 分隔（`deepseek-v4-1-flash` → `deepseek.v4.1.flash`）；
 * - 去掉末尾的部署日期段（`-261017`）。
 */
export function normalizeModel(id: string): string {
  return id
    .trim()
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, '')
    .replace(/[-_:]/g, '.')
    .replace(/(?:\.\d{4,})+$/g, '')
}

/** 北京时间周一至周五 09:00–12:00、14:00–18:00 算高峰。 */
export function isPeakBeijing(ms: number): boolean {
  const beijing = new Date(ms + 8 * 3600_000)
  const day = beijing.getUTCDay()

  if (day === 0 || day === 6) {
    return false
  }

  const minute = beijing.getUTCHours() * 60 + beijing.getUTCMinutes()

  return (minute >= 540 && minute < 720) || (minute >= 840 && minute < 1080)
}

function findPrice(
  model: string,
  promptTokens: number,
  peak: boolean,
): Price | null {
  const key = normalizeModel(model)

  const deepseek = DEEPSEEK_V41_FLASH[key]

  if (deepseek !== undefined) {
    return peak ? deepseek.peak : deepseek.idle
  }

  const flat = FLAT[key]

  if (flat !== undefined) {
    return flat
  }

  const tiers = TIERED[key]

  if (tiers === undefined) {
    return null
  }

  const k = promptTokens / 1000
  const tier = tiers.find(one => k <= one.upTo) ?? tiers[tiers.length - 1]

  return tier === undefined ? null : tier.price
}

/**
 * 一轮（或一次请求）的费用。
 *
 * 缓存写入按输入价计费（方舟只公布输入价与命中价，没有单独的写入价）；
 * 缓存存储费（0.017 元/M token/小时）忽略不计。
 */
export function estimateCost(
  model: string,
  usage: UsageLike,
  completedAtMs: number,
): Estimate {
  const promptTokens =
    usage.input_tokens +
    usage.cache_read_input_tokens +
    usage.cache_creation_input_tokens
  const price = findPrice(model, promptTokens, isPeakBeijing(completedAtMs))

  if (price === null) {
    return { cny: 0, isPriced: false }
  }

  const billedInput = usage.input_tokens + usage.cache_creation_input_tokens
  const cny =
    (billedInput * price.input +
      usage.cache_read_input_tokens * price.cache +
      usage.output_tokens * price.output) /
    MILLION

  return { cny, isPriced: true }
}

export function formatYuan(cny: number): string {
  const digits = cny < 0.01 ? 4 : cny < 1 ? 3 : 2

  return `¥${cny.toFixed(digits)}`
}

export function formatTokens(tokens: number): string {
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(2)}M`
  }

  if (tokens >= 1_000) {
    return `${(tokens / 1_000).toFixed(1)}k`
  }

  return String(tokens)
}

/** 展示用的短名：去掉 `[1m]` 与部署日期。 */
export function displayModel(id: string): string {
  return id
    .replace(/\[[^\]]*\]/g, '')
    .replace(/-\d{4,}$/g, '')
    .trim()
}
