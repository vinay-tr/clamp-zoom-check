# Day-one issues

`publish.sh` creates one GitHub issue per `##` heading below.

## Add an ignore comment for a single declaration

Some large decorative text is allowed to fail on purpose. There is no way to say so today.

**Change:** skip a `font-size` or `font` declaration when the comment `/* clamp-zoom-check-ignore */` comes directly before it. The tokenizer in `src/tokenizer.js` currently drops comments, so it needs to pass this one on.

**Done when:** an ignored `5vw` no longer affects the exit code, the next declaration is still checked, and both have tests.

## Print GitHub Actions annotations with --format github

Failures would be easier to act on if they appeared on the changed lines of a pull request.

**Change:** add `--format github` in `src/cli.js`, printing one `::error file=...,line=...,col=...::message` line per failure and `::warning` per warning. Escape `%`, carriage returns and newlines in messages.

**Done when:** a test checks the exact output for `fixtures/failing.css`.

## Check style blocks in HTML files

`<style>` blocks in `.html` files are not read.

**Change:** when a file ends in `.html`, check the contents of each `<style>` element. Keep line numbers correct for the HTML file, for example by replacing everything outside the blocks with spaces and keeping the newlines.

**Done when:** a fixture with two `<style>` blocks reports the right line numbers.

## Support the ch and ex units with an approximate size

`font-size: 2ch` is reported as "not checked". Both units grow with zoom, so an approximation is enough to be useful.

**Change:** treat `ch` and `ex` as 0.5em in `src/evaluate.js`, the fallback CSS Values describes for when the real measure is not available. Link the spec in a comment and confirm the fallback there first.

**Done when:** `calc(1ch + 5vw)` gets a result, and the README gotcha about skipped units is updated.

## Add --fail-on-skip

Values the tool cannot read do not change the exit code, so a CI job can pass without checking everything.

**Change:** add a `--fail-on-skip` flag in `src/cli.js` that returns 1 when any result has the status `skip`.

**Done when:** `font-size: 2cqi` exits 0 without the flag and 1 with it, and `--help` and the README mention it.

## Support the round() function

`round(1rem + 2vw, 1px)` is reported as "not checked".

**Change:** parse and evaluate `round()` in `src/evaluate.js`, including the optional strategies `nearest`, `up`, `down` and `to-zero`. The step is a length too, so it must scale with zoom when it is in `px` or `rem`.

**Done when:** each strategy has a test, and a step of 0 is reported as "not checked" instead of giving `NaN`.

## Say "1 font size" when there is only one

The summary line reads `1 font sizes in 1 file`.

**Change:** use the singular in `src/cli.js` when the count is 1, and update the two README examples that show it.

**Done when:** a CLI test covers one and several font sizes.
