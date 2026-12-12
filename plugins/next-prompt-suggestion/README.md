# next-prompt-suggestion

A [Claude Code](https://claude.com/claude-code) plugin that guesses what you
will type next and shows it in the prompt box after each turn.

- One extra, tool-less model call per completed turn.
- The guess is a concrete next prompt — one to three sentences naming the next
  file, command, test or behavior when the conversation makes it clear — not
  just a one-word continuation.
- By default the first guess is dim text in the prompt box: press **Tab** (or
  →) to take it as your draft, then Enter to send. Enter alone sends nothing.
- Up to two more guesses wait in a dim row above the prompt box: press **1**
  or **2** to take one as your draft, and **0** to ask for different guesses.
- Or have the first guess written into the box as the draft straight away.
- While the guess is being made, a dim row above the prompt box says so.
- It never covers text you typed yourself.

## Install

In Claude Code:

```
/plugin marketplace add daiyan888/claude-plugins
/plugin install next-prompt-suggestion@daiyan888
```

Or in one step on Claude Code 2.1.275 or later:

```
/plugin install next-prompt-suggestion --marketplace daiyan888/claude-plugins
```

Nothing else to configure: the guess runs on your session's own model, so it
works with whatever provider you already use.

## The `/next-prompt` command

| What you type | What it does |
| --- | --- |
| `/next-prompt` | Shows the current settings, usage and how often guesses were taken. |
| `/next-prompt suggest` or `/next-prompt fill` | Changes how the guess appears. |
| `/next-prompt off` or `/next-prompt on` | Pauses or resumes guessing for this session. |
| `/next-prompt project off` or `/next-prompt project on` | Turns guessing off or on in the current project, in later sessions too. |
| `/next-prompt again` | Asks for different guesses for the last turn. |
| `/next-prompt stats reset` | Sets the usage tally back to zero. |

## Options

Change them in `/config` (search for "next-prompt-suggestion"), or with
`claude plugin configure next-prompt-suggestion@daiyan888`. A new session
applies the change.

| Option | Default | Meaning |
| --- | --- | --- |
| **How the guess appears** (`display`) | `suggest` | `suggest`: dim text, Tab takes it, other guesses in the row above. `fill`: written into the box as the draft; the row above is not shown, so use `/next-prompt again` for other guesses. |
| **Guessing model** (`model`) | *(empty)* | The model that makes the guess. Empty uses the session's own model, which reads the conversation from the prompt cache and costs least. Name a model id (or an alias such as `sonnet`) to guess on that model even when the session runs on another. |
| **Guessing effort** (`effort`) | `high` | How hard the guessing model thinks. `low` is quickest; `high` gives better guesses and takes longer. |
| **Waiting text** (`waitingText`) | `auto` | The dim row shown while the guess is being made. `auto` follows the language you write in. Empty shows no row. |

## What it remembers

The plugin keeps three things on your machine, in its own store under your
Claude Code configuration directory, and sends none of it anywhere by itself:

- **Your latest prompts in each project** (up to 40). The latest few are named
  to the guessing model so that a guess matches your wording. A guess that
  repeats one of them word for word is dropped when it is long, since that is
  the model echoing the list.
- **Which projects you turned it off in.**
- **A usage tally**: calls, tokens, and how many guesses were taken as they
  were, taken with changes, or left for another prompt.

When the model stays silent, the prompt you send most in the project is still
offered dim in the box, if you have sent one at least twice.

## What it drops

The guess becomes your draft, so a reply that would act as something other
than a prompt is dropped rather than shown:

- silence in any form (the model is asked to answer `SILENT`), or an
  explanation of why there is nothing to suggest;
- anything longer than 120 characters, or with more than two steps;
- anything starting with `/`, `!`, `@`, `#`, `$` or `>`, which would run as a
  command, a bash line or a mention.

While the row of other guesses is showing, a digit you type picks from the
row instead of becoming text. Start with any other character to type a prompt
that begins with a digit.

## How it works

It is a function-hooks mod: TypeScript that Claude Code loads itself. After
the main loop's turn ends with an answer it asks the model for up to three
prompts over the session's own context, cleans the reply and shows the first
a few characters at a time. The model's reply arrives whole, so that piecewise
display is only an effect.

Debug it with `claude --debug`: the `next-prompt-suggestion:` lines say which
request was made, the effort the model ran at, and why a guess was skipped.

## Development

```
.claude-plugin/marketplace.json      the marketplace: this one plugin
plugins/next-prompt-suggestion/
  .claude-plugin/plugin.json         name, version and the options above
  hooks/hooks.json                   names the module to load
  hooks/register.ts                  the events, the rows and the command
  hooks/guess.ts                     the prompt, and what becomes a guess
  hooks/memory.ts                    what is remembered between sessions
```

There is nothing to build and no dependency. To try a change before it is
released, load the folder directly for one session:

```
claude --plugin-dir plugins/next-prompt-suggestion
```

`claude plugin validate .` checks the manifest and reads the module the way
the engine will.

## 中文说明

每轮回答结束后，插件会预测你下一句可能输入什么，并显示在输入框里；每轮多一次
不带工具的模型调用。

- 默认第一个候选是输入框里的灰字：按 **Tab**（或右方向键）变成正式输入，再回车
  发送。直接回车不会发送任何内容。
- 最多还有两个候选显示在输入框上方的一行里：按 **1** 或 **2** 选中，按 **0** 换
  一批。
- 可以用 `/next-prompt fill` 改成直接写进输入框，`/next-prompt suggest` 改回灰
  字。
- `/next-prompt off` 在本次会话暂停，`/next-prompt project off` 在当前项目关闭，
  `/next-prompt` 查看设置和用量统计。
- 预测期间，输入框上方会显示一行灰字提示，文字自动跟随你使用的语言。
- 插件会在本机记住你在每个项目里最近输入的内容，让预测更贴近你的说法；这些数
  据只保存在你的电脑上。
- 你自己输入的文字不会被覆盖。

安装：

```
/plugin marketplace add daiyan888/claude-plugins
/plugin install next-prompt-suggestion@daiyan888
```

默认使用当前会话的模型来预测，无需其他配置。四个选项（显示方式、预测用的模
型、推理强度、等待提示文字）见上表，在 `/config` 中修改。

## License

MIT
