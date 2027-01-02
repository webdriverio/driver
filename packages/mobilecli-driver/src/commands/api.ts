import { CommandRuntimeOptions } from 'webdriver'

import type { Session } from '../types.js'
import { setElementValue } from './element/setElementValue.js'
import { keys } from './mobile/keys.js'
import { pinch, zoom, type PinchAndZoomOptions } from './mobile/pinch.js'
import { scrollIntoView, type ScrollIntoViewOptions } from './mobile/scrollIntoView/index.js'
import { swipe, type SwipeOptions } from './mobile/swipe.js'
import { doubleClickElement, tapElement, type TapOptions } from './mobile/tap.js'
import { parseScreenshotOptions, saveImage, withScreenshotOptions } from './saveScreenshot.js'
import { wrapCommand } from './run.js'

/**
 * The commands of WebdriverIO that the driver takes over (`swipe()`,
 * `scrollIntoView()`, `tap()`, ...), on the browser and on an element.
 */

/**
 * what a protocol command of the driver is called with as `this`
 */
export interface Client {
    emit (event: string, payload: unknown): void
    options?: object
}

/**
 * an element of WebdriverIO
 */
interface ApiElement extends Client {
    elementId: string
    takeElementScreenshot (elementId: string): Promise<string>
    click (): Promise<void>
    waitForExist (): Promise<unknown>
    isDisplayed (): Promise<boolean>
}

type ApiCommand = (this: ApiElement, original: unknown, ...args: unknown[]) => Promise<unknown>

/**
 * the command of WebdriverIO that a replaced command can call
 */
type Original = (...args: unknown[]) => Promise<unknown>

type BrowserApiCommand = (this: Client, original: unknown, ...args: never[]) => Promise<unknown>

/**
 * a client that WebdriverIO commands can be changed on
 */
interface CommandClient {
    overwriteCommand (name: string, func: ApiCommand | BrowserApiCommand, options: { attachToElement: boolean }): void
}

/**
 * Commands of an element of the WebdriverIO API that the driver gives its own meaning,
 * because WebdriverIO sends them in a way that is made for Appium, or
 * slower than it needs to. Only these: a command that is replaced
 * does not get the wait of WebdriverIO for an element that is not on the
 * screen yet, so every other command stays the one of WebdriverIO.
 * - `$(selector).tap()` scrolls to an element that is not on the screen,
 *   as WebdriverIO does, and then is `$(selector).click()`, see
 *   `tapElement`. WebdriverIO sends its own `tap()` as an Appium script
 *   (`mobile: tap`, `mobile: clickGesture`). `browser.tap({ x, y })`
 *   stays the one of WebdriverIO: its script runs with mobilecli, see
 *   `executeScript`.
 * - `$(selector).setValue(text)` is one `setElementValue`, in place of
 *   `elementClear` and `elementSendKeys`. It is not a command of the
 *   session, so a test can not call it on its own.
 * - `$(selector).scrollIntoView()` swipes until the element is displayed,
 *   as WebdriverIO does in a native app, without its pause of 1000 ms at
 *   the end, and on iOS in the direction of the element, see
 *   `scrollIntoView`. WebdriverIO does not wait for a missing
 *   element before this command either.
 * - `$(selector).doubleClick()` is one `device.io.doubletap`, see
 *   `doubleClickElement`. WebdriverIO sends it as pointer actions.
 * - `$(selector).pinch()` and `$(selector).zoom()` are one two-finger
 *   `device.io.gesture`, see `pinchElement`. WebdriverIO sends them as an
 *   Appium script (`mobile: pinch`, `mobile: pinchCloseGesture`,
 *   `mobile: pinchOpenGesture`).
 * - `$(selector).saveScreenshot(filepath, options)` is the one of
 *   WebdriverIO, with the options `stillScreenshots` and
 *   `scrollIntoViewScreenshots`, which win over the settings, and the
 *   options of `device.screenshot` for the image (`format`, `quality`,
 *   `scale`, `maxSize`), see `parseScreenshotOptions`. An image that is
 *   not a plain PNG is saved by the driver, see `saveImage`: WebdriverIO
 *   only saves a `.png` there.
 */
export function getApiCommands (session: Session): Record<string, ApiCommand> {
    const fill = wrapCommand(session, 'setElementValue', setElementValue)
    /**
     * through `wrapCommand`, as the commands of the session: it takes the
     * timeout that `browser.setTimeout()` set, fails once the session has
     * ended, and logs the command
     */
    const pinchCommand = wrapCommand(session, 'pinch', function (this: Client, session: Session, options?: PinchAndZoomOptions) {
        return pinch(session, this as unknown as ApiElement, options)
    })
    const zoomCommand = wrapCommand(session, 'zoom', function (this: Client, session: Session, options?: PinchAndZoomOptions) {
        return zoom(session, this as unknown as ApiElement, options)
    })
    const doubleClickCommand = wrapCommand(session, 'doubleClick', function (this: Client, session: Session) {
        return doubleClickElement(session, this as unknown as ApiElement)
    })

    return {
        tap (_original, options?: TapOptions) {
            return tapElement(session, this as unknown as Parameters<typeof tapElement>[1], options)
        },
        async setValue (_original, value, options?: { mask?: boolean }) {
            if (typeof value !== 'string' && typeof value !== 'number') {
                throw new Error('The setValue command only takes string or number values.')
            }
            /**
             * A replaced command does not get the wait of WebdriverIO for an
             * element that is not on the screen yet. The wait command finds
             * it and gives the element its id.
             */
            if (!this.elementId) {
                await this.waitForExist()
            }
            /**
             * `{ mask: true }` hides the text in the log and the events, as
             * `addValue()` of WebdriverIO does it
             */
            const args: unknown[] = [this.elementId, String(value)]
            if (options) {
                args.push(new CommandRuntimeOptions(options))
            }
            return fill.apply(this, args)
        },
        scrollIntoView (_original, options?: ScrollIntoViewOptions | boolean) {
            return scrollIntoView(session, this, options)
        },
        async pinch (_original, options?: PinchAndZoomOptions) {
            await findFirst(this)
            return pinchCommand.call(this, options)
        },
        async zoom (_original, options?: PinchAndZoomOptions) {
            await findFirst(this)
            return zoomCommand.call(this, options)
        },
        async doubleClick () {
            await findFirst(this)
            return doubleClickCommand.call(this)
        },
        async saveScreenshot (original, filepath, options) {
            const run = parseScreenshotOptions(filepath, options, true)
            // a replaced command does not get the wait of WebdriverIO for an element that is not there yet
            if (!this.elementId) {
                await this.waitForExist()
            }
            return withScreenshotOptions(session, run, () => run.image
                ? saveImage(filepath as string, () => this.takeElementScreenshot(this.elementId))
                : (original as Original).call(this, filepath))
        }
    }
}

/**
 * Commands of the browser of the WebdriverIO API that the driver does with
 * a command of mobilecli, in place of the actions of the WebDriver protocol
 * that WebdriverIO sends. `performActions` stays for `browser.action()`.
 * - `browser.swipe()`, and with it `scrollIntoView()`, is one
 *   `device.io.swipe`, see `swipe`.
 * - `browser.saveScreenshot(filepath, options)` is the one of WebdriverIO,
 *   with the option `stillScreenshots`, which wins over the setting, and
 *   the options of `device.screenshot` for the image (`format`, `quality`,
 *   `scale`, `maxSize`, `clip`), see `parseScreenshotOptions`. WebdriverIO
 *   takes no options without BiDi, and neither does Appium, so the driver
 *   saves an image that is not a plain PNG itself, see `saveImage`
 *   (decided on 2026-12-31). `fullPage` fails: it is for browsers.
 */
export function getBrowserApiCommands (session: Session): Record<string, BrowserApiCommand> {
    /**
     * through `wrapCommand`, as the commands of the session: it takes the
     * timeout that `browser.setTimeout()` set, fails once the session has
     * ended, and logs the command
     */
    const swipeCommand = wrapCommand(session, 'swipe', swipe)
    const keysCommand = wrapCommand(session, 'keys', function (this: Client, session: Session, value: unknown) {
        return keys(session, value, this)
    })

    return {
        async swipe (_original, options?: SwipeOptions) {
            /**
             * found before the swipe has its turn, see `findFirst`. Not
             * with `from` and `to`, which win over the element: such a
             * swipe does not need it, so it does not wait for it either
             */
            const needsElement = !(options?.from && options?.to)
            const scrollableElement = needsElement ? await options?.scrollableElement : undefined
            if (scrollableElement) {
                await findFirst(scrollableElement)
                return swipeCommand.call(this, { ...options, scrollableElement })
            }
            return swipeCommand.call(this, options)
        },
        keys (_original, value?: unknown) {
            return keysCommand.call(this, value)
        },
        async saveScreenshot (original, filepath: never, options?: never) {
            const run = parseScreenshotOptions(filepath, options)
            return withScreenshotOptions(session, run, () => run.image
                ? saveImage(filepath, () => (this as unknown as { takeScreenshot: () => Promise<string> }).takeScreenshot())
                : (original as Original).call(this, filepath))
        }
    }
}

export function addApiCommands<T> (client: T, session: Session): T {
    for (const [name, command] of Object.entries(getApiCommands(session))) {
        (client as CommandClient).overwriteCommand(name, command, { attachToElement: true })
    }
    /**
     * Only where WebdriverIO gave the client the command: a client of the
     * `webdriver` package has no `swipe()`, and `overwriteCommand` fails for
     * a command of the browser that is not there.
     */
    for (const [name, command] of Object.entries(getBrowserApiCommands(session))) {
        if (typeof (client as Record<string, unknown>)[name] === 'function') {
            (client as CommandClient).overwriteCommand(name, command, { attachToElement: false })
        }
    }
    return client
}

/**
 * Find an element that WebdriverIO did not look for yet, before the command
 * of the driver that needs it has its turn, see `runAlone`. An element of
 * `$(selector)` is looked for when it is first awaited, in the async context
 * of the test that made it: inside the command that runs, that look would
 * wait for its turn behind that command, and the session would hang.
 */
async function findFirst (element: { elementId?: string, waitForExist: () => Promise<unknown> }) {
    if (!element.elementId) {
        await element.waitForExist()
    }
}
