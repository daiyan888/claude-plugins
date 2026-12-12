# ark-cost

A Claude Code plugin that tells you what each turn costs on Volcengine Ark
(火山方舟), priced from the Ark price list.

After each completed turn it reads the API usage of every model request in that
turn — input, cache-read, cache-creation and output tokens, the model id that
answered, and the moment the request finished — and prices each request
separately against the Ark list in CNY per million tokens. A request that
finishes inside a DeepSeek-V4.1-Flash peak window is priced at the peak rate
even when the rest of the turn is idle; the economy edition keeps the 20%
discount. This matches pay-as-you-go and over-quota postpaid billing, which are
the same list prices. By default it keeps the latest turn in a dim row above the
prompt, with no plugin-name prefix and the turn's input, cache and output token
counts when token details are on:

```
本轮 ¥0.0123 ｜ 累计 ¥0.4567 ｜ deepseek-v4-1-flash（入 12.3k · 缓存 45.6k · 出 789）
```

`display: log` instead appends a dim transcript line with the same breakdown;
Claude Code prefixes every plugin `$.ui.log` row with the plugin's name
(`ark-cost: 本轮 …`), and the plugin cannot turn that label off.

Subagents' turns count toward the session total but do not print their own line.
Unknown models show their token counts and are not counted.

## Install

In Claude Code:

```
/plugin marketplace add daiyan888/claude-plugins
/plugin install ark-cost@daiyan888
```

The options are in `/config`: how the cost appears (`band`, `log`, `toast`,
`status`, `off`), whether token details and the session total are shown, and the
language (`auto` follows the language you write in). `/ark-cost` shows the session total
and the latest turn, resets the total, and pauses or resumes the line for the
session.

## 已知口径

- 累计从插件在当前会话启用后开始计数，启用前的历史轮次不计入。
- 每个模型请求按自己的完成时间和模型单价计价；只有插件重载打断的轮次才回退到回合结束时间一次计价。
- 金额是按量价目表的实际计费口径（含超额后付费）；Agent Plan 套餐内消耗的是 AFP，不折算成人民币。
- 缓存写入按输入价计费；缓存存储费（0.017 元/M token/小时）忽略不计。
- 豆包 2.0 系列按输入长度分段；输入超过 256K 时按最高档计费。
- 价目表已覆盖 `deepseek-v4.1-flash`（标准/经济）、`deepseek-v4-flash`、
  `deepseek-v4-pro`、`glm-5.2/5.3/5.4/5.3-flash`、`kimi-k3.1-pro` 与豆包
  2.0/2.1 系列；未收录的模型只显示用量。
