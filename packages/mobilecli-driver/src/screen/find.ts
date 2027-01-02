import { ELEMENT_KEY } from 'webdriver'

import { ANDROID, ANDROID_UIAUTOMATOR, IOS_CLASS_CHAIN, IOS_PREDICATE_STRING, PACKAGE_NAME, PLATFORM_NAMES, PLATFORM_STRATEGIES, SUPPORTED_STRATEGIES } from '../constants.js'
import { ElementError, type ElementSearch } from '../elements.js'
import { toTreeSelector } from '../strategies/index.js'
import { type TreeNode } from '../tree.js'
import { parseClassChain } from '../strategies/classChain/index.js'
import { parsePredicate } from '../strategies/predicate/index.js'
import type { UiSelector } from '../strategies/uiautomator/index.js'
import { resolveUiAutomator } from '../strategies/uiautomator/device.js'
import type { Session } from '../types.js'
import { dumpUI, hasTrees } from './look.js'

/**
 * The find of `$` and `$$`: the elements of a selector on the screen.
 */

/**
 * Find elements on the screen and give them an id. It does not wait:
 * WebdriverIO waits for an element that a command needs.
 *
 * Finds share a look at the screen. A test often finds several elements in
 * a row to read from them (`expect($(a)).toHaveText()`, then `$(b)`, ...),
 * and every look takes 100 to 250 ms. A find uses the last look if
 * - it is less than `screenFreshTime` ms old and the driver did nothing on
 *   the screen since,
 * - the selector matches in it: an element that is not there may have come
 *   since, and a wait for an element needs a new look every time,
 * - and this selector was searched in it less than `maxSearchesPerScreen`
 *   times. WebdriverIO searches a second time right after its wait found
 *   the element. More often is a wait until the element is gone, which
 *   needs a new look every time.
 *
 * With `parentId` it is a chained selector (`$(a).$(b)`): the selector is
 * only matched in that element and the elements below it, see
 * `getSearchRoots`. It shares the look in
 * the same way, when the parent is in that look too.
 * @return the element references, in the order of the UI tree
 * @throws `invalid selector` for a selector that the driver does not
 *         support. With `parentId`: `no such element` if that id is not of
 *         this session, and `stale element reference` if the parent is not
 *         on the screen anymore, so that WebdriverIO finds it again
 */
export async function findElementReferences (session: Session, requestedUsing: string, requestedValue: string, parentId?: string, multiple = true) {
    const selector = toTreeSelector(requestedUsing, requestedValue, session.device.platform)
    if (!selector) {
        // `-android uiautomator` is of Android only, `-ios predicate string` and `-ios class chain` of iOS
        const { platform } = session.device
        const strategies = SUPPORTED_STRATEGIES.filter((strategy) => (PLATFORM_STRATEGIES[strategy] ?? platform) === platform)
        const other = PLATFORM_STRATEGIES[requestedUsing]
        const error = new Error(
            `The selector "${requestedValue}" uses the strategy "${requestedUsing}", which ` +
            (other
                ? `is for ${PLATFORM_NAMES[other]}: the device of this session runs ${PLATFORM_NAMES[platform] ?? platform}. `
                : `${PACKAGE_NAME} does not support. `) +
            `Supported ${other ? `on ${PLATFORM_NAMES[platform] ?? platform} ` : ''}are: ${strategies.join(', ')}, and a css selector that is only a class, such as "${platform === ANDROID ? 'android.webkit.WebView' : 'XCUIElementTypeButton'}".`
        )
        error.name = 'invalid selector'
        throw error
    }

    const { using, value } = selector
    const first = using === ANDROID_UIAUTOMATOR && !multiple
    let selectors: UiSelector[] | undefined
    if (using === ANDROID_UIAUTOMATOR) {
        // a `UiScrollable` scrolls here, before the look that finds the element
        selectors = await resolveUiAutomator(session, value)
        if (!selectors) {
            return []
        }
    }
    if (using === IOS_PREDICATE_STRING) {
        // a string that can not be read fails here, before the look at the screen
        parsePredicate(value)
    }
    if (using === IOS_CLASS_CHAIN) {
        // as a predicate string: a chain that can not be read fails before the look at the screen
        parseClassChain(value)
    }
    if (parentId !== undefined) {
        // an id that is not of this session fails before the search is remembered
        session.elements.getQuery(parentId)
    }
    session.elements.rememberSearch(using, value, parentId)
    const key = JSON.stringify([using, value, parentId ?? null, first, selectors ?? null])
    const { screenFreshTime, maxSearchesPerScreen, stabilityWindow } = session.settings
    let dump = session.lastDump
    const search: ElementSearch = { using, value, ...(parentId ? { parent: parentId } : {}), ...(first ? { first } : {}), ...(selectors ? { selectors } : {}) }
    // a look for another selector may not have the tree of this one
    const need = session.elements.getTreeNeed(search)
    const usable = dump && Date.now() - dump.at < screenFreshTime && (dump.served.get(key) || 0) < maxSearchesPerScreen &&
        hasTrees(dump, need)
    let nodes = usable ? findNodesIn(session, dump!.tree, search, true) : []
    if (nodes.length === 0) {
        await dumpUI(session, need)
        dump = session.lastDump!
        nodes = findNodesIn(session, dump.tree, search)
    }
    dump!.served.set(key, (dump!.served.get(key) || 0) + 1)

    return nodes.map((node, index) => {
        const elementId = session.elements.register({ ...search, index })
        session.elements.observe(elementId, node, stabilityWindow, dump!.at)
        return { [ELEMENT_KEY]: elementId }
    })
}

/**
 * The elements of a tree that a selector matches, in and below the parent
 * of a chained selector if there is one.
 * @param lenient  a parent that is not in the tree gives no elements, for
 *                 an older look: the parent may have come since
 * @throws `stale element reference` if the parent is not in the tree,
 *         unless `lenient`
 */
function findNodesIn (session: Session, tree: TreeNode[], search: ElementSearch, lenient = false) {
    try {
        return session.elements.find(search, tree, session.device.platform)
    } catch (error) {
        if (lenient && error instanceof ElementError && error.name === 'stale element reference') {
            return []
        }
        throw error
    }
}
