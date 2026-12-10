# Calcify — Smart Calculator

A responsive, accessible calculator web application built with **HTML5**, **CSS3**, and **Vanilla JavaScript (ES6+)** for **CodeAlpha Frontend Development Internship — Task 2**.

## Features

- **Core Arithmetic**: Addition (`+`), subtraction (`−`), multiplication (`×`), division (`÷`), percentage (`%`), decimal numbers, and negative values (`−`).
- **Floating-Point Precision**: Integer-scaled arithmetic and normalization prevent binary floating-point artifacts (such as `0.1 + 0.2 = 0.30000000000000004`) without using `eval()`.
- **Safe Error Handling**: Division by zero (`10 ÷ 0`) and out-of-range outputs display friendly inline error messages and recover cleanly.
- **Consecutive Calculations**: Supports chained operations (`25 + 15 × 2`), repeated `=` evaluation, and safe operator switching without invalid states.
- **Full Keyboard Support**:
  - `0–9` — Number input
  - `+`, `-`, `*`, `/` — Arithmetic operators
  - `Enter` or `=` — Evaluate expression
  - `Backspace` — Remove last digit
  - `Escape` — Clear All (`AC`)
  - `Delete` — Clear Entry (`CE`)
  - `.` — Decimal point
  - `%` — Percentage
- **Calculation History**: Stores recent calculations in `localStorage`, supports clicking any entry to reuse its result, and includes a **Clear** button.
- **Copy Result & Light/Dark Theme**: One-click clipboard copy with confirmation and persistent Light/Dark mode toggle.

## Project Structure

- `index.html` — Semantic HTML5 calculator layout, display, keypad, and history panel.
- `style.css` — Charcoal/navy dark theme with purple and electric blue accents, light theme variables, responsive breakpoints, and tactile button transitions.
- `script.js` — Pure ES6+ calculator engine, keyboard listener, theme switcher, and `localStorage` history manager.
- `README.md` — Project overview, features, and usage guide.

## Running Locally

Open `index.html` over any local static server (or `npm run dev`), or serve the directory with:

```bash
npx serve .
```
