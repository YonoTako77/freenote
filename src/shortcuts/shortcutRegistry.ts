export type ShortcutActionId =
  | 'eyedropperInstant'
  | 'toolPen'
  | 'toolWatercolor'
  | 'toolOil'
  | 'toolSpray'
  | 'toolFill'
  | 'toolSelect'
  | 'toolEraser'
  | 'toolHand'
  | 'brushSmaller'
  | 'brushLarger'
  | 'layer1'
  | 'layer2'
  | 'layer3'
  | 'layer4'
  | 'toggleLayers'
  | 'zoomIn'
  | 'zoomOut'
  | 'rotateLeft'
  | 'rotateRight'
  | 'resetRotation'
  | 'resetView'
  | 'prevPage'
  | 'nextPage'
  | 'toggleToc'
  | 'undo'
  | 'redo'
  | 'copySelection'
  | 'cutSelection'
  | 'pasteSelection'
  | 'deselect'
  | 'exportImage'
  | 'toggleShortcuts';

export type ShortcutCategory =
  | 'スポイト・ブラシ'
  | '描画ツール'
  | 'レイヤー'
  | 'ページ・表示操作'
  | '編集・保存';

export interface KeyBinding {
  /**
   * Physical KeyboardEvent.code (or 'Alt' for either Alt/Option key).
   * Empty string '' denotes a layout-independent logical symbol shortcut
   * (e.g. '[', ']', '+', '-', '?') that works identically on JIS and US keyboards.
   */
  code: string;
  /** Exact printed key character from the user's keyboard (e.g. '[', ']', '@', ':', '¥', '+') */
  key?: string;
  /** Ctrl on Windows/Linux, Command (Meta) on macOS */
  mod: boolean;
  shift: boolean;
  alt: boolean;
}

export interface ShortcutMeta {
  id: ShortcutActionId;
  category: ShortcutCategory;
  label: string;
  description?: string;
  defaultBinding: KeyBinding;
}

export type ShortcutMap = Record<ShortcutActionId, KeyBinding>;

const STORAGE_KEY = 'shironote-shortcuts-v1';

// Optional Keyboard Layout API cache (Chromium) for accurate JIS/ISO symbol resolution even when IME sends e.key === 'Process'
let cachedLayoutMap: Map<string, string> | null = null;

if (typeof navigator !== 'undefined') {
  const navWithKeyboard = navigator as Navigator & {
    keyboard?: {getLayoutMap?: () => Promise<Map<string, string>>};
  };
  if (typeof navWithKeyboard.keyboard?.getLayoutMap === 'function') {
    navWithKeyboard.keyboard
      .getLayoutMap()
      .then((layoutMap) => {
        cachedLayoutMap = layoutMap;
      })
      .catch(() => {
        // Ignore in restricted iframe contexts; e.key handles direct symbol resolution
      });
  }
}

const FULLWIDTH_SYMBOL_MAP: Record<string, string> = {
  '「': '[',
  '」': ']',
  '［': '[',
  '］': ']',
  '＋': '+',
  '－': '-',
  'ー': '-',
  '？': '?',
  '＠': '@',
  '：': ':',
  '；': ';',
  '＾': '^',
  '￥': '¥',
  '、': ',',
  '。': '.',
  '・': '/',
  '／': '/',
  '｛': '{',
  '｝': '}',
  '＜': '<',
  '＞': '>',
  '＊': '*',
  '＝': '=',
  '〜': '~',
  '～': '~',
  '＿': '_',
  '｜': '|',
  '！': '!',
  '＃': '#',
  '＄': '$',
  '％': '%',
  '＆': '&',
  '（': '(',
  '）': ')',
};

// Symbols that already express a shifted key (omit redundant "Shift+" prefix in display)
const INHERENT_SHIFT_SYMBOLS = new Set([
  '+',
  '*',
  '?',
  '{',
  '}',
  '<',
  '>',
  '!',
  '"',
  '#',
  '$',
  '%',
  '&',
  '(',
  ')',
  '~',
  '|',
  '_',
  '=',
  '`',
]);

export function normalizeLogicalKey(rawKey: string): string {
  if (FULLWIDTH_SYMBOL_MAP[rawKey]) {
    return FULLWIDTH_SYMBOL_MAP[rawKey];
  }
  if (rawKey.length === 1 && rawKey >= 'a' && rawKey <= 'z') {
    return rawKey.toUpperCase();
  }
  return rawKey;
}

function resolveEventLogicalKey(e: KeyboardEvent): string | null {
  if (
    e.key &&
    e.key !== 'Process' &&
    e.key !== 'Unidentified' &&
    e.key !== 'Dead' &&
    e.key.length === 1 &&
    e.key !== ' '
  ) {
    return normalizeLogicalKey(e.key);
  }
  if (cachedLayoutMap && e.code) {
    const mapped = cachedLayoutMap.get(e.code);
    if (mapped && mapped.length === 1) {
      return normalizeLogicalKey(mapped);
    }
  }
  return null;
}

export const SHORTCUT_CATEGORIES: readonly ShortcutCategory[] = [
  'スポイト・ブラシ',
  '描画ツール',
  'レイヤー',
  'ページ・表示操作',
  '編集・保存',
] as const;

export const SHORTCUT_DEFINITIONS: readonly ShortcutMeta[] = [
  {
    id: 'eyedropperInstant',
    category: 'スポイト・ブラシ',
    label: 'スポイト（カーソル下を即取得）',
    description: 'クリック不要でカーソル位置の色を即座に取得',
    defaultBinding: {code: 'Alt', mod: false, shift: false, alt: false},
  },
  {
    id: 'brushSmaller',
    category: 'スポイト・ブラシ',
    label: 'ブラシサイズを小さく',
    defaultBinding: {code: '', key: '[', mod: false, shift: false, alt: false},
  },
  {
    id: 'brushLarger',
    category: 'スポイト・ブラシ',
    label: 'ブラシサイズを大きく',
    defaultBinding: {code: '', key: ']', mod: false, shift: false, alt: false},
  },
  {
    id: 'toolPen',
    category: '描画ツール',
    label: 'ペン（鉛筆・インク）',
    defaultBinding: {code: 'KeyP', key: 'P', mod: false, shift: false, alt: false},
  },
  {
    id: 'toolWatercolor',
    category: '描画ツール',
    label: '水彩',
    defaultBinding: {code: 'KeyW', key: 'W', mod: false, shift: false, alt: false},
  },
  {
    id: 'toolOil',
    category: '描画ツール',
    label: '油彩',
    defaultBinding: {code: 'KeyO', key: 'O', mod: false, shift: false, alt: false},
  },
  {
    id: 'toolSpray',
    category: '描画ツール',
    label: 'スプレー',
    defaultBinding: {code: 'KeyA', key: 'A', mod: false, shift: false, alt: false},
  },
  {
    id: 'toolFill',
    category: '描画ツール',
    label: '塗りつぶし',
    defaultBinding: {code: 'KeyG', key: 'G', mod: false, shift: false, alt: false},
  },
  {
    id: 'toolSelect',
    category: '描画ツール',
    label: '選択範囲',
    defaultBinding: {code: 'KeyM', key: 'M', mod: false, shift: false, alt: false},
  },
  {
    id: 'toolEraser',
    category: '描画ツール',
    label: '消しゴム',
    defaultBinding: {code: 'KeyE', key: 'E', mod: false, shift: false, alt: false},
  },
  {
    id: 'toolHand',
    category: '描画ツール',
    label: '移動ツール（Space長押しでも可）',
    defaultBinding: {code: 'KeyH', key: 'H', mod: false, shift: false, alt: false},
  },
  {
    id: 'layer1',
    category: 'レイヤー',
    label: '1番目のレイヤーを選択',
    defaultBinding: {code: 'Digit1', key: '1', mod: false, shift: false, alt: false},
  },
  {
    id: 'layer2',
    category: 'レイヤー',
    label: '2番目のレイヤーを選択',
    defaultBinding: {code: 'Digit2', key: '2', mod: false, shift: false, alt: false},
  },
  {
    id: 'layer3',
    category: 'レイヤー',
    label: '3番目のレイヤーを選択',
    defaultBinding: {code: 'Digit3', key: '3', mod: false, shift: false, alt: false},
  },
  {
    id: 'layer4',
    category: 'レイヤー',
    label: '4番目のレイヤーを選択',
    defaultBinding: {code: 'Digit4', key: '4', mod: false, shift: false, alt: false},
  },
  {
    id: 'toggleLayers',
    category: 'レイヤー',
    label: 'レイヤー詳細パネルを開閉',
    defaultBinding: {code: 'KeyL', key: 'L', mod: false, shift: false, alt: false},
  },
  {
    id: 'zoomIn',
    category: 'ページ・表示操作',
    label: 'ページを拡大',
    defaultBinding: {code: '', key: '+', mod: false, shift: false, alt: false},
  },
  {
    id: 'zoomOut',
    category: 'ページ・表示操作',
    label: 'ページを縮小',
    defaultBinding: {code: '', key: '-', mod: false, shift: false, alt: false},
  },
  {
    id: 'rotateLeft',
    category: 'ページ・表示操作',
    label: '左に15°回転',
    defaultBinding: {code: 'Comma', key: ',', mod: false, shift: false, alt: false},
  },
  {
    id: 'rotateRight',
    category: 'ページ・表示操作',
    label: '右に15°回転',
    defaultBinding: {code: 'Period', key: '.', mod: false, shift: false, alt: false},
  },
  {
    id: 'resetRotation',
    category: 'ページ・表示操作',
    label: '回転を0°に戻す',
    defaultBinding: {code: 'KeyR', key: 'R', mod: false, shift: false, alt: false},
  },
  {
    id: 'resetView',
    category: 'ページ・表示操作',
    label: 'ページ全体にフィット（位置・拡大・角度リセット）',
    defaultBinding: {code: 'Digit0', key: '0', mod: false, shift: false, alt: false},
  },
  {
    id: 'prevPage',
    category: 'ページ・表示操作',
    label: '前のページ／見開きへ戻る',
    defaultBinding: {code: 'ArrowLeft', mod: false, shift: false, alt: false},
  },
  {
    id: 'nextPage',
    category: 'ページ・表示操作',
    label: '次のページ／見開きへ進む',
    defaultBinding: {code: 'ArrowRight', mod: false, shift: false, alt: false},
  },
  {
    id: 'toggleToc',
    category: 'ページ・表示操作',
    label: '目次・全ページパネルを開閉',
    defaultBinding: {code: 'KeyT', key: 'T', mod: false, shift: false, alt: false},
  },
  {
    id: 'undo',
    category: '編集・保存',
    label: '元に戻す',
    defaultBinding: {code: 'KeyZ', key: 'Z', mod: true, shift: false, alt: false},
  },
  {
    id: 'redo',
    category: '編集・保存',
    label: 'やり直す',
    defaultBinding: {code: 'KeyZ', key: 'Z', mod: true, shift: true, alt: false},
  },
  {
    id: 'copySelection',
    category: '編集・保存',
    label: '選択範囲をコピー',
    defaultBinding: {code: 'KeyC', key: 'C', mod: true, shift: false, alt: false},
  },
  {
    id: 'cutSelection',
    category: '編集・保存',
    label: '選択範囲を切り取り',
    defaultBinding: {code: 'KeyX', key: 'X', mod: true, shift: false, alt: false},
  },
  {
    id: 'pasteSelection',
    category: '編集・保存',
    label: 'クリップボードからペースト',
    defaultBinding: {code: 'KeyV', key: 'V', mod: true, shift: false, alt: false},
  },
  {
    id: 'deselect',
    category: '編集・保存',
    label: '選択範囲を解除',
    defaultBinding: {code: 'KeyD', key: 'D', mod: true, shift: false, alt: false},
  },
  {
    id: 'exportImage',
    category: '編集・保存',
    label: '画像保存モーダルを開く',
    defaultBinding: {code: 'KeyS', key: 'S', mod: true, shift: false, alt: false},
  },
  {
    id: 'toggleShortcuts',
    category: '編集・保存',
    label: 'ショートカット一覧を表示',
    defaultBinding: {code: '', key: '?', mod: false, shift: false, alt: false},
  },
];

// Legacy v1 US-code defaults that should silently migrate to layout-independent symbol defaults
const LEGACY_SYMBOL_DEFAULTS: Partial<
  Record<ShortcutActionId, {code: string; shift: boolean}>
> = {
  brushSmaller: {code: 'BracketLeft', shift: false},
  brushLarger: {code: 'BracketRight', shift: false},
  zoomIn: {code: 'Equal', shift: false},
  zoomOut: {code: 'Minus', shift: false},
  toggleShortcuts: {code: 'Slash', shift: true},
};

export function createDefaultShortcuts(): ShortcutMap {
  const map = {} as ShortcutMap;
  for (const def of SHORTCUT_DEFINITIONS) {
    map[def.id] = {...def.defaultBinding};
  }
  return map;
}

export function detectIsMac(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /mac|iphone|ipad|ipod/i.test(navigator.userAgent);
}

export function sanitizeShortcutMap(raw: unknown): ShortcutMap {
  const defaults = createDefaultShortcuts();
  if (!raw || typeof raw !== 'object') return defaults;
  const parsed = raw as Partial<ShortcutMap>;
  for (const def of SHORTCUT_DEFINITIONS) {
    const candidate = parsed[def.id];
    if (!candidate || typeof candidate !== 'object') continue;

    const hasCode =
      typeof candidate.code === 'string' && candidate.code.length > 0;
    const hasKey =
      typeof candidate.key === 'string' && candidate.key.length > 0;
    if (!hasCode && !hasKey) continue;

    // Migrate untouched legacy US physical symbol defaults cleanly to layout-independent defaults
    const legacy = LEGACY_SYMBOL_DEFAULTS[def.id];
    if (
      legacy &&
      !hasKey &&
      candidate.code === legacy.code &&
      !candidate.mod &&
      !candidate.alt &&
      Boolean(candidate.shift) === legacy.shift
    ) {
      defaults[def.id] = {...def.defaultBinding};
      continue;
    }

    defaults[def.id] = {
      code: typeof candidate.code === 'string' ? candidate.code.slice(0, 32) : '',
      key: hasKey ? candidate.key!.slice(0, 16) : undefined,
      mod: Boolean(candidate.mod),
      shift: Boolean(candidate.shift),
      alt: Boolean(candidate.alt),
    };
  }
  return defaults;
}

export function loadShortcuts(): ShortcutMap {
  const defaults = createDefaultShortcuts();
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    return sanitizeShortcutMap(JSON.parse(raw));
  } catch {
    // Fallback to defaults if storage is unavailable or corrupted
  }
  return defaults;
}

export function saveShortcuts(map: ShortcutMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function bindingsEqual(a: KeyBinding, b: KeyBinding): boolean {
  if (a.code === 'Alt' || b.code === 'Alt') {
    return a.code === b.code;
  }

  // If both bindings carry a physical code, compare physical binding directly
  if (a.code && b.code) {
    if (
      a.code === b.code &&
      a.mod === b.mod &&
      a.shift === b.shift &&
      a.alt === b.alt
    ) {
      return true;
    }
  }

  // Also compare logical printed key so layout-independent defaults conflict cleanly with recorded symbol keys
  if (a.key && b.key && a.mod === b.mod && a.alt === b.alt) {
    const ka = normalizeLogicalKey(a.key);
    const kb = normalizeLogicalKey(b.key);
    if (ka === kb) {
      if (!a.code || !b.code || INHERENT_SHIFT_SYMBOLS.has(ka)) {
        return true;
      }
      return a.shift === b.shift;
    }
  }

  return false;
}

export type CaptureKeyResult =
  | {status: 'captured'; binding: KeyBinding}
  | {status: 'ime_symbol_pending'}
  | {status: 'ignore'};

/**
 * Converts a KeyboardEvent into a normalized KeyBinding for recording custom shortcuts.
 * Preserves the exact printed character from the user's keyboard (JIS / US / ISO)
 * while keeping physical code for IME-resilient letter/digit matching.
 */
export function captureKeyBinding(e: KeyboardEvent): CaptureKeyResult {
  if (e.code === 'Escape' || e.code === 'Space' || e.code === 'Tab') {
    return {status: 'ignore'};
  }

  // Allow standalone Alt / Option key as a direct shortcut
  if (e.code === 'AltLeft' || e.code === 'AltRight' || e.key === 'Alt') {
    if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
      return {
        status: 'captured',
        binding: {code: 'Alt', mod: false, shift: false, alt: false},
      };
    }
    return {status: 'ignore'};
  }

  // Ignore pure modifier / IME toggle keys while waiting for the actual key
  if (
    e.code === 'ControlLeft' ||
    e.code === 'ControlRight' ||
    e.code === 'MetaLeft' ||
    e.code === 'MetaRight' ||
    e.code === 'ShiftLeft' ||
    e.code === 'ShiftRight' ||
    e.code === 'CapsLock' ||
    e.code === 'Lang1' ||
    e.code === 'Lang2' ||
    e.code === 'KanaMode' ||
    e.code === 'Convert' ||
    e.code === 'NonConvert' ||
    !e.code
  ) {
    return {status: 'ignore'};
  }

  const mod = e.ctrlKey || e.metaKey;
  const shift = e.shiftKey;
  const alt = e.altKey;

  // 1) Letters (KeyA..KeyZ) and Digits (Digit0..Digit9): derive clean ASCII label from code
  //    so Japanese IME or macOS Option-glyphs never corrupt the recorded letter/digit
  if (e.code.startsWith('Key') && e.code.length === 4) {
    return {
      status: 'captured',
      binding: {code: e.code, key: e.code.slice(3), mod, shift, alt},
    };
  }
  if (e.code.startsWith('Digit') && e.code.length === 6) {
    return {
      status: 'captured',
      binding: {code: e.code, key: e.code.slice(5), mod, shift, alt},
    };
  }

  // 2) Named special / function / numpad keys
  if (
    e.code.startsWith('Numpad') ||
    e.code.startsWith('Arrow') ||
    /^F([1-9]|1[0-2])$/.test(e.code) ||
    e.code === 'Backspace' ||
    e.code === 'Delete' ||
    e.code === 'Enter' ||
    e.code === 'Home' ||
    e.code === 'End' ||
    e.code === 'PageUp' ||
    e.code === 'PageDown'
  ) {
    return {
      status: 'captured',
      binding: {code: e.code, mod, shift, alt},
    };
  }

  // 3) Symbol / punctuation keys (JIS / US / ISO): capture the EXACT printed character!
  const logical = !alt ? resolveEventLogicalKey(e) : null;

  // If Windows IME sent e.key === 'Process' and layout map couldn't resolve this symbol
  if (!logical && (e.key === 'Process' || e.key === 'Unidentified')) {
    return {status: 'ime_symbol_pending'};
  }

  // Special case: JIS IntlYen often reports e.key === '\\' or '¥'
  const printedKey =
    e.code === 'IntlYen' && (!logical || logical === '\\')
      ? '¥'
      : logical ?? undefined;

  return {
    status: 'captured',
    binding: {
      code: e.code,
      key: printedKey,
      mod,
      shift,
      alt,
    },
  };
}

/**
 * Matches a KeyboardEvent against a stored KeyBinding.
 * Supports both JIS and US keyboard layouts seamlessly (including Japanese IME full-width symbols).
 */
export function matchesKeyBinding(
  e: KeyboardEvent,
  binding: KeyBinding
): boolean {
  const isMod = e.ctrlKey || e.metaKey;

  if (binding.code === 'Alt') {
    return (
      (e.code === 'AltLeft' || e.code === 'AltRight' || e.key === 'Alt') &&
      !isMod &&
      !e.shiftKey
    );
  }

  const logicalKey = resolveEventLogicalKey(e);

  // 1) Layout-independent logical symbol binding (e.g. default '[', ']', '+', '-', '?')
  if (!binding.code && binding.key) {
    if (isMod !== binding.mod || e.altKey !== binding.alt) {
      return false;
    }

    const target = normalizeLogicalKey(binding.key);

    if (target === '+') {
      return (
        logicalKey === '+' ||
        e.code === 'NumpadAdd' ||
        (logicalKey === '=' && e.code === 'Equal' && !e.shiftKey)
      );
    }

    if (target === '-') {
      return logicalKey === '-' || e.code === 'NumpadSubtract';
    }

    return logicalKey === target;
  }

  // 2) Exact physical code match (letters, digits, special keys, custom shortcuts)
  if (
    binding.code &&
    e.code === binding.code &&
    isMod === binding.mod &&
    e.shiftKey === binding.shift &&
    e.altKey === binding.alt
  ) {
    return true;
  }

  // 3) Logical key fallback for user-recorded symbol keys (e.g. IME full-width '「' matching '[')
  if (
    binding.key &&
    !binding.code.startsWith('Key') &&
    !binding.code.startsWith('Digit') &&
    !binding.alt &&
    isMod === binding.mod &&
    e.altKey === binding.alt
  ) {
    const target = normalizeLogicalKey(binding.key);
    if (logicalKey === target) {
      if (INHERENT_SHIFT_SYMBOLS.has(target)) {
        return true;
      }
      return e.shiftKey === binding.shift;
    }
  }

  return false;
}

const CODE_DISPLAY_MAP: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  IntlYen: '¥',
  IntlRo: '\\',
  IntlBackslash: '\\',
  Minus: '-',
  Equal: '=',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  NumpadAdd: 'Num +',
  NumpadSubtract: 'Num -',
  NumpadMultiply: 'Num *',
  NumpadDivide: 'Num /',
  NumpadDecimal: 'Num .',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Backspace: 'Backspace',
  Delete: 'Del',
  Enter: 'Enter',
};

export function formatKeyBinding(binding: KeyBinding, isMac: boolean): string {
  if (binding.code === 'Alt') {
    return isMac ? 'Option (⌥)' : 'Alt';
  }

  let keyLabel = '';
  if (binding.key && binding.key.length > 0) {
    keyLabel = binding.key;
  } else if (binding.code.startsWith('Key')) {
    keyLabel = binding.code.slice(3);
  } else if (binding.code.startsWith('Digit')) {
    keyLabel = binding.code.slice(5);
  } else if (CODE_DISPLAY_MAP[binding.code]) {
    keyLabel = CODE_DISPLAY_MAP[binding.code];
  } else if (binding.code.startsWith('Numpad')) {
    keyLabel = `Num ${binding.code.slice(6)}`;
  } else {
    keyLabel = binding.code;
  }

  const hideRedundantShift =
    Boolean(binding.key) &&
    !binding.code.startsWith('Key') &&
    !binding.code.startsWith('Digit') &&
    INHERENT_SHIFT_SYMBOLS.has(keyLabel);

  const parts: string[] = [];
  if (binding.mod) parts.push(isMac ? '⌘' : 'Ctrl');
  if (binding.alt) parts.push(isMac ? '⌥' : 'Alt');
  if (binding.shift && !hideRedundantShift) parts.push(isMac ? '⇧' : 'Shift');
  parts.push(keyLabel);

  return isMac ? parts.join(' ') : parts.join('+');
}

export function findConflictingAction(
  map: ShortcutMap,
  candidate: KeyBinding,
  excludeId: ShortcutActionId
): ShortcutActionId | null {
  for (const def of SHORTCUT_DEFINITIONS) {
    if (def.id === excludeId) continue;
    if (bindingsEqual(map[def.id], candidate)) {
      return def.id;
    }
  }
  return null;
}
