import { ANDROID, CLASS_NAME, CSS_SELECTOR, PLATFORM_STRATEGIES, SUPPORTED_STRATEGIES } from '../constants.js'

/**
 * The selector strategies of the driver. mobilecli has no element search
 * of its own, so the driver matches every one of them itself, in a tree of
 * the screen:
 * - `accessibility id`, `id` and `class name`: element by element in the
 *   UI tree of mobilecli, see `byAttribute.ts`
 * - `xpath`: in the full tree, see `xpath.ts`
 * - `-android uiautomator`: in the full tree, see `uiautomator/`
 * - `-ios predicate string`: in the full tree, see `predicate/`
 * - `-ios class chain`: in the full tree, see `classChain/`
 * The names of the strategies are in `constants.ts`.
 */

export type Strategy = typeof SUPPORTED_STRATEGIES[number]

export function isSupportedStrategy (using: string): using is Strategy {
    return (SUPPORTED_STRATEGIES as readonly string[]).includes(using)
}

/**
 * a css selector that is only a tag, with or without classes:
 * `android.webkit.WebView`, `button`
 */
const CSS_CLASS_SELECTOR = /^[A-Za-z_][\w-]*(\.[A-Za-z_][\w-]*)*$/

/**
 * The selector that the driver matches in the tree, or `undefined` if it
 * can not match it.
 *
 * WebdriverIO sends a class only as `class name` if it knows the start
 * (`android.widget.`, `XCUIElementType`). Any other class, such as
 * `android.webkit.WebView`, goes out as a css selector, and Appium finds it
 * as a class. The driver does what Appium does with such a css selector:
 * - UiAutomator2 (Android) takes the tag and its classes as the whole class
 *   (`android.webkit.WebView`)
 * - XCUITest (iOS) puts `XCUIElementType` before the tag (`button` is
 *   `XCUIElementTypeButton`), and does not accept classes
 *
 * Other css, such as an id (`#login`) or an attribute (`[text="Login"]`), is
 * not supported.
 */
export function toTreeSelector (using: string, value: string, platform: string): { using: Strategy, value: string } | undefined {
    if (isSupportedStrategy(using)) {
        // a strategy of the other platform is not supported
        return (PLATFORM_STRATEGIES[using] ?? platform) !== platform ? undefined : { using, value }
    }
    const css = value.trim()
    if (using !== CSS_SELECTOR || !CSS_CLASS_SELECTOR.test(css)) {
        return undefined
    }
    if (platform === ANDROID) {
        return { using: CLASS_NAME, value: css }
    }
    if (css.includes('.')) {
        return undefined
    }
    return {
        using: CLASS_NAME,
        value: /^xcuielementtype/i.test(css) ? css : `XCUIElementType${css[0].toUpperCase()}${css.slice(1)}`
    }
}
