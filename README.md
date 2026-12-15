# daiyan888's Claude Code plugins

A [Claude Code](https://claude.com/claude-code) plugin marketplace. Each plugin
lives in [plugins/](plugins/) with its own README and components (a hooks
module, a skill, tests, `tsconfig.json`); the catalog is
[.claude-plugin/marketplace.json](.claude-plugin/marketplace.json).

## Install

In Claude Code:

```
/plugin marketplace add daiyan888/claude-plugins
/plugin install next-prompt-suggestion@daiyan888
/plugin install ark-cost@daiyan888
/plugin install viz@daiyan888
```

Or in one step on Claude Code 2.1.275 or later:

```
/plugin install next-prompt-suggestion --marketplace daiyan888/claude-plugins
/plugin install ark-cost --marketplace daiyan888/claude-plugins
/plugin install viz --marketplace daiyan888/claude-plugins
```

## Plugins

| Plugin | What it does |
|---|---|
| [next-prompt-suggestion](plugins/next-prompt-suggestion/) | Guesses your next prompt after each completed turn: dim text that Tab accepts, or the draft itself. |
| [ark-cost](plugins/ark-cost/) | Shows what each turn costs on Volcengine Ark, priced from the Ark price list, with a session total. |
| [viz](plugins/viz/) | Terminal charts: commit trends and multi-series lines with uniplot, package sizes and stacked/vertical bars with termgraph, Mermaid flowcharts with mermaid-ascii. |

## Development

Add a plugin by putting its folder under `plugins/<name>/` and listing it in
`.claude-plugin/marketplace.json`. Before pushing:

```
claude plugin validate plugins/<name>
claude plugin test plugins/<name>
```

`hooks/hooks.json` names the hooks module under `modules`; the engine lays the
plugin API's types into `.claude-plugin/types/` when it loads the plugin, so a
plugin's `tsconfig.json` only extends that file.

## License

MIT
