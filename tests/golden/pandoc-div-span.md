# Pandoc Div and Span Test

## Fenced Divs

::: {.note #important-note}
This is a note inside a fenced div.
It can span multiple paragraphs.

And this is another paragraph within the same div.
:::

::: {.warning}
**Warning:** This is a warning div with **bold** text.
:::

::: {.example}
An example div with `inline code`.
:::

## Inline Spans

This is [regular text]{.highlight} with a span.

Some [blue text]{style="color: blue"} inline.

## Div with attributes

::: {#main-content .container role="main"}
Primary content goes here.
:::
