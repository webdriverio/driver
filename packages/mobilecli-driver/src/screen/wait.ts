import { ANDROID, IOS, isFullTreeStrategy } from '../constants.js'
import { isNodeEnabled, isNodeOnScreen, isNodeVisible, type TreeNode } from '../tree.js'
import type { Session } from '../types.js'
import { sleep } from './look.js'
import { look } from './read.js'
import { getScreenSize } from './size.js'
import { getInViewRect } from './touch.js'

/**
 * The waits of a command for its element: visible, on the screen, ready
 * for an action.
 */

type Check = 'visible' | 'onScreen' | 'actionable' | 'inView'

/**
 * whether a check needs the element to be enabled and not moving
 */
const isActionCheck = (check: Check) => check === 'actionable' || check === 'inView'

/**
 * an element that passed a check, with the part of it that is on the
 * screen for `inView`
 */
interface Found {
    node: TreeNode
    inView?: TreeNode['rect']
}

/**
 * Why an element that Appium finds may not be in the UI tree of mobilecli,
 * for the error of an element that is not found
 */
export const NOT_IN_TREE_HINT = 'Mobilecli leaves the on-screen keyboard and the status bar out of its UI tree, ' +
    'and elements without a label, an id or a text that can not be tapped.'

/**
 * the same for an element of XPath, which is searched in the full tree:
 * that has every element of the app
 */
export const NOT_IN_FULL_TREE_HINT = 'Mobilecli leaves the on-screen keyboard and the status bar out of its UI tree.'

/**
 * why an element does not pass a check, `undefined` if it does
 */
function getReason (node: TreeNode | undefined, check: Check) {
    if (!node) {
        return 'no matching element found'
    }
    if (!isNodeVisible(node)) {
        return 'element found but not visible'
    }
    if (isActionCheck(check) && !isNodeEnabled(node)) {
        return 'element found but not enabled'
    }
}

/**
 * Wait until an element passes a check.
 * - `visible`, for a command that reads from the element. It is
 *   `locator.resolveVisible()` of Mobilewright.
 * - `onScreen`, for a command that reads where the element is: it is
 *   visible, and at least a part of it is on the screen, see `isOnScreen`.
 * - `actionable`, for a command that uses the element: it is visible,
 *   enabled, and at the same place in two looks at the screen, so it is not
 *   moving. It is `locator.resolveActionable()` of Mobilewright.
 * - `inView`, for a finger that goes to the element: `actionable`, and at
 *   least a part of it is on the screen, which it gives. On iOS the UI tree
 *   also has the elements that are scrolled away, and a finger that goes
 *   there would touch outside the screen.
 *
 * Mobilewright looks at the screen itself, twice for `actionable`. The
 * driver counts the looks of WebdriverIO: it found the element right before
 * the command (one look), or it waited for the element and then found it
 * (two looks). So a command mostly needs one more look or none.
 * The place on the screen is looked at once the element does not move, so
 * a look that is followed by another one costs no call for it.
 * @return the element as it is on the screen
 */
async function waitFor (session: Session, elementId: string, check: Check): Promise<Found> {
    const { timeout, interval } = session.wait
    const { screenFreshTime, stabilityDelay } = session.settings
    const deadline = Date.now() + timeout
    let seen = session.elements.getObservation(elementId, screenFreshTime) || null

    while (true) {
        seen = seen || await look(session, elementId)
        let reason = getReason(seen?.node, check)

        if (seen && !reason) {
            /**
             * an element that keeps moving is used where it is when the
             * time is up, the same as in Mobilewright
             */
            if (isActionCheck(check) && !seen.stable && Date.now() < deadline) {
                await sleep(stabilityDelay)
                seen = null
                continue
            }
            const found = await getFound(session, seen.node, check)
            if (found) {
                return found
            }
            reason = 'element found but not on the screen'
        }
        if (Date.now() >= deadline) {
            const { using, value, full } = session.elements.getQuery(elementId)
            const hint = seen ? '' : `. ${isFullTreeStrategy(using) || full ? NOT_IN_FULL_TREE_HINT : NOT_IN_TREE_HINT}`
            const error = new Error(`Element with the selector "${value}" (${using}): ${reason} after ${timeout}ms${hint}`)
            /**
             * Not a WebDriver error name on purpose: for `stale element
             * reference` and `element not interactable` WebdriverIO
             * waits a second time.
             */
            error.name = 'MobilecliTimeoutError'
            throw error
        }
        await sleep(interval)
        seen = null
    }
}

/**
 * The element of a check that it passed, `undefined` if it is not on the
 * screen for `onScreen` or `inView`.
 * - `onScreen` uses `isOnScreen`.
 * - `inView` reads the part on the screen with `getInViewRect`, which also
 *   says whether there is one: one look at the size of the screen at most.
 *   On Android, and without the size of the screen, `isOnScreen` counts an
 *   element as on the screen, so the whole element is the part when
 *   `getInViewRect` finds none.
 */
async function getFound (session: Session, node: TreeNode, check: Check): Promise<Found | undefined> {
    if (check === 'onScreen') {
        return await isOnScreen(session, node) ? { node } : undefined
    }
    if (check !== 'inView') {
        return { node }
    }
    const inView = await getInViewRect(session, node.rect)
    if (inView) {
        return { node, inView }
    }
    return session.device.platform === ANDROID || !session.device.screenSize ? { node, inView: node.rect } : undefined
}

export async function waitForVisible (session: Session, elementId: string) {
    return (await waitFor(session, elementId, 'visible')).node
}

export async function waitForOnScreen (session: Session, elementId: string) {
    return (await waitFor(session, elementId, 'onScreen')).node
}

export async function waitForActionable (session: Session, elementId: string) {
    return (await waitFor(session, elementId, 'actionable')).node
}

/**
 * Wait until a finger can go to an element: it is visible, enabled, not
 * moving, and a part of it is on the screen, see `waitFor`.
 * @return the element, and the part of it that is on the screen
 */
export async function waitForInView (session: Session, elementId: string) {
    const { node, inView } = await waitFor(session, elementId, 'inView')
    return { node, inView: inView! }
}

/**
 * Whether at least a part of an element is on the screen. On iOS the UI
 * tree also has the elements that are scrolled away, so the driver looks
 * whether the element is on the screen, as XCUITest does. On Android these
 * elements are not in the tree.
 */
export async function isOnScreen (session: Session, node: TreeNode) {
    const size = session.device.screenSize
    if (session.device.platform === ANDROID || !size) {
        return true
    }
    /**
     * most elements are on the screen in portrait and in landscape, which
     * saves a call
     */
    const shortest = Math.min(size.width, size.height)
    return isNodeOnScreen(node, { width: shortest, height: shortest }) || isNodeOnScreen(node, await getScreenSize(session))
}

/**
 * Whether an element is scrolled away on iOS: visible in the UI tree, but
 * not on the screen. On Android such an element is not in the tree.
 * An element on the screen of the size that the driver has, as most are, is
 * on the screen. Only for one outside it the driver checks the size of the
 * screen as it is now, as the device may have turned since, see
 * `getScreenSize`. So an element that only a turn took off the screen counts
 * as on the screen.
 */
export async function isScrolledAway (session: Session, node: TreeNode) {
    const size = session.device.screenSize
    if (session.device.platform !== IOS || !size || !isNodeVisible(node) || isNodeOnScreen(node, size)) {
        return false
    }
    return !await isOnScreen(session, node)
}
