# Notes

## Decisions

- **The ratio rule is the reverse of the original brief.** The brief said to flag a "max/min ratio under 2.5". Barvian's article says the opposite: text always passes when the max is less than or equal to 2.5 times the min. This tool flags ratios over 2.5.
- **`clamp()` without a `rem` term is a warning, not a failure.** The brief listed it as something to flag. `clamp(1rem, 4vw, 2rem)` has no `rem` in the middle and still reaches 200% at 500% zoom, so failing it would be wrong. `--strict` makes warnings fail.
- **The simulation decides.** Ratio and unit checks only explain the result.
- **200% may be reached at any zoom level up to 500%.** W3C's Understanding page says text must be able to reach 200% "using at least one text scaling mechanism" and names no zoom level. 500% is the browser maximum used in Barvian's article. `--max-zoom` changes it.
- **Not everything MDN says fits this model.** MDN's `clamp()` page advises a max of at least twice the min. Under the 500% model a smaller ratio is safer, so that advice is not implemented.
- **Plain JavaScript, not TypeScript**, so the command also works when installed under `node_modules`.
- **Node 22 is the minimum.** The suite passes on 22 and 24. It fails on 20.

## Verification (2026-12-25)

- Sizes from `src/evaluate.js` were compared with Chrome for Testing 152 for 13 expressions at 5 widths and zoom 1, 2 and 5 (195 values). Zoom was reproduced by dividing the iframe size by the zoom factor. All matched within 0.1px except one, which was 0.12px off because Chrome rounded a 256.4px iframe to 256px. The script is not in the repo because it needs a browser.
- Bootstrap 5.3.3's `bootstrap.css`: 83 font sizes, 0 fail, 2 not checked. An early version wrongly failed `.display-1`, which led to the media query override handling.

## Prior art (searched 2026-12-25: GitHub, npm, Packagist, the web; PyPI by exact name only)

| Project | What it does | Difference |
| --- | --- | --- |
| [utopia-core](https://github.com/trys/utopia-core) 1.6.0 | Generates scales; `checkWCAG` returns failing widths | Takes numbers, does not read CSS |
| [fluid-tailwind](https://fluid.tw) 1.0.4 | Refuses to generate failing fluid type (`checkSC144`) | Its own Tailwind utilities only |
| [escala](https://github.com/kevinheineman/escala) (0 stars) | Scale generator "with WCAG guardrails" | Generator |
| [typescale](https://github.com/soplinger/typescale) (0 stars) | Scale planner with an off-scale CSS linter | Described as an off-scale linter, not a zoom check |
| [ESLint `relative-font-units`](https://github.com/eslint/css/blob/main/docs/rules/relative-font-units.md) | Restricts font units | Does not evaluate values |

No tool was found that audits existing CSS for this. Star counts for the first two could not be read because of GitHub rate limits. escala and typescale were judged by their GitHub descriptions only.

## Sources

- https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html
- https://www.w3.org/WAI/WCAG22/Techniques/failures/F94
- https://www.smashingmagazine.com/2023/11/addressing-accessibility-concerns-fluid-type/
- https://www.oddbird.net/2025/08/26/type-visual/
- https://developer.mozilla.org/en-US/docs/Web/CSS/clamp

## Later

- Model the switch between media queries while zooming.
- Stylelint plugin built on `src/check.js`.
- Container query units with a stated container size.

## Decisions for Vinay

1. **Ratio direction.** Built as "over 2.5 fails", against the brief, because of the source above.
2. **Warning or failure for clamp() without `rem`.** Default: warning.
3. **npm.** Not published. The name `clamp-zoom-check` returned 404 on npm on 2026-12-25. The README installs from a git clone.
