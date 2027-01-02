import { ACCESSIBILITY_ID, IOS_PREDICATE_STRING } from '../../../constants.js'
import type { GestureAction } from '../../../gestures.js'
import { act, getScreenSize, waitForStillScreen, waitForVisible } from '../../../screen/index.js'
import { parsePredicate } from '../../../strategies/predicate/index.js'
import type { Session } from '../../../types.js'
import { type ScrollIntoViewOptions } from '../scrollIntoView/index.js'
import { DEFAULT_PERCENT, getMoveDuration, getScriptDirection, getSwipeLine, getSwipeRectLine, swipe, withGestureMargins } from '../swipe.js'
import { findScrollParent, getScreenScrollArea } from './parents.js'
import { type ScriptParams, isNumber, REVERSE, getElementId, scrollTo, getSwipesMessage } from './shared.js'

/**
 * The scroll scripts of XCUITest: `mobile: scrollToElement`, `mobile: swipe`
 * and `mobile: scroll`.
 */

/**
 * The most swipes of `mobile: scrollToElement` and `mobile: scroll` with
 * `name` or `toVisible`: XCTest does not say, so the default of
 * `scrollIntoView()` of WebdriverIO.
 */
export const MAX_SCROLLS_TO_ELEMENT = 10

/**
 * `mobile: scrollToElement` of XCUITest: swipe until the element is on the
 * screen, toward the element, as the UI tree of iOS has where it is.
 * Nothing happens if it is on the screen already.
 * - The swipes go over the nearest parent of the element that scrolls, as
 *   XCTest scrolls its scroll view, see `findScrollParent`.
 * - At most `MAX_SCROLLS_TO_ELEMENT` swipes, then it fails.
 * Mobilewright: `locator.scrollIntoViewIfNeeded()`. mobilecli:
 * `device.dump.ui`, `device.io.swipe`, `device.io.scrollUntil`
 */
export async function mobileScrollToElement (session: Session, params: ScriptParams = {}) {
    const name = 'scrollToElement'
    const elementId = getElementId(name, params)
    if (!elementId) {
        throw new Error(`"mobile: ${name}" needs an elementId`)
    }
    const result = await scrollToVisible(session, elementId)
    if (!result.found) {
        throw new Error(`"mobile: ${name}" did not bring the element onto the screen ${getSwipesMessage(session, result, MAX_SCROLLS_TO_ELEMENT)}`)
    }
    return null
}

/**
 * Swipe until an element is on the screen, as XCTest scrolls an element
 * into view: toward it, in its nearest parent that scrolls, at most
 * `MAX_SCROLLS_TO_ELEMENT` times. For `mobile: scrollToElement` and for
 * `click()` of an element that is scrolled away on iOS. With `fullyVisible`
 * it swipes on until the whole element is on the screen, also one that is
 * partly on it, see `scrollIntoView`. `scrollParentId` is the element it
 * scrolls in when the driver knows it already, which saves a look.
 * @return whether the element is on the screen, see `scrollTo`
 */
export async function scrollToVisible (
    session: Session,
    elementId: string,
    { fullyVisible, scrollParentId }: Pick<ScrollIntoViewOptions, 'fullyVisible'> & { scrollParentId?: string } = {}
) {
    return scrollTo(session, elementId, MAX_SCROLLS_TO_ELEMENT, 'up', scrollParentId ?? await findScrollParent(session, elementId),
        fullyVisible ? { fullyVisible } : {})
}

/**
 * The part of the screen that a script of XCUITest swipes in: the element,
 * once it is visible, or the whole screen, as XCUITest takes the app.
 */
async function getIOSArea (session: Session, elementId?: string) {
    if (elementId) {
        return (await waitForVisible(session, elementId)).rect
    }
    const { width, height } = await getScreenSize(session)
    return { x: 0, y: 0, width, height }
}

/**
 * `mobile: swipe` of XCUITest: one swipe in `direction` on the element, or
 * on the whole screen without one, as `swipeUp` and the others of XCTest.
 * - The line is the one of `browser.swipe()`: XCTest does not say how far
 *   it swipes.
 * - `velocity` is in pixels a second; without it mobilecli takes its own
 *   time for the move, as `browser.swipe()` without `duration`.
 * - It waits until the screen stands still, as `browser.swipe()`.
 * Mobilewright: `screen.swipe()`. mobilecli: `device.io.swipe`
 */
export async function mobileSwipe (session: Session, params: ScriptParams = {}) {
    const name = 'mobile: swipe'
    const direction = getScriptDirection(name, params.direction)
    const { velocity } = params
    if (velocity !== undefined && (!isNumber(velocity) || velocity <= 0)) {
        throw new Error(`The 'velocity' of "${name}" must be a number above 0, got ${JSON.stringify(velocity)}`)
    }
    const area = await getIOSArea(session, getElementId('swipe', params))
    const { from, to } = getSwipeLine(area, direction, DEFAULT_PERCENT)
    await swipe(session, { from, to, ...(velocity ? { duration: getMoveDuration(from, to, velocity) } : {}) })
    return null
}

/**
 * How fast the finger of `mobile: scroll` with `direction` moves, in
 * points a second: XCTest does not say. Slow enough that the content stops
 * with the finger: measured on 2026-12-26 on the demo app, a finger that
 * moved 437 points up in 291 ms (1500 points a second) and held still for
 * 250 or 600 ms still flung the content to its end (787 to 866 points);
 * in 1000 and 2000 ms with a hold of 250 ms it moved 426 and 424 points,
 * in 1000 ms without a hold 560.
 */
export const IOS_SCROLL_SPEED = 400

/**
 * How long a finger that scrolls holds still before it lifts, in ms, so
 * that the content does not fling on: the `pause(250)` of `scroll` of
 * UiAutomator.
 */
export const SCROLL_HOLD = 250

/**
 * One scroll: the finger moves over the line, holds still for
 * `SCROLL_HOLD` ms and lifts. One `device.io.gesture`.
 */
export async function scrollLine (session: Session, { from, to }: ReturnType<typeof getSwipeRectLine>, speed: number) {
    const actions: GestureAction[] = [
        { type: 'pointerMove', x: from.x, y: from.y, button: 0 },
        { type: 'pointerDown', button: 0 },
        { type: 'pointerMove', x: to.x, y: to.y, duration: getMoveDuration(from, to, speed), button: 0 },
        { type: 'pointerMove', x: to.x, y: to.y, duration: SCROLL_HOLD, button: 0 },
        { type: 'pointerUp', button: 0 }
    ]
    await act(session, 'device.io.gesture', { actions })
}

/**
 * `mobile: scroll` of XCUITest, with the first of these that is given:
 * - `name`: swipe until the element with that accessibility id is on the
 *   screen, in the element of `elementId` or on the screen, as
 *   `mobile: scrollToElement`. Unlike XCUITest, which only looks inside
 *   the element of `elementId`, the first match on the whole screen counts
 *   (decided on 2026-12-26, a known difference in the docs):
 *   `device.io.scrollUntil` of mobilecli looks at the whole screen, and a
 *   search of its own in the driver would cost a look at the screen a
 *   swipe.
 * - `direction`: scroll `distance` of the height (or width) of the screen,
 *   1 by default, in the element, or else in what `getScreenScrollArea`
 *   finds, without a margin of 10% on each side: `down` shows what is
 *   further down, so the finger moves up.
 *   The finger moves at `IOS_SCROLL_SPEED` and holds still at the end, so
 *   that the content does not fling on. XCTest scrolls a page; mobilecli
 *   can only swipe, at most over the element without its margins.
 * - `predicateString`: swipe until the first element that matches the
 *   predicate string is on the screen, as `name`, with the same difference:
 *   the first match on the whole screen counts. See `strategies/predicate`
 *   for what a predicate string can be.
 * - `toVisible`: swipe until the element of `elementId` is on the screen,
 *   in its nearest parent that scrolls, as `mobile: scrollToElement`.
 * Mobilewright: `screen.swipe()`, `locator.scrollIntoViewIfNeeded()`.
 * mobilecli: `device.io.gesture`, `device.dump.ui`, `device.io.swipe`,
 * `device.io.scrollUntil`
 */
export async function mobileScroll (session: Session, params: ScriptParams = {}) {
    const name = 'scroll'
    const { name: childName, direction, distance = 1, predicateString, toVisible } = params
    const elementId = getElementId(name, params)

    if (childName !== undefined) {
        if (typeof childName !== 'string') {
            throw new Error(`The 'name' of "mobile: ${name}" must be an accessibility id, got ${JSON.stringify(childName)}`)
        }
        const childId = session.elements.register({ using: ACCESSIBILITY_ID, value: childName, index: 0 })
        const result = await scrollTo(session, childId, MAX_SCROLLS_TO_ELEMENT, 'up', elementId)
        if (!result.found) {
            throw new Error(`"mobile: ${name}" did not bring the element "${childName}" onto the screen ${getSwipesMessage(session, result, MAX_SCROLLS_TO_ELEMENT)}`)
        }
        return null
    }
    if (direction !== undefined) {
        const scrollDirection = getScriptDirection(`mobile: ${name}`, direction)
        if (!isNumber(distance) || distance <= 0) {
            throw new Error(`The 'distance' of "mobile: ${name}" must be a number above 0, got ${JSON.stringify(distance)}`)
        }
        const area = withGestureMargins(elementId ? await getIOSArea(session, elementId) : await getScreenScrollArea(session))
        const screen = await getScreenSize(session)
        const vertical = scrollDirection === 'up' || scrollDirection === 'down'
        const size = vertical ? area.bottom - area.top : area.right - area.left
        const percent = Math.min(1, distance * (vertical ? screen.height : screen.width) / (size || 1))
        await scrollLine(session, getSwipeRectLine(area, REVERSE[scrollDirection], percent), IOS_SCROLL_SPEED)
        await waitForStillScreen(session)
        return null
    }
    if (predicateString !== undefined) {
        if (typeof predicateString !== 'string') {
            throw new Error(`The 'predicateString' of "mobile: ${name}" must be a predicate string, got ${JSON.stringify(predicateString)}`)
        }
        // a string that can not be read fails here, before a look at the screen
        parsePredicate(predicateString)
        const childId = session.elements.register({ using: IOS_PREDICATE_STRING, value: predicateString, index: 0 })
        const result = await scrollTo(session, childId, MAX_SCROLLS_TO_ELEMENT, 'up', elementId)
        if (!result.found) {
            throw new Error(`"mobile: ${name}" did not bring an element of the predicate string "${predicateString}" onto the screen ${getSwipesMessage(session, result, MAX_SCROLLS_TO_ELEMENT)}`)
        }
        return null
    }
    if (toVisible) {
        if (!elementId) {
            throw new Error(`"mobile: ${name}" with 'toVisible' needs an elementId`)
        }
        const result = await scrollToVisible(session, elementId)
        if (!result.found) {
            throw new Error(`"mobile: ${name}" did not bring the element onto the screen ${getSwipesMessage(session, result, MAX_SCROLLS_TO_ELEMENT)}`)
        }
        return null
    }
    throw new Error(`"mobile: ${name}" needs a name, direction, predicateString or toVisible`)
}
