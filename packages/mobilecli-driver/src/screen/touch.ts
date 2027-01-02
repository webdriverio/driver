import logger from '@wdio/logger'

import { IOS, PACKAGE_NAME } from '../constants.js'
import { type TreeNode } from '../tree.js'
import type { Session, TextOptions } from '../types.js'
import { sleep, act } from './look.js'
import { getNode } from './read.js'
import { getScreenSize } from './size.js'
import { waitForActionable } from './wait.js'

/**
 * What a command does with an element on the screen: where to touch it,
 * a tap, the focus, a picker wheel.
 */

const log = logger(PACKAGE_NAME)

/**
 * The middle of the part of an element that is on the screen, from
 * `waitForInView`: the "in-view center point" of WebDriver. A finger that
 * moves to an element that is partly scrolled away goes to the part that
 * can be seen.
 */
export function getCenter ({ x, y, width, height }: TreeNode['rect']) {
    return { x: Math.floor(x + width / 2), y: Math.floor(y + height / 2) }
}

/**
 * The part of an element that is on the screen, `undefined` if no part of
 * it is.
 */
export async function getInViewRect (session: Session, { x, y, width, height }: TreeNode['rect']): Promise<TreeNode['rect'] | undefined> {
    const size = session.device.screenSize
    /**
     * most elements are on the screen in portrait and in landscape, which
     * saves a call
     */
    const shortest = size ? Math.min(size.width, size.height) : 0
    const inSquare = x >= 0 && y >= 0 && x + width <= shortest && y + height <= shortest
    const screen = inSquare ? { width: shortest, height: shortest } : await getScreenSize(session)
    const left = Math.max(0, x)
    const right = Math.min(screen.width, x + width)
    const top = Math.max(0, y)
    const bottom = Math.min(screen.height, y + height)

    if (left >= right || top >= bottom) {
        return undefined
    }
    return { x: left, y: top, width: right - left, height: bottom - top }
}

/**
 * Tap in the middle of an element (`device.io.tap`). mobilecli taps on a
 * place on the screen and only takes whole numbers.
 */
export async function tapNode (session: Session, { rect }: TreeNode) {
    await act(session, 'device.io.tap', {
        x: Math.round(rect.x + rect.width / 2),
        y: Math.round(rect.y + rect.height / 2)
    })
}

/**
 * Only iOS has picker wheels, an Android dropdown is a list whose item is
 * tapped
 */
export function isPickerWheel ({ type }: TreeNode) {
    return type === 'PickerWheel'
}

/**
 * Turn a picker wheel to a value (`device.io.picker.set`), as XCUITest does
 * for `sendKeys` on a picker wheel: typing does not move a wheel. mobilecli
 * fails if the wheel has no such value.
 * Mobilewright has no counterpart.
 * @param  options  for `{ mask: true }`: the value is not logged
 */
export async function turnPickerWheel (session: Session, { rect }: TreeNode, value: string, options?: TextOptions) {
    await act(session, 'device.io.picker.set', {
        x: Math.round(rect.x + rect.width / 2),
        y: Math.round(rect.y + rect.height / 2),
        value
    }, undefined, { mask: options?.mask === true })
}

/**
 * The params of `device.io.fill` and `device.io.text`: the text, and the
 * speed of the setting `typingFrequency` when it is set. Without it
 * mobilecli picks the speed, 60 characters a second on iOS when the
 * keyboard is up. It is `maxTypingFrequency` of Appium. Only iOS types key
 * by key: mobilecli ignores it on Android, and a mobilecli without it
 * ignores it too.
 */
export function textParams (session: Session, text: string): { text: string, typingFrequency?: number } {
    const { typingFrequency } = session.settings
    return typingFrequency === undefined ? { text } : { text, typingFrequency }
}

/**
 * Whether a field on iOS has no text, by the look at the screen that found
 * it: it has no value then, also when it shows a placeholder, which is a
 * value of its own.
 *
 * `device.io.fill` on iOS presses the clear key and then types. Every
 * event of XCTest takes about 240 ms, whatever is in it, so the clear key
 * costs that much for nothing in a field that is empty. XCUITest skips it
 * too: `elementClear` of Appium took 32 ms on an empty field. On Android a
 * fill is one call that sets the text, so there is nothing to save.
 */
export function isEmptyIOSField (session: Session, node: TreeNode) {
    return session.device.platform === IOS && (node.value === undefined || node.value === '')
}

/**
 * the time that the clear key of a fill takes on iOS, which is what typing
 * without it can save
 */
const CLEAR_KEY_TIME = 240

/**
 * Whether the keyboard of iOS comes up within the time that the clear key
 * of a fill takes.
 *
 * The agent of mobilecli types fast when the keyboard is up. When it is
 * not, it waits for it, types the first character slowly and waits half a
 * second, which takes about a second more. A fill gives the keyboard the
 * time of its clear key to come up after the tap on the field. Typing
 * without the clear key has to give it that time too: on the forms screen
 * of the demo app the keyboard was not up yet in 2 of 3 runs. The calls for
 * the state of the keyboard took 36 to 104 ms there.
 *
 * A call for the state gets what is left of that time and not the timeout
 * of the client, which is two minutes: a server that is slow to answer
 * would hold the typing up for far longer than the clear key.
 * @return `false` when the keyboard is not up in time, or mobilecli can
 *         not tell: a fill is then as fast as before
 */
export async function waitForIOSKeyboard (session: Session) {
    const deadline = Date.now() + CLEAR_KEY_TIME
    for (let left = CLEAR_KEY_TIME; left > 0; left = deadline - Date.now()) {
        try {
            const status = await session.rpc.call<{ visible?: boolean }>('device.io.keyboard.status', { deviceId: session.device.id }, left)
            if (status?.visible === true) {
                return true
            }
        } catch {
            return false
        }
        await sleep(Math.min(KEYBOARD_POLL_INTERVAL, Math.max(deadline - Date.now(), 0)))
    }
    return false
}

const KEYBOARD_POLL_INTERVAL = 20

/**
 * Give an element the focus for `device.io.fill`, which fills the field
 * that has the focus: wait until the element can be used, and tap it if it
 * does not have the focus yet.
 *
 * Mobilewright always taps (`locator._resolveAndTap()`). The driver does
 * not tap an element that has the focus, because of iOS: a tap on a field
 * that has the focus and text opens the edit menu (Select All, Paste), the
 * field loses the focus, and the fill after it changes nothing. Measured on
 * the iOS 27 simulator: a second fill of the same field, 2 s after the
 * first, kept the old text in 3 of 4 tries with the tap and in 0 of 4
 * without it.
 */
export async function focusForFill (session: Session, elementId: string, node?: TreeNode) {
    node ??= await waitForActionable(session, elementId)
    if (node.focused !== true) {
        await tapNode(session, node)
    }
}

/**
 * Give an element the focus for `device.io.text`, which types into the
 * field that has the focus. Mobilewright has no counterpart: its `fill()`
 * uses `device.io.fill`, which does not need this.
 * - an element that has the focus is not tapped, so the cursor stays where
 *   it is
 * - else it is tapped, and the driver waits until the UI tree says that the
 *   element has the focus: a field only has it some time after the tap,
 *   and text that is sent right away is lost. Not every element says so:
 *   after `focusTimeout` the driver goes on.
 */
export async function focusElement (session: Session, elementId: string, node?: TreeNode) {
    const { interval } = session.wait
    const { focusTimeout } = session.settings
    node ??= await waitForActionable(session, elementId)
    if (node.focused === true) {
        return
    }

    await tapNode(session, node)

    const deadline = Date.now() + focusTimeout
    while (Date.now() < deadline) {
        if ((await getNode(session, elementId))?.focused === true) {
            return
        }
        await sleep(interval)
    }
    log.debug(`The element ${elementId} did not get the focus within ${focusTimeout}ms after the tap`)
}
