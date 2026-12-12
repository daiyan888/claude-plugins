# ark-cost

A Claude Code plugin that tells you what each turn costs on Volcengine Ark
(火山方舟), priced from the Ark price list.

After each completed turn it reads the API usage the turn reported — input,
cache-read, cache-creation and output tokens, and the model id that answered —
and prices it against the Ark list in CNY per million tokens. DeepSeek-V4.1-Flash
uses its peak/idle windows (Beijing weekdays 09:00–12:00 and 14:00–18:00) and its
economy edition keeps the 20% discount. By default it adds a dim line to the
transcript:

```
费用：本轮 ¥0.0123 ｜ 累计 ¥0.4567 ｜ deepseek-v4-1-flash（入 12.3k · 缓存 45.6k · 出 0.8k）
```

Subagents' turns count toward the session total but do not print their own line.
Unknown models show their token counts and are not counted.

## Install

In Claude Code:

```
/plugin marketplace add daiyan888/next-prompt-suggestion
/plugin install ark-cost@daiyan888
```

The options are in `/config`: how the cost appears (`log`, `toast`, `status`,
`off`), whether token details and the session total are shown, and the language
(`auto` follows the language you write in). `/ark-cost` shows the session total
and the latest turn, resets the total, and pauses or resumes the line for the
session.

## 已知口径

- 累计从插件在当前会话启用后开始计数，启用前的历史轮次不计入。
- 一轮内多次模型请求按回合结束时间判断高峰/空闲；跨边界的那一轮可能取错时段。
- 一轮内切换过模型时，整轮按最后一个响应的模型单价计价。
- 缓存写入按输入价计费；缓存存储费（0.017 元/M token/小时）忽略不计。
- 豆包 2.0 系列按输入长度分段；输入超过 256K 时按最高档计费。
- 价目表已覆盖 `deepseek-v4.1-flash`（标准/经济）、`deepseek-v4-flash`、
  `deepseek-v4-pro`、`glm-5.2/5.3/5.4/5.3-flash`、`kimi-k3.1-pro` 与豆包
  2.0/2.1 系列；未收录的模型只显示用量。
