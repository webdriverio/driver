import fs from 'node:fs'

/**
 * The login screen of the demo app (`org.wdiodemoapp`) on an iPhone 18 Pro
 * simulator with iOS 27.2, as the raw dump of mobilecli gives it, and what
 * Appium (XCUITest) finds on it with `-ios predicate string`. Measured on
 * 2027-01-02 with a probe that ran every string with `$$`.
 *
 * `predicateScreen.json` is generated. The values that an element has by
 * default are left out of its dump (an empty identifier or label, `false`,
 * `enabled: true`), and a frame is `[x, y, width, height]`.
 */

interface StoredNode {
    frame: [number, number, number, number]
    children?: StoredNode[]
    [key: string]: unknown
}

type Expected = [predicate: string, count: number, first: string[]]

interface Fixture {
    raw: StoredNode
    expected: Expected[]
    forum: [...Expected, source: string][]
}

const fixture = JSON.parse(fs.readFileSync(new URL('./predicateScreen.json', import.meta.url), 'utf8')) as Fixture

const toRaw = ({ frame: [X, Y, Width, Height], children, ...fields }: StoredNode): Record<string, unknown> => ({
    identifier: '',
    label: '',
    ...fields,
    frame: { X, Y, Width, Height },
    ...(children ? { children: children.map(toRaw) } : {})
})

export const LOGIN_RAW = toRaw(fixture.raw)

export const LOGIN_SCREEN = { width: 402, height: 874 }

/**
 * Per string: the number of elements that Appium finds, and the first four
 * of them. An element is its type without `XCUIElementType`, its name and
 * its rect. Appium finds nothing for a string that it can not read.
 * - `LOGIN_EXPECTED`: strings that a generator made, to cover the language
 * - `LOGIN_FORUM`: strings from the Appium forum, Stack Overflow, GitHub
 *   issues, the docs of the XCUITest driver and the tests of
 *   WebDriverAgent, with where each one comes from
 */
export const LOGIN_EXPECTED = fixture.expected
export const LOGIN_FORUM = fixture.forum
