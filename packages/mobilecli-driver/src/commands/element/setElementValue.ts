import { waitForReachable } from './reachable.js'
import { act, focusForFill, isEmptyIOSField, isPickerWheel, textParams, turnPickerWheel, waitForIOSKeyboard } from '../../screen/index.js'
import type { Session, TextOptions } from '../../types.js'

/**
 * `setValue()`: replace what is in the field with the text, in one call.
 * Wait until the element is visible, enabled and not moving, tap it for the
 * focus if it does not have it, then fill the field that has the focus. On
 * iOS a field that is scrolled away is swiped onto the screen first, as
 * XCTest does before it types, see `waitForReachable`.
 *
 * It is not a WebDriver command and not a command of the session: a test
 * can not call it. WebdriverIO sends `setValue()` as `elementClear` and
 * `elementSendKeys`, which are two calls to mobilecli and a wait for the
 * focus in between. The driver replaces `setValue()` of an element, and
 * that calls this function, see `getApiCommands`. It is logged and sent to
 * the reporters as `setElementValue`, like a command.
 * Mobilewright: `locator.fill()`. mobilecli: `device.io.fill`, at the
 * speed of the setting `typingFrequency`
 *
 * On an iOS picker wheel it turns the wheel to the text, as `addValue()`
 * does. mobilecli: `device.io.picker.set`
 * @param  options  for `setValue(text, { mask: true })`: the text is not
 *                  logged
 */
export async function setElementValue (session: Session, elementId: string, text: string, options?: TextOptions) {
    const node = await waitForReachable(session, elementId)
    if (isPickerWheel(node)) {
        await turnPickerWheel(session, node, String(text), options)
        return null
    }

    await focusForFill(session, elementId, node)
    // Nothing to replace in an empty field on iOS: typing is a fill without the clear key, once the
    // keyboard is up. When it does not come up in the time of that key, the fill is what it was.
    const empty = isEmptyIOSField(session, node)
    if (empty && String(text) === '') {
        return null
    }
    const method = empty && await waitForIOSKeyboard(session) ? 'device.io.text' : 'device.io.fill'
    await act(session, method, textParams(session, String(text)), undefined, { mask: options?.mask === true })
    return null
}
