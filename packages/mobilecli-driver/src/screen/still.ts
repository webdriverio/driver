import { getScreenshotOptions } from '../commands/saveScreenshot.js'
import { ANDROID } from '../constants.js'
import { type TreeNode } from '../tree.js'
import type { Session } from '../types.js'
import { sleep, dumpUI } from './look.js'

/**
 * The wait until the screen stands still, and the picture of it.
 */

/**
 * the place and size of every element, to see whether the screen moves
 */
function getLayout (nodes: TreeNode[]): string {
    const rects: string[] = []
    const visit = ({ rect, children }: TreeNode) => {
        rects.push(`${rect.x},${rect.y},${rect.width},${rect.height}`)
        children?.forEach(visit)
    }
    nodes.forEach(visit)
    return rects.join(' ')
}

/**
 * how long `waitForStillScreen` waits at most, for a screen with an
 * animation that never stops
 */
export const STILL_SCREEN_TIMEOUT = 2000

/**
 * How long every element has to stay at its place. Two looks right after
 * each other are not enough: a carousel holds still for about 100 ms after
 * the finger lifts, and then moves on to its next card.
 */
export const STILL_SCREEN_WINDOW = 300

/**
 * Wait until the screen does not move anymore: the looks at the screen show
 * every element at the same place for `STILL_SCREEN_WINDOW` ms. On iOS
 * `device.io.swipe` returns while the content still scrolls on. The last
 * look is kept, so the find of the next command can use it.
 *
 * On Android one look is enough: `device.dump.ui` itself waits until the
 * UI was quiet for 500 ms (`waitForIdle` in `UiTreeSerializer.java` of
 * mobilecli). Without it a command that does not look at the screen, such
 * as a screenshot or a tap at a place, would come while the content still
 * moves: `device.io.swipe` returns when the finger lifts, and a carousel
 * snaps to its card after that. The look is kept for the next command.
 */
export async function waitForStillScreen (session: Session) {
    if (session.device.platform === ANDROID) {
        await dumpUI(session)
        session.lastDump!.still = true
        return
    }
    const deadline = Date.now() + STILL_SCREEN_TIMEOUT
    let layout = getLayout((await dumpUI(session)).elements)
    let stillSince = Date.now()

    while (Date.now() < deadline) {
        await sleep(session.settings.stabilityDelay)
        const next = getLayout((await dumpUI(session)).elements)
        if (next !== layout) {
            layout = next
            stillSince = Date.now()
        } else if (Date.now() - stillSince >= STILL_SCREEN_WINDOW) {
            session.lastDump!.still = true
            return
        }
    }
}

/**
 * Whether a screenshot waits until the screen holds still: the option
 * `stillScreenshots` of the command that runs now, else the setting
 */
export function isStillScreenshot (session: Session) {
    return getScreenshotOptions(session)?.stillScreenshots ?? session.settings.stillScreenshots
}

/**
 * Whether the screenshot of an element scrolls it fully into view first:
 * the option `scrollIntoViewScreenshots` of the command that runs now, else
 * the setting
 */
export function isScrollIntoViewScreenshot (session: Session) {
    return getScreenshotOptions(session)?.scrollIntoViewScreenshots ?? session.settings.scrollIntoViewScreenshots
}

/**
 * Wait until the screen holds still, see `waitForStillScreen`, unless the
 * last look already showed that and the driver did nothing on the screen
 * since: every action forgets the look, a new look (a find) replaces it.
 * So a screenshot right after `swipe()`, which waited at its end, costs
 * no look.
 */
export async function waitForStillScreenIfNeeded (session: Session) {
    if (!session.lastDump?.still) {
        await waitForStillScreen(session)
    }
}

/**
 * A screenshot of the screen as a PNG (`device.screenshot`), base64 without
 * the `data:image/...;base64,` that mobilecli puts in front of it, as
 * WebDriver returns it. With `clip` only that part of the screen, in points
 * on iOS and in pixels on Android, as the `rect` of an element: mobilecli
 * maps it to the pixels of the image and leaves out what is outside the
 * screen. mobilecli only takes whole numbers, so the part is rounded out to
 * whole points or pixels.
 * The options of the `saveScreenshot()` that runs now change the image:
 * `format` and `quality` make it a JPEG, `scale` and `maxSize` make it
 * smaller, and `clip` is the part of the screen when the caller has none,
 * see `parseScreenshotOptions`.
 * It does not change the screen, so the driver keeps what it saw of it.
 * Mobilewright: `screen.screenshot()`, and `locator.screenshot()` with a `clip`
 */
export async function captureScreen (session: Session, clip?: TreeNode['rect']) {
    const { clip: givenClip, ...image } = getScreenshotOptions(session)?.image ?? { format: 'png' }
    const params: Record<string, unknown> = { deviceId: session.device.id, ...image }
    clip ??= givenClip
    if (clip) {
        const left = Math.floor(clip.x)
        const top = Math.floor(clip.y)
        params.clip = {
            x: left,
            y: top,
            width: Math.ceil(clip.x + clip.width) - left,
            height: Math.ceil(clip.y + clip.height) - top
        }
    }
    const { data } = await session.rpc.call<{ data: string }>('device.screenshot', params)
    return data.slice(data.indexOf(',') + 1)
}
