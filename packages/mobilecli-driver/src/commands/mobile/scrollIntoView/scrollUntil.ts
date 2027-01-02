import logger from '@wdio/logger'

import { isFullTreeStrategy, PACKAGE_NAME } from '../../../constants.js'
import type { ElementQuery } from '../../../elements.js'
import { RpcError } from '../../../rpc.js'
import { act } from '../../../screen/index.js'
import type { Session } from '../../../types.js'
import { NO_SCROLL_VIEW_ERROR, checkDirection, getPercent, getSwipeArea } from '../swipe.js'
import { type ScrollIntoViewOptions, type ScrollElement, DEFAULT_SWIPE_DURATION } from './options.js'

/**
 * The scroll of Android in one call of mobilecli (`device.io.scrollUntil`).
 */

const log = logger(PACKAGE_NAME)

export const SCROLL_UNTIL = 'device.io.scrollUntil'

/**
 * What one swipe of `device.io.scrollUntil` may take on top of the move,
 * in ms: a wait until the screen stands still, and a look at an app that
 * is busy after the scroll. Settings of Android takes 1 to 3 s.
 */
const SCROLL_STEP_TIME = 10_000

/**
 * The most swipes and the longest time, in ms, that mobilecli takes for one
 * `device.io.scrollUntil`. WebdriverIO has no limit, so the swipes that are
 * left go in the next call.
 */
const SCROLL_UNTIL_MAX_SCROLLS = 100

const SCROLL_UNTIL_MAX_TIMEOUT = 300_000

/**
 * The time on top of the swipes for the call, in ms. More than what the
 * mobilecli server adds, so that the server tells why when it times out.
 */
const SCROLL_UNTIL_CALL_MARGIN = 100_000

/**
 * the answer of `device.io.scrollUntil`
 */
interface ScrollUntilResult {
    found: boolean
    scrolls: number
    endReached?: boolean
    noScrollArea?: boolean
    timedOut?: boolean
    /**
     * with `fullyVisible`: whether the whole element is in the area. A
     * mobilecli that does not know `fullyVisible` leaves it out.
     */
    fullyVisible?: boolean
}

/**
 * Swipe until the element is displayed, in calls of mobilecli: the loop of
 * `scrollIntoView()` after its first look, on the device. A call takes at
 * most 100 swipes and 5 minutes; the swipes that are left go in the next
 * call, which looks first, so there is still no look after the last swipe.
 * The element is the one of a registered id, or else the one that the first
 * look searched for: WebdriverIO gives no id to an element that is not on
 * the screen.
 * With `stopAtEnd` it also stops once a swipe did not move the list, and
 * with `deadline` when there is no time left: a call gets at most the time
 * that is left. With `fullyVisible` mobilecli swipes on until the whole
 * element is on the screen.
 * @return whether the element came onto the screen, `undefined` if mobilecli
 *         can not do it (an older version, a device without it) or the
 *         driver does not know the selector
 * @throws the errors of `swipe()` for a direction it does not know and for
 *         a screen without a scrollable element
 */
export async function scrollUntil (
    session: Session,
    element: ScrollElement,
    { maxScrolls, direction, duration, percent, scrollableElement, stopAtEnd, fullyVisible, deadline, progress }: Required<Pick<ScrollIntoViewOptions, 'maxScrolls' | 'direction'>> & ScrollIntoViewOptions
): Promise<boolean | undefined> {
    const query = getQuery(session, element)
    if (!query || session.unsupportedMethods?.has(SCROLL_UNTIL)) {
        return undefined
    }
    checkDirection(direction)
    const area = scrollableElement ? await getSwipeArea(session, scrollableElement) : undefined
    const swipeDuration = duration ? Math.round(duration) : undefined

    // WebdriverIO's loop swipes 3 times for 2.5
    const total = Math.ceil(maxScrolls)
    for (let left = total; left > 0;) {
        const scrolls = Math.min(left, SCROLL_UNTIL_MAX_SCROLLS)
        const timeLeft = deadline === undefined ? Infinity : Math.floor(deadline - Date.now())
        if (timeLeft <= 0) {
            if (progress) {
                progress.outOfTime = true
            }
            return false
        }
        const needed = Math.min(scrolls * ((swipeDuration || DEFAULT_SWIPE_DURATION) + SCROLL_STEP_TIME), SCROLL_UNTIL_MAX_TIMEOUT)
        const timeout = Math.min(needed, timeLeft)
        let result: ScrollUntilResult
        try {
            result = await act(session, SCROLL_UNTIL, {
                strategy: query.using,
                value: query.value,
                index: query.index,
                direction,
                maxScrolls: scrolls,
                percent: getPercent(percent || undefined),
                ...(swipeDuration ? { duration: swipeDuration } : {}),
                ...(area ? { area } : {}),
                ...(stopAtEnd ? { stopAtEnd } : {}),
                ...(fullyVisible ? { fullyVisible } : {}),
                timeout
            }, timeout + SCROLL_UNTIL_CALL_MARGIN) as ScrollUntilResult
        } catch (error) {
            // only the first call can find that out: no swipe was made yet
            if (left < total || !isUnsupported(error)) {
                throw error
            }
            log.info(`mobilecli can not scroll until an element is displayed (${(error as Error).message}): swiping one call at a time`)
            session.unsupportedMethods = (session.unsupportedMethods ?? new Set()).add(SCROLL_UNTIL)
            return undefined
        }

        if (result.noScrollArea) {
            throw new Error(NO_SCROLL_VIEW_ERROR)
        }
        const made = result.found || result.endReached || result.timedOut ? result.scrolls : scrolls
        if (progress) {
            progress.swipes += made
        }
        if (result.found) {
            if (fullyVisible && result.fullyVisible === false) {
                log.info('The element is on the screen, but not all of it: it is larger than the scrollable element, or the swipes did not move it further')
            }
            return true
        }
        if (stopAtEnd && result.endReached) {
            return false
        }
        if (made === 0) {
            // the time that was left was too short for a swipe
            if (timeout < needed) {
                if (progress) {
                    progress.outOfTime = true
                }
                return false
            }
            throw new Error(`Element not displayed: a scroll by scrolling "${direction}" took longer than ${timeout}ms`)
        }
        left -= made
    }
    return false
}

/**
 * How the driver finds the element, `undefined` if it does not know. An
 * element without an id takes the selector of the only find of its first
 * look; with more finds, such as of a hook, the swipe loop is used, which
 * looks at the element itself.
 */
function getQuery (session: Session, { elementId, index }: ScrollElement): ElementQuery | undefined {
    let query: ElementQuery | undefined
    if (elementId) {
        try {
            query = session.elements.getQuery(elementId)
        } catch {
            return undefined
        }
    } else {
        const search = session.elements.onlySearch
        query = search && { ...search, index: index ?? 0 }
    }
    /**
     * mobilecli matches a selector on the whole screen and does not know
     * the parent of a chained selector (`$(a).$(b)`). The place of the
     * element among all matches on the screen is no answer: mobilecli
     * counts the matches again in every look, and the place shifts when
     * other matches leave or enter the tree during the swipes. So the
     * swipe loop scrolls to such an element, which finds it below its
     * parent in every look.
     */
    if (query?.parent) {
        return undefined
    }
    /**
     * Neither does mobilecli know XPath, or the elements that only the
     * full tree has: the swipe loop finds those in every look too.
     */
    return isFullTreeStrategy(query?.using) || query?.full ? undefined : query
}

/**
 * An older mobilecli does not know the method. A device that can not do
 * it, such as a remote device, says so.
 */
function isUnsupported (error: unknown) {
    return error instanceof RpcError && (error.code === -32601 || error.message.includes('scroll until is not supported'))
}
