import fs from 'node:fs'

/**
 * The login screen of the demo app (`com.wdiodemoapp`) on a Pixel 9
 * emulator with Android 17, as the raw dump of mobilecli gives it, and what
 * Appium (UiAutomator2) finds on it with `-android uiautomator`. Measured on
 * 2027-01-01 with a probe that ran every string with `$` and with `$$`.
 *
 * `uiautomatorScreen.json` is generated. The values that an element has by
 * default are left out of its dump: an empty text, `false`, `enabled: true`,
 * `visible: true` and the package `com.wdiodemoapp`.
 */
const PACKAGE = 'com.wdiodemoapp'

interface RawNode {
    package?: string
    children?: RawNode[]
    [key: string]: unknown
}

interface Fixture {
    hierarchy: RawNode[]
    expected: [selector: string, first: string | null, count: number, all: string[]][]
}

const fixture = JSON.parse(fs.readFileSync(new URL('./uiautomatorScreen.json', import.meta.url), 'utf8')) as Fixture

const withPackage = (node: RawNode): RawNode => ({ package: PACKAGE, ...node, ...(node.children ? { children: node.children.map(withPackage) } : {}) })

export const LOGIN_RAW = JSON.stringify({ hierarchy: fixture.hierarchy.map(withPackage) })

/**
 * Per string: the element of `$` (`null` for no such element, `'invalid'`
 * for a string that Appium does not read), the number of elements of `$$`
 * and the first six of them. An element is its class, its `text` attribute,
 * its `content-desc` and its bounds.
 */
export const LOGIN_EXPECTED = fixture.expected
