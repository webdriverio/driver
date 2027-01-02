import type { Session } from '../../../types.js'
import { type ScrollProgress } from './options.js'

/**
 * When a scroll stops: the test timeout, and the errors for an element
 * that the swipes did not find.
 */

/**
 * How long before the test timeout the last swipe of a scroll may start,
 * in ms: about two swipes on Android, with the looks.
 */
export const TEST_TIMEOUT_MARGIN = 5000

/**
 * The time, of `Date.now()`, after which a scroll starts no swipe anymore:
 * the test timeout from now, without `TEST_TIMEOUT_MARGIN`, but at least
 * half of it, see `getTestTimeout`. An Android swipe takes about 2.6 s with
 * the looks, so many swipes can take longer than a test may, and the test
 * then fails with the timeout of its framework while the swipes go on in
 * the next test. The driver does not know when the test started, so a test
 * that spent time before still runs into its timeout.
 * @return `undefined` without a test timeout
 */
export function getDeadline ({ testTimeout }: Pick<Session, 'testTimeout'>) {
    return testTimeout === undefined
        ? undefined
        : Date.now() + Math.max(testTimeout - TEST_TIMEOUT_MARGIN, testTimeout / 2)
}

export const TEST_TIMEOUT_ERROR = 'Element not found before the test timeout'

/**
 * whether the error is the one of `scrollIntoView()` for an element that
 * the swipes did not bring onto the screen, also before the test timeout
 */
export function isScrollLimitError (error: unknown) {
    const message = (error as Error | undefined)?.message ?? ''
    return message.startsWith('Element not found within scroll limit') || message.startsWith(TEST_TIMEOUT_ERROR)
}

/**
 * the error for an element that the swipes did not bring onto the screen:
 * the one of WebdriverIO, or the one for the test timeout
 */
export function getNotFoundMessage (session: Session, { swipes, outOfTime }: ScrollProgress, maxScrolls: number, direction: string) {
    if (!outOfTime) {
        return getScrollLimitMessage(maxScrolls, direction)
    }
    return `${TEST_TIMEOUT_ERROR} of ${session.testTimeout}ms: stopped after ${swipes} of ${maxScrolls} scrolls by scrolling "${direction}", ` +
        `${TEST_TIMEOUT_MARGIN}ms before the timeout, so that the test does not time out while it scrolls`
}

/**
 * the error of WebdriverIO for an element that the swipes did not bring
 * onto the screen
 */
function getScrollLimitMessage (maxScrolls: number, direction: string) {
    return `Element not found within scroll limit of ${maxScrolls} scrolls by scrolling "${direction}". ` +
        `Are you sure the element is within the scrollable element or the direction is correct? You can change the scrollable element or direction like this:

await elem.scrollIntoView({
    direction: 'left' // possible options are: 'up|down|left|right'
    scrollableElement: $('#scrollable'),
});

        `
}
