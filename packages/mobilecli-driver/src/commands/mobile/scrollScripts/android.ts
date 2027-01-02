import { ANDROID, ANDROID_UIAUTOMATOR, CLASS_NAME, PACKAGE_NAME } from '../../../constants.js'
import { ElementError } from '../../../elements.js'
import { act, dumpUI, getLastUITree, waitForStillScreen, waitForVisible } from '../../../screen/index.js'
import { findNodes } from '../../../strategies/byAttribute.js'
import { toTreeSelector } from '../../../strategies/index.js'
import type { TreeNode } from '../../../tree.js'
import type { Session } from '../../../types.js'
import type { UiSelector } from '../../../strategies/uiautomator/index.js'
import { resolveUiAutomator } from '../../../strategies/uiautomator/device.js'
import { getDeadline } from '../scrollIntoView/index.js'
import { getMoveDuration, getScriptArea, getScriptDirection, getScriptSpeed, getSwipeRectLine, withGestureMargins, type Direction, type GestureArea } from '../swipe.js'
import { scrollLine } from './ios.js'
import { findFirstScrollable } from './parents.js'
import { type ScriptParams, isNumber, flatten, REVERSE, getElementId, scrollTo, getSwipesMessage } from './shared.js'

/**
 * The scroll scripts of UiAutomator2: `mobile: scrollGesture`,
 * `mobile: flingGesture`, `mobile: scroll` and `mobile: scrollBackTo`.
 */

/**
 * What is in an area of the screen: every element in it with its place
 * and text, to see whether a scroll moved the content. A list that reuses
 * its rows has the same places with another text.
 */
function getContent (nodes: TreeNode[], { left, top, right, bottom }: GestureArea) {
    return flatten(nodes)
        .filter(({ rect }) => rect.x < right && rect.x + rect.width > left && rect.y < bottom && rect.y + rect.height > top)
        .map(({ type, text, label, identifier, rect }) => `${type}|${text ?? ''}|${label ?? ''}|${identifier ?? ''}|${rect.x},${rect.y},${rect.width},${rect.height}`)
        .join('\n')
}

/**
 * what the driver last saw in an area, a new look if it saw nothing since
 * it did something on the screen, or only the full tree for XPath
 */
async function readContent (session: Session, area: GestureArea) {
    return getContent(getLastUITree(session) ?? (await dumpUI(session)).elements, area)
}

/**
 * Whether a gesture moved the content of an area: the area before, and
 * after the screen stands still. UiAutomator2 hears from Android whether
 * the end of the content was reached; mobilecli does not say, so content
 * that did not move counts as the end. That costs one look at the screen.
 */
async function moves (session: Session, area: GestureArea, gesture: () => Promise<void>) {
    const before = await readContent(session, area)
    await gesture()
    await waitForStillScreen(session)
    return await readContent(session, area) !== before
}

/**
 * The speeds of `mobile: scrollGesture` and `mobile: flingGesture` without
 * `speed`, in dp a second, as `DEFAULT_SCROLL_SPEED` and
 * `DEFAULT_FLING_SPEED` of `UiObject2`
 */
export const DEFAULT_SCROLL_SPEED = 1500

export const DEFAULT_FLING_SPEED = 7500

/**
 * The slowest fling of `mobile: flingGesture`, in pixels a second: the
 * minimum fling velocity of Android, 50 by default, as the docs of
 * UiAutomator2 say. mobilecli does not read the one of the view.
 */
export const MIN_FLING_SPEED = 50

/**
 * `mobile: scrollGesture` of UiAutomator2: scroll the element, the area of
 * `left`, `top`, `width` and `height`, or the first scrollable element
 * without both, as `scroll` of UiAutomator.
 * - `down` shows what is further down, so the finger moves up, from the
 *   edge of the area, `percent` of it. A `percent` above 1 scrolls that
 *   many times, and stops when the content does not move anymore.
 * - The element is the part of it on the screen without a margin of 10%
 *   on each side; an area is used as it is.
 * - The finger moves at `speed` pixels a second, 1500 times the density
 *   without it, and holds still for `SCROLL_HOLD` ms before it lifts.
 * - It returns whether the content can scroll further: `false` when a
 *   scroll did not move the content, see `moves`. UiAutomator2 hears it
 *   when the end is reached, the driver one scroll later.
 * Mobilewright: `screen.swipe()`. mobilecli: `device.io.gesture`,
 * `device.dump.ui`
 */
export async function mobileScrollGesture (session: Session, params: ScriptParams = {}) {
    const name = 'mobile: scrollGesture'
    const direction = getScriptDirection(name, params.direction)
    const { percent } = params
    if (!isNumber(percent) || percent <= 0) {
        throw new Error(`The 'percent' of "${name}" must be a number above 0, got ${JSON.stringify(percent)}`)
    }
    const speed = getScriptSpeed(session, name, params.speed, DEFAULT_SCROLL_SPEED)
    const area = await getScriptArea(session, name, params, async () => withGestureMargins((await findFirstScrollable(session, 'scrollGesture')).node.rect))

    for (let left = percent; left > 0; left -= 1) {
        const line = getSwipeRectLine(area, REVERSE[direction], Math.min(left, 1))
        if (!await moves(session, area, () => scrollLine(session, line, speed))) {
            return false
        }
    }
    return true
}

/**
 * `mobile: flingGesture` of UiAutomator2: a fast swipe over the whole
 * element or area, as `fling` of UiAutomator, so that the content flings
 * on after the finger lifts.
 * - `down` shows what is further down, so the finger moves up.
 * - `speed` is in pixels a second, 7500 times the density without it, and
 *   at least `MIN_FLING_SPEED`.
 * - It returns whether the content can scroll further: `false` when the
 *   fling did not move the content, see `moves`.
 * Mobilewright: `screen.swipe()`. mobilecli: `device.io.swipe`,
 * `device.dump.ui`
 */
export async function mobileFlingGesture (session: Session, params: ScriptParams = {}) {
    const name = 'mobile: flingGesture'
    const direction = getScriptDirection(name, params.direction)
    const speed = getScriptSpeed(session, name, params.speed, DEFAULT_FLING_SPEED)
    if (speed < MIN_FLING_SPEED) {
        throw new Error(`The 'speed' of "${name}" is less than the minimum fling velocity ${MIN_FLING_SPEED}, got ${speed}`)
    }
    const area = await getScriptArea(session, name, params)
    const { from, to } = getSwipeRectLine(area, REVERSE[direction], 1)
    return moves(session, area, async () => {
        await act(session, 'device.io.swipe', { x1: from.x, y1: from.y, x2: to.x, y2: to.y, duration: getMoveDuration(from, to, speed) })
    })
}

/**
 * The most swipes of `mobile: scroll` and `mobile: scrollBackTo` of
 * UiAutomator2 without `maxSwipes`
 */
export const DEFAULT_MAX_SWIPES = 30

/**
 * The scrollable element of `mobile: scroll` and `mobile: scrollBackTo`:
 * the one of the id, else the first scrollable element on the screen, with
 * an id for it. Its direction is `down`, or `right` for a
 * `HorizontalScrollView`, as in UiAutomator2.
 */
async function getScrollable (session: Session, name: string, elementId?: string): Promise<{ id: string, direction: Direction }> {
    if (elementId) {
        const { type } = (await waitForVisible(session, elementId))
        return { id: elementId, direction: type === 'android.widget.HorizontalScrollView' ? 'right' : 'down' }
    }
    const { node, tree } = await findFirstScrollable(session, name)
    const index = findNodes(tree, ANDROID, CLASS_NAME, node.type).indexOf(node)
    return {
        id: session.elements.register({ using: CLASS_NAME, value: node.type, index }),
        direction: node.type === 'android.widget.HorizontalScrollView' ? 'right' : 'down'
    }
}

/**
 * `mobile: scroll` of UiAutomator2: swipe in the scrollable element until
 * the element of `strategy` and `selector` is on the screen, as
 * `scrollIntoView()`. Nothing happens if it is on the screen already.
 * - The scrollable element is the one of `elementId`, else the first
 *   scrollable element on the screen. Unlike UiAutomator2, which only looks
 *   inside the scrollable element, the first match on the whole screen
 *   counts, as for the `name` of `mobile: scroll` on iOS.
 * - `direction` is the way the content scrolls: `down` shows what is
 *   further down, and is the default, or `right` in a
 *   `HorizontalScrollView`.
 * - At most `maxSwipes` swipes, 30 by default, then it fails with `no such
 *   element`.
 * - Only the strategies of the driver; `fromStart` is not supported. A
 *   `-android uiautomator` string is read as for a find, so a
 *   `UiScrollable` in it scrolls first.
 * Mobilewright: `locator.scrollIntoViewIfNeeded()`. mobilecli:
 * `device.dump.ui`, `device.io.swipe`, `device.io.scrollUntil`
 */
export async function mobileScrollToSelector (session: Session, params: ScriptParams = {}) {
    const name = 'scroll'
    const { strategy, selector, maxSwipes = DEFAULT_MAX_SWIPES, fromStart } = params
    if (typeof strategy !== 'string' || typeof selector !== 'string') {
        throw new Error(`"mobile: ${name}" needs a strategy and a selector`)
    }
    const query = toTreeSelector(strategy, selector, ANDROID)
    if (!query) {
        throw new Error(`The strategy "${strategy}" of "mobile: ${name}" is not supported by ${PACKAGE_NAME}`)
    }
    if (!Number.isInteger(maxSwipes) || (maxSwipes as number) < 0) {
        throw new Error(`The 'maxSwipes' of "mobile: ${name}" must be a whole number of at least 0, got ${JSON.stringify(maxSwipes)}`)
    }
    if (fromStart) {
        throw new Error(`The 'fromStart' of "mobile: ${name}" is not supported by ${PACKAGE_NAME}`)
    }
    const isUiAutomator = query.using === ANDROID_UIAUTOMATOR
    let selectors: UiSelector[] | undefined
    if (isUiAutomator) {
        // read the string once, so that a string that can not be read fails here
        selectors = await resolveUiAutomator(session, query.value)
        if (!selectors) {
            // the list or the row of a `UiScrollable` is not there: a find has no element then
            throw new ElementError('no such element', `"mobile: ${name}" did not find the element with the selector "${selector}" (${strategy})`)
        }
    }
    const scrollable = await getScrollable(session, name, getElementId(name, params))
    const direction = params.direction === undefined ? scrollable.direction : getScriptDirection(`mobile: ${name}`, params.direction)
    const targetId = session.elements.register({ ...query, index: 0, ...(selectors ? { first: true, selectors } : {}) })

    const result = await scrollTo(session, targetId, maxSwipes as number, REVERSE[direction], scrollable.id)
    if (!result.found) {
        throw new ElementError('no such element', `"mobile: ${name}" did not find the element with the selector "${selector}" (${strategy}) ${getSwipesMessage(session, result, maxSwipes as number)}`)
    }
    return null
}

/**
 * `mobile: scrollBackTo` of UiAutomator2: swipe in the element of
 * `elementId` until the element of `elementToId` is on the screen, as
 * `scrollIntoView()`. As `UiScrollable.scrollIntoView` of UiAutomator2,
 * which finds the element above and below the screen:
 * - nothing happens if the element is on the screen already;
 * - else it swipes back to the start of the list, at most
 *   `DEFAULT_MAX_SWIPES` times, and stops there or at the element;
 * - then it swipes forward, at most `DEFAULT_MAX_SWIPES` times past the
 *   place where it started: the swipes back and `DEFAULT_MAX_SWIPES`. The
 *   content scrolls `down`, or `right` in a `HorizontalScrollView`.
 * UiAutomator2 flings back to the start; the driver swipes, as forward, so
 * it may not reach the start of a long list, and the swipes forward first
 * go back to where it started. An Android swipe takes about 2.6 s with the
 * looks, so the 90 swipes at most could take longer than a test may: no
 * swipe starts later than `TEST_TIMEOUT_MARGIN` before the test timeout,
 * counted from the start of the command, see `getDeadline`.
 * Mobilewright: `locator.scrollIntoViewIfNeeded()`. mobilecli:
 * `device.dump.ui`, `device.io.swipe`, `device.io.scrollUntil`
 */
export async function mobileScrollBackTo (session: Session, params: ScriptParams = {}) {
    const name = 'scrollBackTo'
    const elementId = getElementId(name, params)
    const elementToId = getElementId(name, params, 'elementToId')
    if (!elementId || !elementToId) {
        throw new Error(`"mobile: ${name}" needs an elementId and an elementToId`)
    }
    const deadline = getDeadline(session)
    const scrollable = await getScrollable(session, name, elementId)
    // the finger goes the way the content scrolls: back to the start
    const back = { swipes: 0, outOfTime: false }
    if ((await scrollTo(session, elementToId, DEFAULT_MAX_SWIPES, scrollable.direction, scrollable.id, { stopAtEnd: true, deadline, progress: back })).found) {
        return null
    }
    const forward = { swipes: 0, outOfTime: back.outOfTime }
    if (!back.outOfTime && (await scrollTo(session, elementToId, back.swipes + DEFAULT_MAX_SWIPES, REVERSE[scrollable.direction], scrollable.id, { deadline, progress: forward })).found) {
        return null
    }
    const swipes = `${back.swipes} swipes back and ${forward.swipes} forward`
    throw new ElementError('no such element', forward.outOfTime
        ? `"mobile: ${name}" did not bring the element onto the screen before the test timeout of ${session.testTimeout}ms, in ${swipes}`
        : `"mobile: ${name}" did not bring the element onto the screen in ${swipes}`)
}
