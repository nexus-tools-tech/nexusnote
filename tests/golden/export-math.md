# Export Math Test

This fixture validates that exported HTML renders mathematics correctly via KaTeX.

## Inline Math

Simple inline: $a^2 + b^2 = c^2$

Greek letters: $\alpha + \beta = \gamma$

Complex inline: $\frac{d}{dx}e^x = e^x$

## Display Math

Standard integral:
$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

Matrix:
$$
\begin{pmatrix}
a & b \\
c & d
\end{pmatrix}
$$

## Mixed Content

Text with $E = mc^2$ inline formula and **bold** text and $F = ma$ another formula.

A paragraph with a display formula:

$$
\sum_{k=1}^{n} k = \frac{n(n+1)}{2}
$$

Followed by more text.

## Footnotes with Math

Text with math footnote[^math].

[^math]: This footnote contains $x^2 + y^2 = z^2$ inline math.
