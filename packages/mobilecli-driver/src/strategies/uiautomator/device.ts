import logger from '@wdio/logger'

import { checkSelectorNodeProperties } from '../../attributes.js'
import { getDeadline, TEST_TIMEOUT_ERROR, TEST_TIMEOUT_MARGIN } from '../../commands/mobile/scrollIntoView/index.js'
import { PACKAGE_NAME } from '../../constants.js'
import { act, dumpUI, getScreenSize, sleep } from '../../screen/index.js'
import type { TreeNode } from '../../tree.js'
import type { Session } from '../../types.js'
import { parseUiAutomator } from './parser.js'
import { runScrollable, type UiDevice } from './scrollable.js'
import { UiObjectNotFoundError, type UiSelector } from './selector.js'

/**
 * `UiScrollable` on the device of a session: what `scrollable.ts`, which
 * only knows a tree and a selector, needs of mobilecli to scroll. The looks
 * are full trees of `device.dump.ui`, the swipes `device.io.gesture`.
 */

const log = logger(PACKAGE_NAME)

/**
 * how long `UiScrollable` waits after a swipe that did not move the list,
 * in ms, see `resolveUiAutomator`
 */
export const EDGE_EFFECT_TIME = 500

/**
 * a step of a swipe of UiAutomator, in ms
 */
const STEP_TIME = 5

/**
 * A swipe of `UiScrollable` with fewer steps than this is a fling, which
 * throws the content on: `flingForward()` has 5 steps, `scrollForward()` 55.
 */
const FLING_BELOW_STEPS = 20

/**
 * how long the finger of a scroll of `UiScrollable` moves at least, and
 * how long it holds still before it lifts, in ms
 */
const SCROLL_MOVE_TIME = 1000
const SCROLL_HOLD_TIME = 250

/**
 * Read a `-android uiautomator` string and run its `UiScrollable`
 * statements, which scroll, as Appium does while it reads the string.
 * @return the selectors that are left to match: an element is found again
 *         with them, without a scroll. `undefined` if a `UiScrollable` did
 *         not find the list it scrolls in, or the row it was asked for:
 *         then the find has no element, as with Appium.
 * @throws `invalid selector` for a string that can not be read
 */
export async function resolveUiAutomator (session: Session, value: string): Promise<UiSelector[] | undefined> {
    const statements = parseUiAutomator(value)
    const asked = statements.flatMap(({ selector, calls }) => [
        selector,
        ...(calls ?? []).flatMap(({ args }) => args.filter((arg): arg is UiSelector => typeof arg === 'object'))
    ])
    if (statements.every(({ calls }) => !calls)) {
        await checkSelectorNodeProperties(session, asked)
        return statements.map(({ selector }) => selector)
    }
    let roots: TreeNode[] | undefined
    let screen = session.device.screenSize ?? { width: Infinity, height: Infinity }
    let swipes = 0
    const deadline = getDeadline(session)
    const look = async () => {
        if (!roots) {
            roots = (await dumpUI(session, 'full')).elements
            await checkSelectorNodeProperties(session, asked)
            // after a turn of the device the size that the driver knows is the old one
            screen = await getScreenSize(session)
        }
        return roots
    }
    /**
     * the elements that are in an area, or partly, with their places and texts: what moves when
     * the list scrolls. Not the rest of the screen, where a clock or a
     * progress bar changes without a scroll.
     */
    const getContent = (nodes: TreeNode[], area: TreeNode['rect']) => {
        const content: unknown[] = []
        const visit = (node: TreeNode) => {
            const { x, y, width, height } = node.rect
            if (x < area.x + area.width && y < area.y + area.height && x + width > area.x && y + height > area.y) {
                content.push([node.type, x, y, width, height, node.text, node.label, node.identifier, node.value])
            }
            node.children?.forEach(visit)
        }
        nodes.forEach(visit)
        return JSON.stringify(content)
    }
    const device: UiDevice = {
        look,
        async swipe (from, to, steps, area) {
            /**
             * a list of 30 swipes back and 30 forward takes longer than a
             * test may: no swipe starts when the test is about to time out,
             * as for `scrollIntoView()`, or the swipes go on in the next test
             */
            if (deadline !== undefined && Date.now() > deadline) {
                throw new Error(
                    `${TEST_TIMEOUT_ERROR} of ${session.testTimeout}ms: the UiScrollable of the selector "${value}" stopped after ${swipes} swipes, ` +
                    `${TEST_TIMEOUT_MARGIN}ms before the timeout, so that the test does not time out while it scrolls`
                )
            }
            swipes++
            const before = getContent(await look(), area)
            /**
             * A scroll of UiAutomator moves the content about as far as
             * the finger goes, and a fling (5 steps) throws it on. Measured
             * with Appium on 2027-01-01: `scrollForward()` over 1628 px
             * moved the content 1570 px, with 200 steps 1603 px. So the
             * finger of a scroll moves for at least a second and holds
             * still before it lifts: a faster finger throws the content on.
             */
            const isFling = steps < FLING_BELOW_STEPS
            await act(session, 'device.io.gesture', {
                actions: [
                    { type: 'pointerMove', x: from.x, y: from.y, button: 0 },
                    { type: 'pointerDown', button: 0 },
                    { type: 'pointerMove', x: to.x, y: to.y, duration: isFling ? steps * STEP_TIME : Math.max(steps * STEP_TIME, SCROLL_MOVE_TIME), button: 0 },
                    ...(isFling ? [] : [{ type: 'pointerMove', x: to.x, y: to.y, duration: SCROLL_HOLD_TIME, button: 0 }]),
                    { type: 'pointerUp', button: 0 }
                ]
            })
            // the look waits until the screen is quiet, as every look on Android
            roots = undefined
            const scrolled = getContent(await look(), area) !== before
            if (!scrolled) {
                /**
                 * At the end of a list Android stretches the content and
                 * lets it fall back. A finger that comes down while it
                 * falls back takes hold of the stretch: measured on
                 * 2027-01-01, the next scroll then moved the content 794 px
                 * in place of 1730 px. The look does not wait for it, as
                 * the elements stay at their places. 100 ms was enough in 8
                 * of 8 scrolls.
                 */
                await sleep(EDGE_EFFECT_TIME)
            }
            return scrolled
        },
        get screen () {
            return screen
        },
        state: (session.uiAutomator ??= {})
    }
    const selectors: UiSelector[] = []
    try {
        for (const statement of statements) {
            selectors.push(statement.calls ? await runScrollable(device, statement) : statement.selector)
        }
    } catch (error) {
        if (error instanceof UiObjectNotFoundError) {
            log.debug(`UiScrollable: ${error.message}`)
            return undefined
        }
        throw error
    }
    await checkSelectorNodeProperties(session, asked)
    return selectors
}
