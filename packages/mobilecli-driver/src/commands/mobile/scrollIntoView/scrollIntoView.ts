import { getBrowserObject } from '@wdio/utils'

import type { Session } from '../../../types.js'
import { getDeadline, getNotFoundMessage } from './deadline.js'
import { getDirectionToReveal } from './direction.js'
import { type ScrollIntoViewOptions, type ScrollElement, type SwipeBrowser, DEFAULT_OPTIONS } from './options.js'
import { SCROLL_UNTIL, scrollUntil } from './scrollUntil.js'

/**
 * `scrollIntoView()` of WebdriverIO.
 */

/**
 * `$(selector).scrollIntoView()` in a native app: swipe until the element is
 * displayed, as WebdriverIO does it. The same loop, defaults, options and
 * error, with `isDisplayed()` and `browser.swipe()` of the driver:
 * - it looks whether the element is displayed, and swipes if it is not, at
 *   most `maxScrolls` times. After the last swipe it does not look again, as
 *   in WebdriverIO.
 * - `true`, `false` and the options of the web (`block`, `inline`) take the
 *   defaults, as in WebdriverIO.
 * - WebdriverIO pauses 1000 ms after the last swipe. The driver does not:
 *   `swipe()` already waited until the screen stands still.
 * - On iOS the UI tree also has the elements that are scrolled away, with
 *   their place. If the element is in it, the driver swipes the way that
 *   brings it onto the screen, as Mobilewright does, and `direction` is only
 *   for an element that is not in the tree. WebdriverIO always swipes in
 *   `direction`. See `getDirectionToReveal`.
 * - The first look is the one of WebdriverIO, and mobilecli does the rest
 *   in one call, on Android and iOS: it looks and swipes on the device, the
 *   same swipes over the same line, and the same matching as the driver. On
 *   iOS it also swipes toward an element in the tree. That saves the looks
 *   and waits in between (about 0.5 s a swipe). With a mobilecli, an agent
 *   or a device without it, the driver loops, see `scrollUntil`.
 * - Not in WebdriverIO: no swipe starts later than `TEST_TIMEOUT_MARGIN`
 *   before the test timeout, see `getDeadline`. Then it fails with an
 *   error that says so.
 * Mobilewright: `locator.scrollIntoViewIfNeeded()`, which looks at the
 * screen and swipes the same way. mobilecli: `device.dump.ui`,
 * `device.io.swipe`, `device.io.scrollUntil`
 */
export async function scrollIntoView (session: Session, element: ScrollElement, options?: ScrollIntoViewOptions | boolean) {
    const {
        maxScrolls, direction: optionDirection, duration, percent, scrollableElement, stopAtEnd, fullyVisible,
        deadline = getDeadline(session), progress = { swipes: 0, outOfTime: false }
    } = {
        ...DEFAULT_OPTIONS,
        ...(typeof options === 'object' ? options : {})
    }
    /**
     * `{ direction: undefined }` scrolls up, as in WebdriverIO, where
     * `swipe()` takes `up` for it
     */
    const direction = optionDirection ?? DEFAULT_OPTIONS.direction
    const browser = getBrowserObject(element as never) as unknown as SwipeBrowser

    let looked = false
    if (maxScrolls > 0) {
        session.elements.forgetSearch()
        /**
         * With `fullyVisible` mobilecli tells whether all of it is on the
         * screen. An element without an id still needs the first look, which
         * gives the selector to swipe to.
         */
        const firstLook = !fullyVisible || !element.elementId
        if (firstLook && await isDisplayed(element) && !fullyVisible) {
            return
        }
        const askedBefore = session.unsupportedMethods?.has(SCROLL_UNTIL)
        const found = await scrollUntil(session, element, { maxScrolls, direction, duration, percent, scrollableElement, stopAtEnd, fullyVisible, deadline, progress })
        if (found) {
            return
        }
        if (found === false) {
            throw new Error(getNotFoundMessage(session, progress, maxScrolls, direction))
        }
        // A call that mobilecli turned away forgot the screen, and with it
        // where the element is on iOS: then the loop looks again first. So
        // does it when there was no first look, as with `fullyVisible` for
        // an element that mobilecli can not scroll to in one call: the loop
        // never swipes without a look at the element.
        looked = firstLook && (askedBefore || !session.unsupportedMethods?.has(SCROLL_UNTIL))
    }

    let beforeLast: string | undefined
    for (let scrolls = 0; scrolls < maxScrolls; scrolls++) {
        if ((scrolls > 0 || !looked) && await isDisplayed(element)) {
            return
        }
        if (deadline !== undefined && Date.now() >= deadline) {
            if (progress) {
                progress.outOfTime = true
            }
            break
        }
        const before = stopAtEnd ? getLastLook(session) : undefined
        // For an element of XPath the look before a swipe is one of the full
        // tree and the look after it one of the UI tree, which never are the
        // same: there the looks before two swipes tell.
        if (before !== undefined && before === beforeLast) {
            break
        }
        beforeLast = before
        await browser.swipe({
            direction: await getDirectionToReveal(session, element) ?? direction,
            ...(duration ? { duration } : {}),
            ...(percent ? { percent } : {}),
            ...(scrollableElement ? { scrollableElement } : {})
        })
        if (progress) {
            progress.swipes++
        }
        // `swipe()` looked at the screen once it stood still
        if (before !== undefined && getLastLook(session) === before) {
            break
        }
    }

    throw new Error(getNotFoundMessage(session, progress, maxScrolls, direction))
}

/**
 * The last look at the screen as text, `undefined` without one: every
 * element with its place, size and texts. The texts count, as the rows of
 * a list can stay at their places with other texts. `ref` is left out, it
 * is only the position in the dump.
 */
function getLastLook (session: Session) {
    return session.lastDump && (session.lastDump.fullOnly ? 'full:' : 'ui:') +
        JSON.stringify(session.lastDump.tree, (key, value) => key === 'ref' ? undefined : value)
}

/**
 * `isDisplayed()`, where an error is `false`, as in WebdriverIO: only a
 * strict-mode error is thrown, as scrolling further does not change it
 */
export async function isDisplayed (element: ScrollElement) {
    try {
        return await element.isDisplayed()
    } catch (error) {
        if ((error as Error)?.name === 'StrictSelectorError') {
            throw error
        }
        return false
    }
}
