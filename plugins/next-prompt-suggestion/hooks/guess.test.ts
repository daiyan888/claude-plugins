import { expect, test } from 'claude-code/testing'

import { cleanCandidate, parseCandidates } from './guess'

test('接受更长的具体提示', async () => {
  const long =
    'Move the upload entry point into a shared component and reuse it in both pages. Keep the disabled state for read-only users, and add a regression test for the keyboard path.'

  expect(cleanCandidate(long)).toBe(long)
})

test('400 字符以内允许，超过则丢弃', async () => {
  expect(cleanCandidate('a'.repeat(400))).toBe('a'.repeat(400))
  expect(cleanCandidate('b'.repeat(401))).toBeNull()
})

test('小数版本号不被当成句子边界', async () => {
  const text = '修复 v1.2.3 的缓存判断，补一条回归测试。'

  expect(cleanCandidate(text)).toBe(text)
})

test('超过四个句子视为解释并丢弃', async () => {
  expect(
    cleanCandidate('One two. Three four. Five six. Seven eight. Nine ten.'),
  ).toBeNull()
})

test('仍然拒绝提问和 Claude 口吻', async () => {
  expect(cleanCandidate('这个要怎么改？')).toBeNull()
  expect(cleanCandidate('Let me run the tests.')).toBeNull()
})

test('多行候选逐行解析，保留长提示', async () => {
  const reply =
    '把上传入口抽成公共组件，两个页面复用。给只读用户保留禁用态。\n为我补一条键盘路径的回归测试。'
  const found = parseCandidates(reply)

  expect(found.length).toBe(2)
  expect(found[0]).toContain('公共组件')
})
