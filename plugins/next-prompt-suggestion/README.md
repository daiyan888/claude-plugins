# next-prompt-suggestion

A Claude Code plugin that guesses what you will type next and shows it in the
prompt box after each turn.

After each completed turn it asks the model for your next prompt with one
extra, tool-less call. By default the guess is dim text in the prompt box:
press Tab (or the right arrow) to take it as your draft, then Enter to send.
Other candidates wait in a row above the prompt box, each taken with one
digit key, and `0` asks for new guesses. Or set the guess to be written into
the box as the draft straight away. While the guess is being made, a dim row
above the prompt box says so. It never covers text you typed yourself.

## Install

In Claude Code:

```
/plugin marketplace add daiyan888/next-prompt-suggestion
/plugin install next-prompt-suggestion@daiyan888
```

There is nothing to set up: the guess runs on your session's own model. The
options (how the guess appears, the guessing model, its effort, the waiting
text) are in `/config`, and `/next-prompt` shows the status, switches the
plugin off for this session or for this project, asks for new guesses and
reports usage. The full description, with a 中文说明, is in the project
README at the repository root.
