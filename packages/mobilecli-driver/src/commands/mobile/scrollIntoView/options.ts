import { type SwipeOptions } from '../swipe.js'

/**
 * The options of `scrollIntoView()`, and what it needs of an element.
 */

export type Direction = NonNullable<SwipeOptions['direction']>

/**
 * the options of `scrollIntoView()` of WebdriverIO in a native app
 */
export interface ScrollIntoViewOptions extends Pick<SwipeOptions, 'direction' | 'duration' | 'percent' | 'scrollableElement'> {
    maxScrolls?: number
    /**
     * Not an option of WebdriverIO: stop once a swipe does not move the
     * screen anymore, at the end of the list. For `mobile: scrollBackTo`,
     * which first goes back to the start of the list.
     */
    stopAtEnd?: boolean
    /**
     * Not an option of WebdriverIO: swipe until the whole element is in the
     * scrollable element and on the screen, or no swipe moves it further,
     * also an element that is displayed already, as WebDriver scrolls an
     * element into view. For `takeElementScreenshot`, which takes what is on
     * the screen. Only with `device.io.scrollUntil` of a mobilecli that knows
     * `fullyVisible`; otherwise the swipes stop at the first part on the
     * screen, and an element that is displayed is not swiped.
     */
    fullyVisible?: boolean
    /**
     * Not an option of WebdriverIO: the time, of `Date.now()`, after which
     * no swipe starts anymore. By default `getDeadline` of the start of the
     * command; `mobile: scrollBackTo` gives one for both its passes.
     */
    deadline?: number
    /**
     * Not an option of WebdriverIO: counts the swipes that were made, and
     * whether the deadline stopped them.
     */
    progress?: ScrollProgress
}

/**
 * the swipes of a `scrollIntoView()` so far
 */
export interface ScrollProgress {
    swipes: number
    outOfTime: boolean
}

/**
 * an element of WebdriverIO, and the browser it belongs to
 */
export interface ScrollElement {
    elementId?: string
    /**
     * the position in the elements of `$$()`, for an element of `$$()[index]`
     */
    index?: number
    isDisplayed (): Promise<boolean>
}

export interface SwipeBrowser {
    swipe (options: SwipeOptions): Promise<unknown>
}

export const DEFAULT_OPTIONS = { maxScrolls: 10, direction: 'up' } as const

/**
 * the swipe of `device.io.swipe` without a duration, in ms
 */
export const DEFAULT_SWIPE_DURATION = 1000
