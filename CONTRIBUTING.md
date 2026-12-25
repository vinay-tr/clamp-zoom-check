# Contributing

Run `npm test` before you open a pull request. It needs Node 22 or newer and no network.

## What gets merged quickly

- A wrong result fixed, with the CSS that caused it added as a test.
- Support for a CSS unit or function that is currently reported as "not checked".
- A clearer message or a README correction.
- Any issue from the tracker, done on its own.

If you change the zoom maths, say which browser you compared it with.

## What gets closed

- New runtime dependencies.
- Network calls or telemetry.
- Checks unrelated to text resizing, such as contrast or line height.
- Pull requests that mix a refactor with a behaviour change.
- Changes to a pass or fail result without a test or a source.
