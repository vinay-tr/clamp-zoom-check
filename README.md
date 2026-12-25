# clamp-zoom-check

Finds CSS font sizes that cannot grow to 200% when someone zooms the page ([WCAG 1.4.4 Resize Text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html)).

It is for front-end developers and accessibility testers who use `clamp()` or `vw` for fluid type and want a check that runs on the CSS they already have.

```console
$ node bin/clamp-zoom-check.js fixtures/mixed.css
FAIL  fixtures/mixed.css:6:6  h1
      value   font-size: var(--step-5)
      means   clamp(1.25rem, 0.25rem + 5vw, 5rem)  (--step-5 at fixtures/mixed.css:3)
      why     max is 4x min (limit 2.5x), so the cap stops the text before 200% [clamp-ratio]
      widths  921px to 1920px
      worst   grows to 125% at 1520px wide
      try     clamp(1.25rem, 0.25rem + 5vw, 3.125rem)

WARN  fixtures/mixed.css:7:9  .card
      value   font-size: clamp(16px, 4vw, 32px)
      why     reaches 200%, but the middle value has no rem or em, so between the bounds it ignores the browser font-size setting [no-rem-term]

SKIP  fixtures/mixed.css:8:10  .badge
      value   font-size: 2cqi
      why     unit "cqi" is not supported [not-checked]

4 font sizes in 1 file: 1 fail, 1 warn, 1 not checked, 1 pass
```

## Install and run

You need Node 22 or newer. There are no dependencies to install.

```sh
git clone https://github.com/vinay-tr/clamp-zoom-check.git
cd clamp-zoom-check
npm test
node bin/clamp-zoom-check.js fixtures/mixed.css
```

Then point it at your own files or folders:

```sh
node bin/clamp-zoom-check.js path/to/styles
```

The exit code is 0 when nothing fails, 1 when something fails and 2 when the tool could not run. `--help` lists every option.

## Examples

**Text sized only in `vw`.** Zoom does not change it at all.

```console
$ echo '.hero { font-size: 5vw }' | node bin/clamp-zoom-check.js -
FAIL  <stdin>:1:9  .hero
      value   font-size: 5vw
      why     only viewport units, so zoom does not change the text size [viewport-only]
      widths  320px to 1920px
      worst   grows to 100% at 320px wide
      try     clamp(1rem, 0.7rem + 1.5vw, 2.5rem)

1 font sizes in 1 file: 1 fail, 0 warn, 0 not checked, 0 pass
```

**A `calc()` whose `rem` part is too small.** It has a `rem`, and still fails on wide screens.

```console
$ echo '.lead { font-size: calc(0.25rem + 3vw) }' | node bin/clamp-zoom-check.js -
FAIL  <stdin>:1:9  .lead
      value   font-size: calc(0.25rem + 3vw)
      why     the part that zooms is too small next to the viewport part [zoom-too-small]
      widths  401px to 1920px
      worst   grows to 126% at 1920px wide
      try     clamp(1rem, 0.7rem + 1.5vw, 2.5rem)

1 font sizes in 1 file: 1 fail, 0 warn, 0 not checked, 0 pass
```

**From JavaScript.**

```js
import { checkCss } from './src/check.js';

const [result] = checkCss('h1 { font-size: clamp(1rem, 6vw, 4rem) }');
console.log(result.status, result.suggestion);
// fail clamp(1rem, 6vw, 2.5rem)
```

## How it works

Browser zoom enlarges `rem`, `em` and `px`, but not `vw`. For each `font-size` (and `font`) the tool computes the on-screen size at every pixel width from 320 to 1920, at 100% and at zoom levels up to 500%. If no zoom level doubles the text at some width, that width fails.

| Result | Rule | Meaning |
| --- | --- | --- |
| FAIL | `viewport-only` | Only viewport units |
| FAIL | `clamp-ratio` | The max is over 2.5 times the min, and the cap gets in the way |
| FAIL | `zoom-too-small` | The `rem` or `px` part is too small next to the viewport part |
| WARN | `no-rem-term` | Reaches 200%, but the middle value of `clamp()` has no `rem` or `em` |
| WARN | `ratio-not-guaranteed` | Passes at the widths tested, but the ratio is over 2.5 |
| SKIP | `not-checked` | The tool could not read the value, so check it by hand |

The 2.5 limit is 500% divided by 200%. A `clamp()` with a max of at most 2.5 times its min always passes at 500% zoom. Maxwell Barvian worked this out in [Addressing Accessibility Concerns With Using Fluid Type](https://www.smashingmagazine.com/2023/11/addressing-accessibility-concerns-fluid-type/).

Each suggested fix has been run through the same check before it is shown. It may change your design at some widths, so look at it before you paste it.

## Why it exists

[utopia-core](https://github.com/trys/utopia-core) and [fluid-tailwind](https://fluid.tw) already do this kind of check, on the type scales they generate. If you use either one, you may not need this. This tool reads any plain CSS file, including hand-written `clamp()`, `calc()`, `min()`, `max()` and values behind `var()`.

ESLint's [`relative-font-units`](https://github.com/eslint/css/blob/main/docs/rules/relative-font-units.md) rule restricts which units you may use. It answers a different question, because `clamp(1rem, 6vw, 4rem)` contains `rem` and still fails.

## Gotchas

- **A pass is not WCAG conformance.** This checks text size only. SC 1.4.4 also requires that zooming loses no content or functionality.
- **It assumes zoom goes up to 500%.** WCAG does not name a zoom level. Use `--max-zoom 3` if you support a browser that stops at 300%. Barvian also notes that Safari can zoom differently.
- **Zooming can trigger another media query.** The tool applies width queries to decide where a rule is active, and sees when a later query overrides the same selector in the same file. It does not model the switch to a different rule while zooming, so confirm those cases in a browser.
- **It does not match selectors to HTML.** `em` and `%` are treated as relative to 16px, so an `em` inside a failing parent can pass.
- **Skipped values do not change the exit code.** These include `cqi`, `ch`, `round()` and custom properties defined outside the files you passed.
- **`vh`, `vmin` and `vmax` use a 900px viewport height.** Change it with `--height`.
- **It reads CSS, not Sass or Less.** Run it on the compiled output.

## License

MIT, Copyright (c) 2026 Vinay Kumar. See [CONTRIBUTING.md](CONTRIBUTING.md) to help.
