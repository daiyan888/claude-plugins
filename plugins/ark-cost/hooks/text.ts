/** The language the person writes in: what the mod's lines are written in. */
export type Lang = 'zh' | 'en'

const CJK = /[㐀-鿿豈-﫿]/g
const LETTERS = /[A-Za-z]/g

/** The language the person writes in, read off their own latest messages. */
export function languageOf(userTexts: readonly string[]): Lang {
  const sample = userTexts.slice(-6).join('')
  const cjk = (sample.match(CJK) ?? []).length
  const latin = (sample.match(LETTERS) ?? []).length

  if (cjk === 0) {
    return 'en'
  }

  return cjk / (cjk + latin) >= 0.2 ? 'zh' : 'en'
}

/** One string in the person's language. */
export function t(lang: Lang, zh: string, en: string): string {
  return lang === 'zh' ? zh : en
}
