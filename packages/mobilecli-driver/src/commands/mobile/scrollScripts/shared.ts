import type { TreeNode } from '../../../tree.js'
import type { Session } from '../../../types.js'
import { isElementDisplayed } from '../../element/isElementDisplayed.js'
import { isScrollLimitError, scrollIntoView, type ScrollElement, type ScrollIntoViewOptions, type ScrollProgress } from '../scrollIntoView/index.js'
import { swipe, type Direction, type SwipeOptions } from '../swipe.js'

/**
 * What the scroll scripts of both platforms share: their parameters, and
 * the scroll to an element.
 */

/**
 * the params of a `mobile:` script, as an object
 */
export type ScriptParams = Record<string, unknown>

export const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

export const flatten = (nodes: TreeNode[]): TreeNode[] => nodes.flatMap((node) => [node, ...flatten(node.children ?? [])])

export const REVERSE: Record<Direction, Direction> = { up: 'down', down: 'up', left: 'right', right: 'left' }

/**
 * the id of the element of a script: `elementId`, or `element`, its name
 * before Appium 1.22
 */
export function getElementId (name: string, params: ScriptParams, key: 'elementId' | 'elementToId' = 'elementId'): string | undefined {
    const id = key === 'elementId' ? params.elementId ?? params.element : params[key]
    if (id !== undefined && typeof id !== 'string') {
        throw new TypeError(`The ${key} of "mobile: ${name}" must be the id of an element, got ${JSON.stringify(id)}`)
    }
    return id
}

/**
 * An element of a script for `scrollIntoView()`, which wants an element of
 * WebdriverIO: it looks with `isDisplayed()` and swipes with `swipe()` of
 * its browser, which is the element itself as it has no parent.
 */
function toScrollElement (session: Session, elementId: string): ScrollElement & { swipe (options: SwipeOptions): Promise<void> } {
    return {
        elementId,
        isDisplayed: () => isElementDisplayed(session, elementId),
        swipe: (options) => swipe(session, options)
    }
}

/**
 * a scrollable element of a script for `scrollIntoView()`
 */
const toScrollableElement = (elementId: string) => ({ elementId, waitForExist: async () => undefined })

/**
 * Scroll until the element is on the screen with the swipes of
 * `scrollIntoView()`, which on iOS swipe toward an element that the UI
 * tree has.
 * @param direction  the way the finger swipes for an element that is not in
 *                   the tree
 * @param options    `stopAtEnd`, `deadline` and `progress` of the driver's
 *                   own `scrollIntoView()`
 * @return whether the element came onto the screen, the swipes, and
 *         whether the test timeout stopped them
 */
export async function scrollTo (
    session: Session,
    elementId: string,
    maxScrolls: number,
    direction: Direction,
    scrollableElementId?: string,
    options: Pick<ScrollIntoViewOptions, 'stopAtEnd' | 'fullyVisible' | 'deadline' | 'progress'> = {}
): Promise<ScrollResult> {
    const progress = options.progress ?? { swipes: 0, outOfTime: false }
    try {
        await scrollIntoView(session, toScrollElement(session, elementId), {
            maxScrolls,
            direction,
            ...(scrollableElementId ? { scrollableElement: toScrollableElement(scrollableElementId) } : {}),
            ...options,
            progress
        })
        return { found: true, ...progress }
    } catch (error) {
        if (isScrollLimitError(error)) {
            return { found: false, ...progress }
        }
        throw error
    }
}

/**
 * what `scrollTo` did
 */
export interface ScrollResult extends ScrollProgress {
    found: boolean
}

/**
 * the end of the error of a script whose swipes did not bring the element
 * onto the screen: the swipes it may make, or that it stopped before the
 * test timeout, see `getDeadline`
 */
export function getSwipesMessage (session: Session, { swipes, outOfTime }: ScrollProgress, maxSwipes: number) {
    return outOfTime
        ? `before the test timeout of ${session.testTimeout}ms, in ${swipes} swipes`
        : `in ${maxSwipes} swipes`
}
