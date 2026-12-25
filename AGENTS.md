# Notes for coding agents

- Test command: `npm test`. No install step, no network.
- Plain JavaScript (ES modules), Node 22+, zero dependencies. Keep it that way.

| File | Job |
| --- | --- |
| `src/tokenizer.js` | CSS text to tokens |
| `src/parser.js` | Tokens to declarations, plus `@media` width ranges |
| `src/evaluate.js` | Value to tree, tree to pixels at a width and zoom |
| `src/check.js` | `var()` lookup, simulation, rules, suggestions |
| `src/cli.js` | Options, output, exit codes |

Things that are easy to get wrong:

- A max/min ratio of **2.5 or less is the safe side**. Ratios above it are the risk.
- Zoom scales `rem`, `em`, `%` and absolute units. It does not scale viewport units.
- The simulation decides pass or fail. The ratio only explains the result.
- A value the tool cannot read must be reported as `skip`, never as `pass`.
- Every suggestion must pass `simulate()` before it is shown.
- README output is copied from real runs. Rerun the command if you change a message.
