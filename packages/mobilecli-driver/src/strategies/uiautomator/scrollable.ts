import type { TreeNode } from '../../tree.js'
import { countPattern, findFirst } from './matcher.js'
import type { ScrollableCall } from './parser.js'
import { build, toPattern, toRowSelector, UiObjectNotFoundError, type UiSelector } from './selector.js'

/*
 * UiScrollable
 */

/**
 * what `UiScrollable` needs of the device
 */
export interface UiDevice {
    /**
     * the full tree of the screen as it is now
     */
    look (): Promise<TreeNode[]>
    /**
     * Swipe, and say whether the content moved (`scrollSwipe` of
     * UiAutomator, which says so from the scroll events of the list).
     * @param steps  the steps of the swipe, 5 ms each
     * @param area   the part of the list that is on the screen
     */
    swipe (from: { x: number, y: number }, to: { x: number, y: number }, steps: number, area: { x: number, y: number, width: number, height: number }): Promise<boolean>
    screen: { width: number, height: number }
    /**
     * `mMaxSearchSwipes` of `UiScrollable` is static: a
     * `setMaxSearchSwipes()` stays for the finds after it
     */
    state: { maxSearchSwipes?: number }
}

const SCROLL_STEPS = 55
const FLING_STEPS = 5
const DEFAULT_MAX_SEARCH_SWIPES = 30

/**
 * Run a `UiScrollable` statement, as `UiScrollableParser` does while it
 * reads one: every method is called, and scrolls if it is one that does.
 * @return the selector of the element that the statement stands for: the
 *         one of the last method that gives an element or the scrollable
 *         itself (a setter), else the one that was scrolled to, else the
 *         scrollable
 * @throws `no such element` if a method does not find its element
 */
export async function runScrollable (device: UiDevice, { selector: container, calls }: { selector: UiSelector, calls: ScrollableCall[] }): Promise<UiSelector> {
    let isVertical = true
    let deadZone = 0.1
    const maxSearchSwipes = () => device.state.maxSearchSwipes ?? DEFAULT_MAX_SEARCH_SWIPES
    const find = async (selector: UiSelector) => findFirst(await device.look(), selector)
    const exists = async (selector: UiSelector) => Boolean(await find(selector))

    const scroll = async (forward: boolean, steps: number) => {
        const node = await find(container)
        if (!node) {
            throw new UiObjectNotFoundError(`UiSelector[${JSON.stringify(container)}]`)
        }
        // the part of the element that is on the screen
        const left = Math.max(0, node.rect.x)
        const top = Math.max(0, node.rect.y)
        const right = Math.min(device.screen.width, node.rect.x + node.rect.width)
        const bottom = Math.min(device.screen.height, node.rect.y + node.rect.height)
        const centerX = Math.trunc((left + right) / 2)
        const centerY = Math.trunc((top + bottom) / 2)
        let start: { x: number, y: number }
        let end: { x: number, y: number }
        if (isVertical) {
            const margin = Math.trunc((bottom - top) * deadZone)
            start = { x: centerX, y: bottom - margin }
            end = { x: centerX, y: top + margin }
        } else {
            const margin = Math.trunc((right - left) * deadZone)
            start = { x: right - margin, y: centerY }
            end = { x: left + margin, y: centerY }
        }
        const area = { x: left, y: top, width: right - left, height: bottom - top }
        return forward ? device.swipe(start, end, steps, area) : device.swipe(end, start, steps, area)
    }
    const scrollTo = async (forward: boolean, maxSwipes: number, steps: number) => {
        for (let swipe = 0; swipe < maxSwipes; swipe++) {
            if (!await scroll(forward, steps)) {
                return true
            }
        }
        return false
    }
    const scrollIntoView = async (selector: UiSelector) => {
        const child = build(container, { child: selector })
        if (await exists(child)) {
            return true
        }
        await scrollTo(false, maxSearchSwipes(), SCROLL_STEPS)
        if (await exists(child)) {
            return true
        }
        for (let swipe = 0; swipe < maxSearchSwipes(); swipe++) {
            const scrolled = await scroll(true, SCROLL_STEPS)
            if (await exists(child)) {
                return true
            }
            if (!scrolled) {
                return false
            }
        }
        return false
    }
    /**
     * `UiCollection.getChildByText` and `getChildByDescription`: the row of
     * the list that has the text, or an element with the text below it
     */
    const getChildBy = async (pattern: UiSelector, text: string, kind: 'text' | 'description') => {
        const roots = await device.look()
        const count = countPattern(roots, toRowSelector(container, toPattern(pattern)))
        for (let nth = 0; nth < count; nth++) {
            const row = toRowSelector(container, { ...toPattern(pattern), instance: nth })
            const node = findFirst(roots, row)
            const own = kind === 'text' ? node?.text === text : Boolean(node?.label?.includes(text))
            if (own || findFirst(roots, build(row, { child: kind === 'text' ? { text } : { descriptionContains: text } }))) {
                return row
            }
        }
        throw new UiObjectNotFoundError(`for ${kind}= "${text}"`)
    }

    const LEGACY = ['scrollTextIntoView', 'scrollDescriptionIntoView', 'scrollIntoView']
    let target: UiSelector | undefined
    let last: UiSelector | undefined
    for (const { name, args, returns } of calls) {
        if (args.length > 0) {
            if (name === 'scrollTextIntoView') {
                target = { text: args[0] as string }
            } else if (name === 'scrollDescriptionIntoView') {
                target = { description: args[0] as string }
            } else {
                target = (args.find((arg) => typeof arg === 'object') as UiSelector | undefined) ?? target
            }
            // an element that is there already is not scrolled to, and is what the statement stands for
            if (LEGACY.includes(name) && target && await exists(target)) {
                last = target
                continue
            }
        }
        switch (name) {
        case 'setAsVerticalList': isVertical = true; break
        case 'setAsHorizontalList': isVertical = false; break
        case 'setMaxSearchSwipes': device.state.maxSearchSwipes = args[0] as number; break
        case 'setSwipeDeadZonePercentage': deadZone = args[0] as number; break
        case 'scrollIntoView': await scrollIntoView(args[0] as UiSelector); break
        case 'scrollTextIntoView': await scrollIntoView({ text: args[0] as string }); break
        case 'scrollDescriptionIntoView': await scrollIntoView({ description: args[0] as string }); break
        case 'scrollForward': await scroll(true, (args[0] as number | undefined) ?? SCROLL_STEPS); break
        case 'scrollBackward': await scroll(false, (args[0] as number | undefined) ?? SCROLL_STEPS); break
        case 'flingForward': await scroll(true, FLING_STEPS); break
        case 'flingBackward': await scroll(false, FLING_STEPS); break
        case 'scrollToBeginning': await scrollTo(false, args[0] as number, (args[1] as number | undefined) ?? SCROLL_STEPS); break
        case 'scrollToEnd': await scrollTo(true, args[0] as number, (args[1] as number | undefined) ?? SCROLL_STEPS); break
        case 'flingToBeginning': await scrollTo(false, args[0] as number, FLING_STEPS); break
        case 'flingToEnd': await scrollTo(true, args[0] as number, FLING_STEPS); break
        case 'getChildByInstance':
            last = toRowSelector(container, { ...toPattern(args[0] as UiSelector), instance: args[1] as number })
            break
        case 'getChildByText':
            if (args[2] !== false) {
                await scrollIntoView({ text: args[1] as string })
            }
            last = await getChildBy(args[0] as UiSelector, args[1] as string, 'text')
            break
        case 'getChildByDescription':
            if (args[2] !== false) {
                await scrollIntoView({ descriptionContains: args[1] as string })
            }
            last = await getChildBy(args[0] as UiSelector, args[1] as string, 'description')
            break
        default:
            break
        }
        if (returns === 'scrollable') {
            // a setter gives the scrollable, which Appium takes as the element of the statement
            last = container
        }
    }
    return last ?? target ?? container
}
