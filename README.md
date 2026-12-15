# Claude Code plugins

A [Claude Code](https://code.claude.com) plugin marketplace. Add it once, then
install any of the plugins below. Each plugin lives in [plugins/](plugins/)
with its own README and components; the catalog is
[.claude-plugin/marketplace.json](.claude-plugin/marketplace.json).

## Install

Add the marketplace:

```text
/plugin marketplace add daiyan888/claude-plugins
```

Install a plugin:

```text
/plugin install next-prompt-suggestion@daiyan888
/plugin install ark-cost@daiyan888
/plugin install viz@daiyan888
```

Or, on Claude Code 2.1.275 or later, install directly from the repository:

```text
/plugin install next-prompt-suggestion --marketplace daiyan888/claude-plugins
/plugin install ark-cost --marketplace daiyan888/claude-plugins
/plugin install viz --marketplace daiyan888/claude-plugins
```

## Plugins

| Plugin | What it does |
|---|---|
| [next-prompt-suggestion](plugins/next-prompt-suggestion/) | Guesses your next prompt after each completed turn: dim text that Tab accepts, or the draft itself. |
| [ark-cost](plugins/ark-cost/) | Shows what each turn costs on Volcengine Ark, priced from the Ark price list, with a session total. |
| [viz](plugins/viz/) | Terminal charts: commit trends, package sizes, multi-series lines, stacked or vertical bars, and Chinese Mermaid diagrams. |

## Development

Add a plugin by putting its folder under `plugins/<name>/` and listing it in
`.claude-plugin/marketplace.json`. Before pushing:

```text
claude plugin validate plugins/<name>
```

Mods with tests also run `claude plugin test plugins/<name>`. `hooks/hooks.json`
names a hooks module under `modules`; the engine lays the plugin API's types
into `.claude-plugin/types/` when it loads the plugin, so a plugin's
`tsconfig.json` only extends that file.

## License

MIT
