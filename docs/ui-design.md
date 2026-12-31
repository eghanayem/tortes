# Tortes interface

The landing page and workspace share the same type scale, controls, and color tokens. The visual references are the public [Grok product page](https://grok.com/product/grok) and [SpaceX SI homepage](https://spacexsi.com/). The React components keep Tortes routes, form handlers, and account boundaries.

## Source mapping

| Reference | Tortes implementation |
| --- | --- |
| Grok hero and product list | [Landing](../artifacts/steady/src/pages/landing.tsx) adapts the twelve-column grid, 44/60/68 px heading, 525 weight, 1.02 line height, pill links and 28 px product cards. The three illustrations use static examples. |
| SpaceX SI hero and controls | [Brand components](../artifacts/steady/src/components/steady/brand.tsx) adapt the rule with an 8 px signal mark and the expanding arrow geometry. [Time illustrations](../artifacts/steady/src/components/steady/time-dial.tsx) use original SVG paths and dotted strokes. The dial is decorative. Elapsed time comes from the Today timer. |
| Shared typography | X VF uses weight 200–800 and optical size 12–48. Display type uses optical size 48. Geist Mono handles compact quantities. [Font setup](../README.md#local-typography) is optional. Verify redistribution rights before publishing custom fonts. |
| Workspace | [Theme](../artifacts/steady/src/index.css) defines the palette, type, and motion. [Shell](../artifacts/steady/src/components/steady/shell.tsx) keeps the timer and profile accessible with desktop navigation or mobile shortcuts and More. [PageHeader and Panel](../artifacts/steady/src/components/steady/bits.tsx) supply common hierarchy. |

## Review a change

1. Check the landing page at 320, 768, and 1440 px. Verify the sign-in and sign-up links preserve a valid return destination. Expand each question using the keyboard.
2. In a development account, check Today before creating a job, then create one. Expand and collapse session details, clock in, navigate away and return, and clock out. Confirm the session in Sessions.
3. At tablet width, check that job totals, Start and Add sub-job remain reachable. Check the mobile More menu, calendar controls, map filters and profile menu.
4. Test with reduced motion enabled and with the optional local fonts absent. Follow the [testing guide](testing.md) for automated checks.
