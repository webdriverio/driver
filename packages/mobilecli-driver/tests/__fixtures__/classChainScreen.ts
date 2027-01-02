import fs from 'node:fs'

/**
 * What Appium (XCUITest, WebDriverAgent 17.7.4) finds with `-ios class
 * chain` on the login screen of the demo app (`org.wdiodemoapp`), on an
 * iPhone 18 Pro simulator with iOS 27.2. Measured on 2027-01-02 with a
 * probe that sent every chain as a find of all elements. The screen is
 * `LOGIN_RAW` of `predicateScreen.ts`.
 *
 * `classChainScreen.json` is generated. An element is its type without
 * `XCUIElementType`, its name and its rect. The first four of the elements
 * of a chain are kept, the first twelve for `CHAIN_ORDER`, `null` for one that Appium returns and then can not
 * read (the window and the app as an ancestor).
 */

type Found = [count: number, first: (string | null)[]]

interface Fixture {
    expected: [chain: string, ...Found][]
    order: [chain: string, ...Found][]
    inside: [parent: string, chain: string, ...Found][]
    forum: [chain: string, ...Found, source: string][]
    refused: [chain: string, error: string][]
}

const fixture = JSON.parse(fs.readFileSync(new URL('./classChainScreen.json', import.meta.url), 'utf8')) as Fixture

/**
 * - `CHAIN_EXPECTED`: chains that cover the language, the order of the
 *   matches and the positions, the examples of the docs of the XCUITest
 *   driver and the chains of the tests of WebDriverAgent
 * - `CHAIN_ORDER`: chains that WebDriverAgent matches in a snapshot, which
 *   start a step at elements at more than one depth, each also with the
 *   positions 1 to 10 and -1 to -3: the order of the matches
 * - `CHAIN_INSIDE`: chains in an element, which is the first element of
 *   its selector
 * - `CHAIN_FORUM`: chains from the Appium forum, Stack Overflow and GitHub,
 *   with where each one comes from
 * - `CHAIN_REFUSED`: chains that WebDriverAgent does not read, with its
 *   error. Appium answers a find with them as if nothing was found.
 */
export const CHAIN_EXPECTED = fixture.expected
export const CHAIN_ORDER = fixture.order
export const CHAIN_INSIDE = fixture.inside
export const CHAIN_FORUM = fixture.forum
export const CHAIN_REFUSED = fixture.refused
