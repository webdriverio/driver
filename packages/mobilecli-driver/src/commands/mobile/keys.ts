import os from 'node:os'
import { UNICODE_CHARACTERS } from '@wdio/utils'

import { ANDROID, IOS, PACKAGE_NAME } from '../../constants.js'
import { act, textParams } from '../../screen/index.js'
import type { Session } from '../../types.js'

/**
 * `Key.Ctrl` of WebdriverIO: Command on a Mac, else Control
 */
const CTRL = 'WDIO_CONTROL'
const NULL = UNICODE_CHARACTERS.NULL

/**
 * the modifier keys of WebDriver, left and right, as mobilecli names them
 */
const MODIFIERS: Record<string, string> = {
    [UNICODE_CHARACTERS.Shift]: 'shift',
    '': 'shift',
    [UNICODE_CHARACTERS.Control]: 'ctrl',
    [UNICODE_CHARACTERS['Control Right']]: 'ctrl',
    [UNICODE_CHARACTERS.Alt]: 'alt',
    '': 'alt',
    [UNICODE_CHARACTERS.Command]: 'cmd',
    '': 'cmd'
}

/**
 * The keys of WebDriver that `device.io.keys` presses, by the name that
 * mobilecli knows on iOS and Android. `Enter` is the main key (`return` on
 * iOS), `Return` the one of the numpad, as in the WebDriver spec. `Delete`
 * removes the character after the cursor.
 */
const NAMED_KEYS: Record<string, string> = {
    [UNICODE_CHARACTERS.Backspace]: 'backspace',
    [UNICODE_CHARACTERS.Tab]: 'tab',
    [UNICODE_CHARACTERS.Clear]: 'clear',
    [UNICODE_CHARACTERS.Return]: 'enter',
    [UNICODE_CHARACTERS.Enter]: 'return',
    [UNICODE_CHARACTERS.Escape]: 'escape',
    [UNICODE_CHARACTERS.PageUp]: 'pageup',
    [UNICODE_CHARACTERS.PageDown]: 'pagedown',
    [UNICODE_CHARACTERS.End]: 'end',
    [UNICODE_CHARACTERS.Home]: 'home',
    [UNICODE_CHARACTERS.ArrowLeft]: 'left',
    [UNICODE_CHARACTERS.ArrowUp]: 'up',
    [UNICODE_CHARACTERS.ArrowRight]: 'right',
    [UNICODE_CHARACTERS.ArrowDown]: 'down',
    [UNICODE_CHARACTERS.Delete]: 'forwarddelete',
    ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String.fromCharCode(0xE031 + i), `f${i + 1}`]))
}

/**
 * The keys of WebDriver that type a character, as Appium types them on iOS
 * and Android
 */
const CHARACTERS: Record<string, string> = {
    [UNICODE_CHARACTERS.Space]: ' ',
    [UNICODE_CHARACTERS.Semicolon]: ';',
    [UNICODE_CHARACTERS.Equals]: '=',
    ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String.fromCharCode(0xE01A + i), String(i)])),
    [UNICODE_CHARACTERS.Multiply]: '*',
    [UNICODE_CHARACTERS.Add]: '+',
    [UNICODE_CHARACTERS.Separator]: ',',
    [UNICODE_CHARACTERS.Subtract]: '-',
    [UNICODE_CHARACTERS.Decimal]: '.',
    [UNICODE_CHARACTERS.Divide]: '/'
}

/**
 * What a key types together with Shift, from the table of shifted keys of
 * the WebDriver spec (a US keyboard). A letter types its capital, every
 * other key the same character. The keys of the numpad are not in it.
 */
const SHIFTED: Record<string, string> = {
    ...Object.fromEntries([...'`1234567890-=[]\\;\',./'].map((key, i) => [key, '~!@#$%^&*()_+{}|:"<>?'[i]])),
    [UNICODE_CHARACTERS.Semicolon]: ':',
    [UNICODE_CHARACTERS.Equals]: '+'
}

/**
 * what the driver sends: text to type, or keys to press
 */
type Step = { text: string } | { keys: string[] }

/**
 * the browser of WebdriverIO, for what `Key.Ctrl` means
 */
interface KeysBrowser {
    capabilities?: { platformName?: string }
    options?: { hostname?: string }
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/**
 * The keys of a value, the same as `checkUnicode()` of WebdriverIO: the
 * name of a key (`'Enter'`) is that key, other text is one key per
 * character.
 */
function toKeySequence (value: unknown): string[] {
    if (typeof value !== 'string') {
        throw new Error(`Invalid type for key input: "${typeof value}", expected a string!`)
    }
    if (value === CTRL) {
        return [value]
    }
    if (Object.prototype.hasOwnProperty.call(UNICODE_CHARACTERS, value)) {
        return [UNICODE_CHARACTERS[value as keyof typeof UNICODE_CHARACTERS]]
    }
    return Array.from(graphemes.segment(value), ({ segment }) => segment)
}

/**
 * Whether `Key.Ctrl` is Command, the same check as the key actions of
 * WebdriverIO: a Mac as the platform, or a local run on a Mac
 */
function isMac (browser?: KeysBrowser) {
    const platformName = browser?.capabilities?.platformName
    return Boolean(
        (platformName && platformName.match(/mac(\s)*os/i)) ||
        (browser?.options?.hostname?.match(/0\.0\.0\.0|127\.0\.0\.1|local/i) && os.type().match(/darwin/i))
    )
}

function notSupported (key: string, reason = '') {
    const name = Object.keys(UNICODE_CHARACTERS).find((name) => UNICODE_CHARACTERS[name as keyof typeof UNICODE_CHARACTERS] === key)
    return new Error(`The key "${name ?? key}" is not supported by ${PACKAGE_NAME}${reason}.`)
}

/**
 * Turn the keys into what mobilecli types and presses. WebdriverIO presses
 * all keys down and then lets them go, so a modifier holds for every key
 * after it, until the `NULL` key lets all modifiers go, as with Appium on
 * Android.
 */
export function toSteps (sequence: string[], platform: Session['device']['platform'], mac: boolean): Step[] {
    const steps: Step[] = []
    const held = new Set<string>()
    const type = (text: string) => {
        const last = steps.at(-1)
        if (last && 'text' in last) {
            last.text += text
        } else {
            steps.push({ text })
        }
    }
    const press = (key: string) => {
        const combo = [...held, key].join('+')
        const last = steps.at(-1)
        if (last && 'keys' in last) {
            last.keys.push(combo)
        } else {
            steps.push({ keys: [combo] })
        }
    }

    for (const key of sequence) {
        if (key === CTRL) {
            held.add(mac ? 'cmd' : 'ctrl')
        } else if (key === NULL) {
            held.clear()
        } else if (MODIFIERS[key]) {
            held.add(MODIFIERS[key])
        } else if (NAMED_KEYS[key]) {
            if (NAMED_KEYS[key] === 'clear' && (platform !== IOS || held.size > 0)) {
                throw notSupported(key, platform === IOS ? ' with a modifier' : ' on Android')
            }
            press(NAMED_KEYS[key])
        } else {
            const character = CHARACTERS[key] ?? key
            const code = character.charCodeAt(0)
            if (character.length === 1 && code >= 0xE000 && code <= 0xF8FF) {
                throw notSupported(key)
            }
            if ([...held].every((modifier) => modifier === 'shift')) {
                type(held.has('shift') ? SHIFTED[key] ?? character.toUpperCase() : character)
                continue
            }
            const name = character === ' ' ? 'space' : character.toLowerCase()
            if (platform === ANDROID && !/^[a-z0-9]$/.test(name) && name !== 'space') {
                throw new Error(`The key "${character}" together with ${[...held].join('+')} is not supported by ${PACKAGE_NAME} on Android: only a to z and 0 to 9 can be pressed with a modifier.`)
            }
            press(name)
        }
    }
    return steps
}

/**
 * `browser.keys()`: type text and press keys, also with modifiers
 * (`[Key.Ctrl, 'a']`). Text goes to `device.io.text`, as `setValue()`
 * types, and other keys to `device.io.keys`. All keys are checked before
 * the first is sent, so a key that is not supported types nothing.
 *
 * WebdriverIO sends the key actions of WebDriver, which mobilecli does not
 * have. Appium types on iOS and leaves out modifiers, arrows and function
 * keys; the driver presses them on both platforms, as WebDriver means.
 * Mobilewright: no command in a test, only `mobilewright press` of its
 * CLI. mobilecli: `device.io.text`, `device.io.keys`
 */
export async function keys (session: Session, value: unknown, browser?: KeysBrowser) {
    if (typeof value !== 'string' && !Array.isArray(value)) {
        throw new Error('"keys" command requires a string or array of strings as parameter')
    }
    const sequence = (typeof value === 'string' ? [value] : value).flatMap(toKeySequence)
    const steps = toSteps(sequence, session.device.platform, isMac(browser))

    for (const step of steps) {
        await ('text' in step
            ? act(session, 'device.io.text', textParams(session, step.text))
            : act(session, 'device.io.keys', { keys: step.keys }))
    }
}

/**
 * The Android keycodes that `device.io.button` presses, by the button name
 * of mobilecli
 */
const BUTTON_KEYCODES: Record<number, string> = {
    3: 'HOME',
    4: 'BACK',
    23: 'DPAD_CENTER',
    24: 'VOLUME_UP',
    25: 'VOLUME_DOWN',
    26: 'POWER',
    187: 'APP_SWITCH'
}

/**
 * The Android keycodes that `device.io.keys` presses, by the key name of
 * mobilecli
 */
const KEYCODE_KEYS: Record<number, string> = {
    19: 'up',
    20: 'down',
    21: 'left',
    22: 'right',
    61: 'tab',
    62: 'space',
    66: 'enter',
    67: 'backspace',
    92: 'pageup',
    93: 'pagedown',
    111: 'escape',
    112: 'forwarddelete',
    122: 'home',
    123: 'end',
    ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [7 + i, String(i)])),
    ...Object.fromEntries(Array.from({ length: 26 }, (_, i) => [29 + i, String.fromCharCode(0x61 + i)])),
    ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [131 + i, `f${i + 1}`]))
}

/**
 * The bits of `metastate` of Android's KeyEvent, by the modifier name of the
 * combo format of `keys()`: the left, the right and the either bit of each
 */
const META_STATE_MODIFIERS: Record<string, number> = {
    shift: 0x1 | 0x40 | 0x80,
    alt: 0x2 | 0x10 | 0x20,
    ctrl: 0x1000 | 0x2000 | 0x4000,
    cmd: 0x10000 | 0x20000 | 0x40000
}
const META_STATE_BITS = Object.values(META_STATE_MODIFIERS).reduce((bits, mask) => bits | mask, 0)

const PRESS_KEY_SUPPORTED = `keycodes ${[...Object.keys(BUTTON_KEYCODES), ...Object.keys(KEYCODE_KEYS)].map(Number).sort((a, b) => a - b).join(', ')}, a metastate of shift, alt, ctrl or cmd (not on a button keycode), flags 0, no isLongPress and no source`

/**
 * `mobile: pressKey` of Appium on Android: a button of `device.io.button`,
 * or a key of `device.io.keys` with the metastate bits as modifiers. Params
 * the driver can not press are rejected before anything is sent.
 * Mobilewright: `screen.pressButton()` for the buttons, `screen.goBack()` for BACK. mobilecli:
 * `device.io.button` for the buttons, and `device.io.keys` for the other keys.
 */
export async function mobilePressKey (session: Session, params: Record<string, unknown> = {}) {
    const rejected = (reason: string) => new Error(`"mobile: pressKey" ${reason}, not supported by ${PACKAGE_NAME}. Supported: ${PRESS_KEY_SUPPORTED}.`)
    const { keycode, metastate = 0, flags = 0, isLongPress, source } = params

    if (typeof keycode !== 'number' || !Number.isInteger(keycode)) {
        throw rejected('needs a keycode that is an integer')
    }
    if (typeof metastate !== 'number' || !Number.isInteger(metastate) || (metastate & ~META_STATE_BITS) !== 0) {
        throw rejected(`has the metastate ${metastate} with bits other than shift, alt, ctrl and cmd`)
    }
    if (flags !== 0) {
        throw rejected(`has flags ${flags}`)
    }
    if (isLongPress) {
        throw rejected('has isLongPress')
    }
    if (source !== undefined) {
        throw rejected('has a source')
    }

    const modifiers = Object.keys(META_STATE_MODIFIERS).filter((name) => metastate & META_STATE_MODIFIERS[name])
    const button = BUTTON_KEYCODES[keycode]
    if (button) {
        if (modifiers.length > 0) {
            throw rejected(`has a modifier on the button keycode ${keycode}`)
        }
        await act(session, 'device.io.button', { button })
        return null
    }

    const key = KEYCODE_KEYS[keycode]
    if (!key) {
        throw rejected(`has the keycode ${keycode}, which is not in the list`)
    }
    await act(session, 'device.io.keys', { keys: [[...modifiers, key].join('+')] })
    return null
}
