/**
 * Calcify — Smart Calculator
 * Pure ES6+ Vanilla JavaScript calculator engine, keyboard handler,
 * theme manager, clipboard utility, and persistent history.
 */

(() => {
  'use strict';

  const STORAGE_KEYS = {
    HISTORY: 'calcify_history_v1',
    THEME: 'calcify_theme_v1',
  };

  const MAX_HISTORY_ITEMS = 40;
  const MAX_INPUT_DIGITS = 16;

  /** @type {Record<string, string>} */
  const OPERATOR_SYMBOLS = {
    '+': '+',
    '-': '−',
    '*': '×',
    '/': '÷',
  };

  // DOM Element References
  const htmlRoot = document.documentElement;
  const displayValueEl = /** @type {HTMLOutputElement | null} */ (document.getElementById('display-value'));
  const expressionPreviewEl = document.getElementById('expression-preview');
  const errorBannerEl = document.getElementById('error-banner');
  const errorMessageEl = document.getElementById('error-message');

  const copyBtn = document.getElementById('copy-btn');
  const copyLabelEl = document.getElementById('copy-label');

  const themeToggleBtn = document.getElementById('theme-toggle');
  const themeLabelEl = document.getElementById('theme-label');

  const historyToggleBtn = document.getElementById('history-toggle');
  const historyPanelEl = document.getElementById('history-panel');
  const historyListEl = document.getElementById('history-list');
  const historyEmptyEl = document.getElementById('history-empty');
  const historyCountBadgeEl = document.getElementById('history-count-badge');
  const clearHistoryBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('clear-history-btn'));

  const keypadEl = document.querySelector('.keypad');
  const operatorButtons = Array.from(document.querySelectorAll('[data-operator]'));

  /**
   * Application State
   * @type {{
   *   currentInput: string,
   *   previousValue: number | null,
   *   operator: string | null,
   *   waitingForOperand: boolean,
   *   justEvaluated: boolean,
   *   lastOperator: string | null,
   *   lastOperand: number | null,
   *   expressionPreview: string,
   *   errorMessage: string | null,
   *   history: Array<{ id: string, expression: string, rawResult: string, formattedResult: string }>
   * }}
   */
  const state = {
    currentInput: '0',
    previousValue: null,
    operator: null,
    waitingForOperand: false,
    justEvaluated: false,
    lastOperator: null,
    lastOperand: null,
    expressionPreview: '',
    errorMessage: null,
    history: loadHistory(),
  };

  let copyFeedbackTimer = 0;

  /* ========================================================================
     Floating-Point Safe Arithmetic Engine (No eval)
     ======================================================================== */

  /**
   * Counts decimal digits of a finite number, including scientific notation.
   * @param {number} num
   * @returns {number}
   */
  function getDecimalCount(num) {
    const str = String(num);
    if (str.includes('e-')) {
      const parts = str.split('e-');
      const baseDec = parts[0].includes('.') ? parts[0].split('.')[1].length : 0;
      return baseDec + Number(parts[1]);
    }
    if (str.includes('e+')) {
      return 0;
    }
    return str.includes('.') ? str.split('.')[1].length : 0;
  }

  /**
   * Normalizes binary floating-point artifacts (e.g. 0.30000000000000004 -> 0.3)
   * and converts -0 into 0.
   * @param {number} num
   * @returns {number}
   */
  function normalizeFloat(num) {
    if (!Number.isFinite(num)) {
      return num;
    }
    if (num === 0) {
      return 0;
    }
    // Trim binary floating noise at 12 significant digits for typical scales
    const abs = Math.abs(num);
    if (abs >= 1e-12 && abs < 1e14) {
      const normalized = Number(num.toPrecision(12));
      return normalized === 0 ? 0 : normalized;
    }
    return num;
  }

  /**
   * Executes a binary math operation safely without eval().
   * @param {number} left
   * @param {number} right
   * @param {string} op
   * @returns {number}
   */
  function computeOperation(left, right, op) {
    if (!Number.isFinite(left) || !Number.isFinite(right)) {
      throw new Error('Invalid number in calculation.');
    }

    let result;

    switch (op) {
      case '+': {
        const precision = Math.max(getDecimalCount(left), getDecimalCount(right));
        if (precision <= 12) {
          const factor = 10 ** precision;
          const scaledLeft = Math.round(left * factor);
          const scaledRight = Math.round(right * factor);
          if (
            Number.isSafeInteger(scaledLeft) &&
            Number.isSafeInteger(scaledRight) &&
            Number.isSafeInteger(scaledLeft + scaledRight)
          ) {
            result = (scaledLeft + scaledRight) / factor;
            break;
          }
        }
        result = left + right;
        break;
      }

      case '-': {
        const precision = Math.max(getDecimalCount(left), getDecimalCount(right));
        if (precision <= 12) {
          const factor = 10 ** precision;
          const scaledLeft = Math.round(left * factor);
          const scaledRight = Math.round(right * factor);
          if (
            Number.isSafeInteger(scaledLeft) &&
            Number.isSafeInteger(scaledRight) &&
            Number.isSafeInteger(scaledLeft - scaledRight)
          ) {
            result = (scaledLeft - scaledRight) / factor;
            break;
          }
        }
        result = left - right;
        break;
      }

      case '*': {
        const decLeft = getDecimalCount(left);
        const decRight = getDecimalCount(right);
        if (decLeft + decRight <= 12) {
          const factorLeft = 10 ** decLeft;
          const factorRight = 10 ** decRight;
          const intLeft = Math.round(left * factorLeft);
          const intRight = Math.round(right * factorRight);
          if (
            Number.isSafeInteger(intLeft) &&
            Number.isSafeInteger(intRight) &&
            Number.isSafeInteger(intLeft * intRight)
          ) {
            result = (intLeft * intRight) / (factorLeft * factorRight);
            break;
          }
        }
        result = left * right;
        break;
      }

      case '/': {
        if (right === 0) {
          throw new Error('Cannot divide by zero');
        }
        result = left / right;
        break;
      }

      default:
        throw new Error('Unsupported operation');
    }

    if (!Number.isFinite(result)) {
      throw new Error('Result is too large to display');
    }

    return normalizeFloat(result);
  }

  /**
   * Converts a numeric result into a clean, unformatted string for internal state.
   * @param {number} num
   * @returns {string}
   */
  function formatNumberValue(num) {
    const clean = normalizeFloat(num);
    if (Math.abs(clean) >= 1e15 || (clean !== 0 && Math.abs(clean) < 1e-10)) {
      return clean.toExponential(8).replace(/\.?0+e/, 'e');
    }
    return String(clean);
  }

  /**
   * Formats a number string with thousand separators while preserving live decimal typing.
   * @param {string | number} value
   * @returns {string}
   */
  function formatDisplayNumber(value) {
    const raw = String(value);
    if (raw === '' || raw === '-') {
      return raw || '0';
    }
    if (raw.includes('e') || raw.includes('E')) {
      return raw;
    }

    const isNegative = raw.startsWith('-');
    const unsigned = isNegative ? raw.slice(1) : raw;
    const parts = unsigned.split('.');
    const intPart = parts[0] || '0';
    const decPart = parts.length > 1 ? parts[1] : null;

    const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const signPrefix = isNegative ? '-' : '';

    return decPart !== null ? `${signPrefix}${formattedInt}.${decPart}` : `${signPrefix}${formattedInt}`;
  }

  /* ========================================================================
     Calculator State Operations
     ======================================================================== */

  function clearAll() {
    state.currentInput = '0';
    state.previousValue = null;
    state.operator = null;
    state.waitingForOperand = false;
    state.justEvaluated = false;
    state.lastOperator = null;
    state.lastOperand = null;
    state.expressionPreview = '';
    state.errorMessage = null;

    if (displayValueEl) {
      displayValueEl.scrollLeft = 0;
    }
    if (copyBtn && copyLabelEl) {
      window.clearTimeout(copyFeedbackTimer);
      copyBtn.classList.remove('is-copied');
      copyLabelEl.textContent = 'Copy';
    }

    render();
  }

  function clearEntry() {
    if (state.errorMessage || state.justEvaluated) {
      clearAll();
      return;
    }
    state.currentInput = '0';
    state.waitingForOperand = false;
    if (displayValueEl) {
      displayValueEl.scrollLeft = 0;
    }
    render();
  }

  /**
   * Handles digit buttons 0–9.
   * @param {string} digit
   */
  function inputDigit(digit) {
    if (state.errorMessage) {
      clearAll();
    }

    if (state.justEvaluated) {
      state.currentInput = digit;
      state.previousValue = null;
      state.operator = null;
      state.expressionPreview = '';
      state.justEvaluated = false;
      state.waitingForOperand = false;
      render();
      return;
    }

    if (state.waitingForOperand) {
      state.currentInput = digit;
      state.waitingForOperand = false;
      render();
      return;
    }

    const digitCount = state.currentInput.replace(/[-.]/g, '').length;
    if (digitCount >= MAX_INPUT_DIGITS) {
      return;
    }

    if (state.currentInput === '0') {
      state.currentInput = digit;
    } else if (state.currentInput === '-0') {
      state.currentInput = `-${digit}`;
    } else {
      state.currentInput += digit;
    }

    render();
  }

  function inputDecimal() {
    if (state.errorMessage) {
      clearAll();
    }

    if (state.justEvaluated) {
      state.currentInput = '0.';
      state.previousValue = null;
      state.operator = null;
      state.expressionPreview = '';
      state.justEvaluated = false;
      state.waitingForOperand = false;
      render();
      return;
    }

    if (state.waitingForOperand) {
      state.currentInput = '0.';
      state.waitingForOperand = false;
      render();
      return;
    }

    if (state.currentInput === '-') {
      state.currentInput = '-0.';
      render();
      return;
    }

    if (!state.currentInput.includes('.')) {
      state.currentInput += '.';
      render();
    }
  }

  function handleBackspace() {
    if (state.errorMessage) {
      clearAll();
      return;
    }

    if (state.waitingForOperand) {
      return;
    }

    if (state.justEvaluated) {
      state.expressionPreview = '';
      state.justEvaluated = false;
    }

    if (state.currentInput.length <= 1 || (state.currentInput.length === 2 && state.currentInput.startsWith('-'))) {
      state.currentInput = '0';
    } else {
      state.currentInput = state.currentInput.slice(0, -1);
      if (state.currentInput === '-' || state.currentInput === '-0') {
        state.currentInput = '0';
      }
    }

    render();
  }

  function handlePercent() {
    if (state.errorMessage || state.currentInput === '-') {
      return;
    }

    const current = parseFloat(state.currentInput);
    if (!Number.isFinite(current)) {
      return;
    }

    try {
      if (state.previousValue !== null && state.operator !== null && !state.waitingForOperand) {
        const percentResult =
          state.operator === '+' || state.operator === '-'
            ? computeOperation(state.previousValue, computeOperation(current, 100, '/'), '*')
            : computeOperation(current, 100, '/');
        const rawPercent = formatNumberValue(percentResult);
        state.currentInput = rawPercent;
        state.expressionPreview = `${formatDisplayNumber(state.previousValue)} ${OPERATOR_SYMBOLS[state.operator]} ${formatDisplayNumber(rawPercent)}`;
        state.waitingForOperand = false;
        state.justEvaluated = false;
        render();
        return;
      }

      const percentResult = computeOperation(current, 100, '/');
      const rawPercent = formatNumberValue(percentResult);
      const exprText = `${formatDisplayNumber(current)}% =`;
      addHistoryEntry(exprText, rawPercent);

      state.currentInput = rawPercent;
      state.previousValue = percentResult;
      state.operator = null;
      state.expressionPreview = exprText;
      state.waitingForOperand = false;
      state.justEvaluated = true;
      render();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Invalid percentage operation');
    }
  }

  /**
   * Handles +, -, *, / operator selection and consecutive chaining.
   * Also supports leading '-' and negative operands after '*' or '/'.
   * @param {string} nextOp
   */
  function handleOperator(nextOp) {
    if (state.errorMessage) {
      return;
    }

    // Allow starting a negative number from initial 0 with '-'
    if (
      nextOp === '-' &&
      state.previousValue === null &&
      state.operator === null &&
      !state.justEvaluated &&
      state.currentInput === '0'
    ) {
      state.currentInput = '-';
      render();
      return;
    }

    // Cancel incomplete '-' when another operator is pressed
    if (state.currentInput === '-') {
      if (nextOp === '-') {
        return;
      }
      if (state.operator !== null && state.previousValue !== null) {
        state.currentInput = formatNumberValue(state.previousValue);
        state.operator = nextOp;
        state.waitingForOperand = true;
        state.expressionPreview = `${formatDisplayNumber(state.previousValue)} ${OPERATOR_SYMBOLS[nextOp]}`;
        render();
        return;
      }
      state.currentInput = '0';
    }

    // Allow entering a negative second operand after '*' or '/' (e.g. 10 * -5)
    if (
      nextOp === '-' &&
      (state.operator === '*' || state.operator === '/') &&
      state.waitingForOperand
    ) {
      state.currentInput = '-';
      state.waitingForOperand = false;
      render();
      return;
    }

    const inputValue = parseFloat(state.currentInput);
    if (!Number.isFinite(inputValue)) {
      showError('Invalid number input');
      return;
    }

    // Pressing operators repeatedly updates the pending operator cleanly
    if (state.operator !== null && state.waitingForOperand) {
      state.operator = nextOp;
      state.expressionPreview = `${formatDisplayNumber(state.previousValue ?? 0)} ${OPERATOR_SYMBOLS[nextOp]}`;
      render();
      return;
    }

    if (state.previousValue === null || state.justEvaluated) {
      state.previousValue = inputValue;
      state.operator = nextOp;
      state.waitingForOperand = true;
      state.justEvaluated = false;
      state.expressionPreview = `${formatDisplayNumber(inputValue)} ${OPERATOR_SYMBOLS[nextOp]}`;
      render();
      return;
    }

    // Chain pending calculation before queuing the new operator
    try {
      const result = computeOperation(state.previousValue, inputValue, state.operator);
      const exprText = `${formatDisplayNumber(state.previousValue)} ${OPERATOR_SYMBOLS[state.operator]} ${formatDisplayNumber(inputValue)} =`;
      const rawResult = formatNumberValue(result);

      addHistoryEntry(exprText, rawResult);

      state.previousValue = result;
      state.currentInput = rawResult;
      state.operator = nextOp;
      state.waitingForOperand = true;
      state.justEvaluated = false;
      state.expressionPreview = `${formatDisplayNumber(rawResult)} ${OPERATOR_SYMBOLS[nextOp]}`;
      render();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Calculation error');
    }
  }

  function handleEquals() {
    if (state.errorMessage || state.currentInput === '-') {
      return;
    }

    const inputValue = parseFloat(state.currentInput);
    if (!Number.isFinite(inputValue)) {
      showError('Invalid expression');
      return;
    }

    if (state.operator !== null && state.previousValue !== null) {
      try {
        const result = computeOperation(state.previousValue, inputValue, state.operator);
        const exprText = `${formatDisplayNumber(state.previousValue)} ${OPERATOR_SYMBOLS[state.operator]} ${formatDisplayNumber(inputValue)} =`;
        const rawResult = formatNumberValue(result);

        addHistoryEntry(exprText, rawResult);

        state.lastOperator = state.operator;
        state.lastOperand = inputValue;
        state.previousValue = result;
        state.currentInput = rawResult;
        state.expressionPreview = exprText;
        state.operator = null;
        state.waitingForOperand = false;
        state.justEvaluated = true;
        render();
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Calculation error');
      }
      return;
    }

    // Repeat last operation on consecutive '=' presses
    if (state.justEvaluated && state.lastOperator !== null && state.lastOperand !== null) {
      try {
        const result = computeOperation(inputValue, state.lastOperand, state.lastOperator);
        const exprText = `${formatDisplayNumber(inputValue)} ${OPERATOR_SYMBOLS[state.lastOperator]} ${formatDisplayNumber(state.lastOperand)} =`;
        const rawResult = formatNumberValue(result);

        addHistoryEntry(exprText, rawResult);

        state.previousValue = result;
        state.currentInput = rawResult;
        state.expressionPreview = exprText;
        render();
      } catch (err) {
        showError(err instanceof Error ? err.message : 'Calculation error');
      }
      return;
    }

    state.expressionPreview = `${formatDisplayNumber(inputValue)} =`;
    state.justEvaluated = true;
    render();
  }

  /**
   * Displays a friendly, non-crashing error state.
   * @param {string} message
   */
  function showError(message) {
    state.errorMessage = message;
    state.operator = null;
    state.previousValue = null;
    state.waitingForOperand = false;
    state.justEvaluated = false;
    render();
  }

  /* ========================================================================
     History Persistence & Rendering
     ======================================================================== */

  function loadHistory() {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.HISTORY);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveHistory() {
    try {
      localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(state.history));
    } catch {
      // Ignore storage quota issues cleanly
    }
  }

  /**
   * @param {string} expression
   * @param {string} rawResult
   */
  function addHistoryEntry(expression, rawResult) {
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      expression,
      rawResult,
      formattedResult: formatDisplayNumber(rawResult),
    };

    state.history.unshift(entry);
    if (state.history.length > MAX_HISTORY_ITEMS) {
      state.history.length = MAX_HISTORY_ITEMS;
    }

    saveHistory();
    renderHistory();
  }

  function clearHistory() {
    state.history = [];
    saveHistory();
    renderHistory();
  }

  function renderHistory() {
    if (!historyListEl || !historyEmptyEl || !clearHistoryBtn || !historyCountBadgeEl) {
      return;
    }

    const count = state.history.length;
    historyCountBadgeEl.textContent = String(count);
    clearHistoryBtn.disabled = count === 0;
    historyEmptyEl.hidden = count > 0;

    historyListEl.textContent = '';
    if (count === 0) {
      return;
    }

    const fragment = document.createDocumentFragment();
    state.history.forEach((item) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'history-item-btn';
      btn.setAttribute('aria-label', `Reuse result ${item.formattedResult} from ${item.expression}`);

      const exprSpan = document.createElement('span');
      exprSpan.className = 'history-expr';
      exprSpan.textContent = item.expression;

      const resultSpan = document.createElement('span');
      resultSpan.className = 'history-result';
      resultSpan.textContent = item.formattedResult;

      btn.appendChild(exprSpan);
      btn.appendChild(resultSpan);
      btn.addEventListener('click', () => {
        state.errorMessage = null;
        state.currentInput = item.rawResult;
        state.expressionPreview = item.expression;
        state.previousValue = null;
        state.operator = null;
        state.waitingForOperand = false;
        state.justEvaluated = true;
        render();
      });

      li.appendChild(btn);
      fragment.appendChild(li);
    });

    historyListEl.appendChild(fragment);
  }

  /* ========================================================================
     UI Rendering
     ======================================================================== */

  function render() {
    if (displayValueEl) {
      const formatted = state.errorMessage ? 'Error' : formatDisplayNumber(state.currentInput);
      displayValueEl.textContent = formatted;

      displayValueEl.classList.remove('is-compact', 'is-ultra-compact');
      if (formatted.length > 15) {
        displayValueEl.classList.add('is-ultra-compact');
      } else if (formatted.length > 11) {
        displayValueEl.classList.add('is-compact');
      }
    }

    if (expressionPreviewEl) {
      expressionPreviewEl.textContent = state.expressionPreview;
    }

    operatorButtons.forEach((btn) => {
      const op = btn.getAttribute('data-operator');
      btn.classList.toggle('is-active', Boolean(state.operator && op === state.operator));
    });

    if (errorBannerEl && errorMessageEl) {
      if (state.errorMessage) {
        errorMessageEl.textContent = state.errorMessage;
        errorBannerEl.hidden = false;
      } else {
        errorMessageEl.textContent = '';
        errorBannerEl.hidden = true;
      }
    }
  }

  /* ========================================================================
     Theme & Clipboard & Mobile Drawer
     ======================================================================== */

  function applyTheme(theme) {
    const resolved = theme === 'light' ? 'light' : 'dark';
    htmlRoot.setAttribute('data-theme', resolved);

    if (themeLabelEl && themeToggleBtn) {
      if (resolved === 'light') {
        themeLabelEl.textContent = 'Dark';
        themeToggleBtn.setAttribute('aria-label', 'Switch to dark theme');
      } else {
        themeLabelEl.textContent = 'Light';
        themeToggleBtn.setAttribute('aria-label', 'Switch to light theme');
      }
    }

    try {
      localStorage.setItem(STORAGE_KEYS.THEME, resolved);
    } catch {
      // Ignore storage errors
    }
  }

  function initTheme() {
    let savedTheme = 'dark';
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.THEME);
      if (stored === 'light' || stored === 'dark') {
        savedTheme = stored;
      }
    } catch {
      savedTheme = 'dark';
    }
    applyTheme(savedTheme);
  }

  async function copyCurrentResult() {
    if (!copyBtn || !copyLabelEl) return;
    const textToCopy = state.errorMessage ? state.errorMessage : state.currentInput;
    let copied = false;

    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(textToCopy);
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      try {
        const tempInput = document.createElement('textarea');
        tempInput.value = textToCopy;
        tempInput.setAttribute('readonly', '');
        tempInput.style.position = 'fixed';
        tempInput.style.opacity = '0';
        document.body.appendChild(tempInput);
        tempInput.select();
        copied = document.execCommand('copy');
        document.body.removeChild(tempInput);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      copyBtn.classList.add('is-copied');
      copyLabelEl.textContent = 'Copied';
    } else {
      copyBtn.classList.remove('is-copied');
      copyLabelEl.textContent = 'Unavailable';
    }

    window.clearTimeout(copyFeedbackTimer);
    copyFeedbackTimer = window.setTimeout(() => {
      copyBtn.classList.remove('is-copied');
      copyLabelEl.textContent = 'Copy';
    }, 1500);
  }

  /* ========================================================================
     Event Delegation & Keyboard Support
     ======================================================================== */

  /**
   * Dispatches action for any keypad or display toolbar button.
   * @param {HTMLElement} button
   */
  function handleButtonActivation(button) {
    const digit = button.getAttribute('data-digit');
    const operator = button.getAttribute('data-operator');
    const action = button.getAttribute('data-action');

    if (digit !== null) {
      inputDigit(digit);
      return;
    }
    if (operator !== null) {
      handleOperator(operator);
      return;
    }

    switch (action) {
      case 'decimal':
        inputDecimal();
        break;
      case 'equals':
        handleEquals();
        break;
      case 'clear-all':
        clearAll();
        break;
      case 'clear-entry':
        clearEntry();
        break;
      case 'backspace':
        handleBackspace();
        break;
      case 'percent':
        handlePercent();
        break;
      default:
        break;
    }
  }

  /**
   * Briefly animates the visual button matching a physical keyboard press.
   * @param {string} keySelectorValue
   */
  function pulseButtonForKey(keySelectorValue) {
    const escaped =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(keySelectorValue)
        : keySelectorValue.replace(/["\\]/g, '\\$&');
    const btn = document.querySelector(`[data-key="${escaped}"]`);
    if (!btn) return;
    btn.classList.add('is-pressed');
    window.setTimeout(() => {
      btn.classList.remove('is-pressed');
    }, 130);
  }

  function handleKeyDown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }

    const { key } = event;

    if (/^[0-9]$/.test(key)) {
      event.preventDefault();
      inputDigit(key);
      pulseButtonForKey(key);
      return;
    }

    if (key === '.' || key === ',') {
      event.preventDefault();
      inputDecimal();
      pulseButtonForKey('.');
      return;
    }

    if (key === '+' || key === '-' || key === '*' || key === '/') {
      event.preventDefault();
      handleOperator(key);
      pulseButtonForKey(key);
      return;
    }

    if (key === 'Enter' || key === '=') {
      event.preventDefault();
      handleEquals();
      pulseButtonForKey('Enter');
      return;
    }

    if (key === 'Backspace') {
      event.preventDefault();
      handleBackspace();
      pulseButtonForKey('Backspace');
      return;
    }

    if (key === 'Escape') {
      event.preventDefault();
      clearAll();
      pulseButtonForKey('Escape');
      return;
    }

    if (key === 'Delete') {
      event.preventDefault();
      clearEntry();
      pulseButtonForKey('Delete');
      return;
    }

    if (key === '%') {
      event.preventDefault();
      handlePercent();
      pulseButtonForKey('%');
    }
  }

  function bindEvents() {
    if (keypadEl) {
      keypadEl.addEventListener('click', (event) => {
        const target = /** @type {HTMLElement | null} */ (event.target);
        const button = target ? /** @type {HTMLElement | null} */ (target.closest('button')) : null;
        if (button) {
          handleButtonActivation(button);
        }
      });
    }

    if (copyBtn) {
      copyBtn.addEventListener('click', copyCurrentResult);
    }

    if (themeToggleBtn) {
      themeToggleBtn.addEventListener('click', () => {
        const current = htmlRoot.getAttribute('data-theme');
        applyTheme(current === 'light' ? 'dark' : 'light');
      });
    }

    if (historyToggleBtn && historyPanelEl) {
      historyToggleBtn.addEventListener('click', () => {
        const isOpen = historyPanelEl.classList.toggle('is-open');
        historyToggleBtn.setAttribute('aria-expanded', String(isOpen));
      });
    }

    if (clearHistoryBtn) {
      clearHistoryBtn.addEventListener('click', clearHistory);
    }

    document.addEventListener('keydown', handleKeyDown);
  }

  // Initialize Calcify
  initTheme();
  bindEvents();
  renderHistory();
  render();
})();
