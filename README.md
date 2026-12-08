# next-prompt-suggestion

A [Claude Code](https://claude.com/claude-code) plugin that guesses what you
will type next and shows it in the prompt box after each turn.

- One extra, tool-less model call per completed turn.
- By default the guess is dim text in the prompt box: press **Tab** (or →) to
  take it as your draft, then Enter to send. Enter alone sends nothing.
- Or have it written into the box as the draft straight away.
- While the guess is being made, a dim row above the prompt box says so.
- It never covers text you typed yourself.

## Install

In Claude Code:

```
/plugin marketplace add daiyan888/next-prompt-suggestion
/plugin install next-prompt-suggestion@daiyan888
```

Or in one step on Claude Code 2.1.275 or later:

```
/plugin install next-prompt-suggestion --marketplace daiyan888/next-prompt-suggestion
```

Nothing else to configure: the guess runs on your session's own model, so it
works with whatever provider you already use.

## Options

Change them in `/config` (search for "next-prompt-suggestion"), or with
`claude plugin configure next-prompt-suggestion@daiyan888`. A new session
applies the change.

| Option | Default | Meaning |
| --- | --- | --- |
| **How the guess appears** (`display`) | `suggest` | `suggest`: dim text, Tab takes it. `fill`: written into the box as the draft. |
| **Guessing model** (`model`) | *(empty)* | The model that makes the guess. Empty uses the session's own model, which reads the conversation from the prompt cache and costs least. Name a model id (or an alias such as `sonnet`) to guess on that model even when the session runs on another. |
| **Waiting text** (`waitingText`) | `正在预测你的下一句…` | The dim row shown while the guess is being made. Empty shows no row. |

## What it drops

The guess is written as your draft, so a reply that would act as something
other than a prompt is dropped rather than shown:

- silence in any form (the model is asked to answer `SILENT`), or an
  explanation of why there is nothing to suggest;
- anything longer than 60 characters, or that joins clauses;
- anything starting with `/`, `!`, `@`, `#`, `$` or `>`, which would run as a
  command, a bash line or a mention.

## How it works

It is a function-hooks mod: one TypeScript module, `hooks/register.ts`, that
Claude Code loads itself. After the main loop's turn ends with an answer it
asks the model for your next prompt over the session's own context, cleans
the reply and shows it a few characters at a time. The model's reply arrives
whole, so that piecewise display is only an effect.

Debug it with `claude --debug`: the `next-prompt-suggestion:` lines say which
request was made, the effort the model ran at, and why a guess was skipped.

## Development

```
.claude-plugin/marketplace.json      the marketplace: this one plugin
plugins/next-prompt-suggestion/
  .claude-plugin/plugin.json         name, version and the options above
  hooks/hooks.json                   names the module to load
  hooks/register.ts                  all of the behaviour
```

There is nothing to build and no dependency. To try a change before it is
released, load the folder directly for one session:

```
claude --plugin-dir plugins/next-prompt-suggestion
```

`claude plugin validate .` checks the manifest and reads the module the way
the engine will.

## 中文说明

每轮回答结束后，插件会预测你下一句可能输入什么，并显示在输入框里；每轮多一次不
带工具的模型调用。

- 默认是输入框里的灰字：按 **Tab**（或右方向键）变成正式输入，再回车发送。直接
  回车不会发送任何内容。
- 也可以在 `/config` 里把 **How the guess appears** 改成 `fill`，预测结果直接
  写进输入框。
- 预测期间，输入框上方会用灰字显示“正在预测你的下一句…”。
- 你自己输入的文字不会被覆盖。

安装：

```
/plugin marketplace add daiyan888/next-prompt-suggestion
/plugin install next-prompt-suggestion@daiyan888
```

默认使用当前会话的模型来预测，无需其他配置。三个选项（显示方式、预测用的模型、
等待提示文字）见上表，在 `/config` 中修改，重开会话后生效。

## License

MIT
