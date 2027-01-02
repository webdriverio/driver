import path from 'node:path'
import { describe, it, expect, vi, afterEach } from 'vitest'

import { findElement } from '../../../src/commands/browser/findElement.js'
import { findElements } from '../../../src/commands/browser/findElements.js'
import { elementClick } from '../../../src/commands/element/elementClick.js'
import { findElementFromElement } from '../../../src/commands/element/findElementFromElement.js'
import { findElementsFromElement } from '../../../src/commands/element/findElementsFromElement.js'
import { getElementAttribute } from '../../../src/commands/element/getElementAttribute.js'
import { getElementText } from '../../../src/commands/element/getElementText.js'
import { isElementDisplayed } from '../../../src/commands/element/isElementDisplayed.js'
import { mobileScrollToSelector } from '../../../src/commands/mobile/scrollScripts/index.js'
import { ElementRegistry } from '../../../src/elements.js'
import { ANDROID_RAW } from '../../__fixtures__/rawTrees.js'
import { ANDROID_DEVICE, getRequests, mockServer } from '../../__fixtures__/server.js'
import { ELEMENT_KEY, NO_WAIT, createSession, findElementId, getMethods, getTaps, mockScreen } from '../../__fixtures__/session.js'
import { ANDROID_TREE, IOS_TREE } from '../../__fixtures__/trees.js'

vi.mock('@wdio/logger', () => import(path.join(process.cwd(), 'tests', '__mocks__', '@wdio/logger')))

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

type Reference = Record<string, string>

const USING = '-android uiautomator'
const USERNAME = 'com.example.app:id/username'
const PASSWORD = 'com.example.app:id/password'
const NO_SUCH_ELEMENT = expect.objectContaining({ error: 'no such element' })

const getLooks = (fetchMock: ReturnType<typeof mockServer>) => getRequests(fetchMock)
    .filter(({ method }) => method === 'device.dump.ui')
    .map(({ params }) => params.format ?? 'json')
const idOf = (reference: unknown) => (reference as Reference)[ELEMENT_KEY]
const android = () => createSession(ANDROID_DEVICE)
const idsOf = (session: ReturnType<typeof createSession>, references: unknown) => Promise.all(
    (references as Reference[]).map((reference) => getElementAttribute(session, idOf(reference), 'resource-id'))
)

describe('-android uiautomator', () => {
    describe('a UiSelector', () => {
        it('finds an element in the full tree, with one look that takes only the raw tree', async () => {
            const session = android()
            const { fetchMock } = mockScreen(ANDROID_TREE, ANDROID_RAW)

            const element = await findElement(session, USING, 'new UiSelector().className("android.widget.EditText").instance(1)')

            expect(await getElementAttribute(session, idOf(element), 'resource-id')).toBe(PASSWORD)
            expect(getLooks(fetchMock)).toEqual(['raw'])
        })

        it('does not take the raw tree for another selector after it', async () => {
            const session = android()
            const { fetchMock } = mockScreen(ANDROID_TREE, ANDROID_RAW)
            await findElementId(session, USING, 'new UiSelector().text("Login")')
            session.lastDump = undefined
            fetchMock.mockClear()

            await findElementId(session, 'accessibility id', 'username')

            expect(getLooks(fetchMock)).toEqual(['json'])
        })

        it('finds by focusable and packageNameMatches when mobilecli sends them', async () => {
            const session = android()
            mockScreen(ANDROID_TREE, ANDROID_RAW)
            session.mobilecliVersion = '1.0.33'

            const focused = await findElement(session, USING, 'new UiSelector().focusable(true)')
            const inPackage = await findElements(session, USING, 'new UiSelector().packageNameMatches(".*example.*")') as Reference[]

            expect(await getElementAttribute(session, idOf(focused), 'resource-id')).toBe(USERNAME)
            expect(inPackage.length).toBeGreaterThan(0)
        })

        it('counts an element that the user can not see for index, and does not find it', async () => {
            const session = android()
            mockScreen(ANDROID_TREE, ANDROID_RAW)

            // the hidden view is the second child, so the first field is the third
            const field = await findElement(session, USING, 'new UiSelector().className("android.widget.EditText").index(2)')
            expect(await getElementAttribute(session, idOf(field), 'resource-id')).toBe(USERNAME)
            expect(await findElements(session, USING, 'new UiSelector().description("hidden")')).toEqual([])
            expect(await findElements(session, USING, 'new UiSelector().text("Version 1.0")')).toEqual([])
        })

        it('finds an empty field by its hint, which is its text for UiAutomator', async () => {
            const session = android()
            mockScreen(ANDROID_TREE, ANDROID_RAW)

            expect(await idsOf(session, await findElements(session, USING, 'new UiSelector().textStartsWith("user")'))).toEqual([USERNAME])
        })

        it('finds all elements in the order of the tree, each with its own id', async () => {
            const session = android()
            mockScreen(ANDROID_TREE, ANDROID_RAW)

            const fields = await findElements(session, USING, 'new UiSelector().className("android.widget.EditText")') as Reference[]

            expect(await idsOf(session, fields)).toEqual([USERNAME, PASSWORD])
            expect(new Set(fields.map(idOf)).size).toBe(2)
        })

        it('gives the same element the same id when it is found again', async () => {
            const session = android()
            mockScreen(ANDROID_TREE, ANDROID_RAW)

            const first = await findElementId(session, USING, 'new UiSelector().description("password")')
            session.lastDump = undefined

            expect(await findElementId(session, USING, 'new UiSelector().description("password")')).toBe(first)
        })

        it('takes the first statement for $, and the elements of all statements for $$', async () => {
            const session = android()
            mockScreen(ANDROID_TREE, ANDROID_RAW)
            const statements = 'new UiSelector().className("not.a.Class"); new UiSelector().description("username"); new UiSelector().clickable(true)'

            expect(await findElement(session, USING, statements)).toEqual(NO_SUCH_ELEMENT)
            expect(await idsOf(session, await findElements(session, USING, statements))).toEqual([USERNAME, PASSWORD, 'com.example.app:id/login'])
        })

        it('gives the element of $ another id than the first element of $$', async () => {
            const session = android()
            mockScreen(ANDROID_TREE, ANDROID_RAW)
            const statements = 'new UiSelector().description("password"); new UiSelector().description("username")'

            const one = idOf(await findElement(session, USING, statements))
            const all = (await findElements(session, USING, statements) as Reference[]).map(idOf)

            expect(all).not.toContain(one)
            expect(await getElementAttribute(session, one, 'resource-id')).toBe(PASSWORD)
            expect(await getElementAttribute(session, all[0], 'resource-id')).toBe(PASSWORD)
            expect(await getElementAttribute(session, all[1], 'resource-id')).toBe(USERNAME)
        })

        it('returns no elements and a no such element error for a selector that matches nothing', async () => {
            const session = android()
            mockScreen(ANDROID_TREE, ANDROID_RAW)

            expect(await findElements(session, USING, 'new UiSelector().text("Nope")')).toEqual([])
            expect(await findElement(session, USING, 'new UiSelector().text("Nope")')).toEqual(NO_SUCH_ELEMENT)
        })

        it('throws an invalid selector error with the message of Appium, without a look at the screen', async () => {
            const session = android()
            const { fetchMock } = mockScreen(ANDROID_TREE, ANDROID_RAW)

            await expect(findElement(session, USING, 'new UiSelector().text(\'Login\')')).rejects.toThrow(expect.objectContaining({
                name: 'invalid selector',
                message: expect.stringContaining('\'Login\' is not a string')
            }))
            await expect(findElements(session, USING, 'new UiSelector().classname("a")')).rejects.toThrow('UiSelector has no `classname` method')
            await expect(findElements(session, USING, '')).rejects.toThrow('Tried to parse an empty string')
            expect(fetchMock).not.toHaveBeenCalled()
        })

        it('is not supported on iOS', async () => {
            const { fetchMock } = mockScreen(IOS_TREE)

            await expect(findElement(createSession(), USING, 'new UiSelector().text("Login")')).rejects.toThrow(expect.objectContaining({
                name: 'invalid selector',
                message: 'The selector "new UiSelector().text("Login")" uses the strategy "-android uiautomator", which @wdio/mobilecli-driver does not support. ' +
                    'Supported are: accessibility id, id, class name, xpath, and a css selector that is only a class, such as "android.webkit.WebView".'
            }))
            expect(fetchMock).not.toHaveBeenCalled()
        })

        it('reads, taps and checks an element that was found with it', async () => {
            const session = android()
            const { fetchMock } = mockScreen(ANDROID_TREE, ANDROID_RAW)
            const button = await findElementId(session, USING, 'new UiSelector().description("login").childSelector(new UiSelector().className("android.widget.TextView"))')

            expect(await getElementText(session, button)).toBe('Log in')
            expect(await isElementDisplayed(session, button)).toBe(true)
            await elementClick(session, button)

            expect(getTaps(fetchMock)).toEqual([expect.objectContaining({ x: 540, y: 832 })])
        })

        it('says which selector it was when the element is gone', async () => {
            const session = createSession(ANDROID_DEVICE, NO_WAIT)
            const { screen } = mockScreen(ANDROID_TREE, ANDROID_RAW)
            const title = await findElementId(session, USING, 'new UiSelector().text("Login")')
            screen.raw = JSON.stringify({ hierarchy: [] })
            session.lastDump = undefined
            session.elements.forgetObservations()

            await expect(getElementText(session, title)).rejects.toThrow('Element with the selector "new UiSelector().text("Login")" (-android uiautomator)')
        })

        it('needs only the full tree, and both trees in an element of another selector', () => {
            const elements = new ElementRegistry()
            const parent = elements.register({ using: 'accessibility id', value: 'login', index: 0 })

            expect(elements.getTreeNeed({ using: USING })).toBe('full')
            expect(elements.getTreeNeed({ using: USING, parent })).toBe('both')
            expect(elements.getTreeNeed({ using: 'class name', parent: elements.register({ using: USING, value: 'new UiSelector()', index: 0 }) })).toBe('full')
        })
    })

    describe('in an element', () => {
        it('searches below an element of another selector, with both trees', async () => {
            const session = android()
            const { fetchMock } = mockScreen(ANDROID_TREE, ANDROID_RAW)
            const button = await findElementId(session, 'accessibility id', 'login')
            session.lastDump = undefined
            fetchMock.mockClear()

            const text = await findElementFromElement(session, button, USING, 'new UiSelector().className("android.widget.TextView")')

            expect(await getElementText(session, idOf(text))).toBe('Log in')
            expect(getLooks(fetchMock)).toEqual(['json', 'raw'])
        })

        it('does not find the element itself, or an element outside it', async () => {
            const session = android()
            mockScreen(ANDROID_TREE, ANDROID_RAW)
            const button = await findElementId(session, USING, 'new UiSelector().description("login")')

            expect(await findElementsFromElement(session, button, USING, 'new UiSelector().description("login")')).toEqual([])
            expect(await findElementsFromElement(session, button, USING, 'new UiSelector().description("username")')).toEqual([])
            expect(await findElementFromElement(session, button, USING, 'new UiSelector().description("username")')).toEqual(NO_SUCH_ELEMENT)
            expect(await findElementsFromElement(session, button, USING, 'new UiSelector()')).toHaveLength(1)
        })

        it('says that the parent is stale when it is not on the screen anymore', async () => {
            const session = android()
            const { screen } = mockScreen(ANDROID_TREE, ANDROID_RAW)
            const button = await findElementId(session, USING, 'new UiSelector().description("login")')
            screen.raw = JSON.stringify({ hierarchy: [] })
            session.lastDump = undefined

            await expect(findElementFromElement(session, button, USING, 'new UiSelector()')).rejects.toThrow(expect.objectContaining({ name: 'stale element reference' }))
        })
    })

    describe('a UiScrollable', () => {
        const ITEMS = ['one', 'two', 'three', 'four', 'five', 'six']
        const LIST = 'new UiScrollable(new UiSelector().scrollable(true))'

        /**
         * a list of which three rows fit on the screen: a gesture up or
         * down moves it one row, until its start or end
         */
        function mockList ({ onGesture }: { onGesture?: () => void } = {}) {
            let offset = 0
            let looks = 0
            const node = (type: string, [x, y, width, height]: number[], more: object = {}, children: object[] = []) => ({
                class: type, package: 'com.example.app', visible: true, enabled: true, rect: { x, y, width, height }, ...more, children
            })
            const raw = () => JSON.stringify({
                hierarchy: [node('android.widget.FrameLayout', [0, 0, 1080, 2424], {}, [
                    // a clock above the list, which changes with every look
                    node('android.widget.TextView', [0, 0, 1080, 100], { text: `look ${looks++}`, 'resource-id': 'com.example.app:id/clock' }),
                    node('android.widget.ScrollView', [0, 200, 1080, 1800], { scrollable: true, 'content-desc': 'list' }, ITEMS.slice(offset, offset + 3).map((text, index) => (
                        node('android.widget.TextView', [0, 200 + index * 600, 1080, 600], { text })
                    )))
                ])]
            })
            const fetchMock = mockServer({
                'device.dump.ui': () => ({ rawData: raw() }),
                'device.io.gesture': ({ actions }) => {
                    const [start, , end] = actions as { y: number }[]
                    offset = Math.max(0, Math.min(ITEMS.length - 3, offset + (end.y < start.y ? 1 : -1)))
                    onGesture?.()
                },
                'device.io.tap': () => undefined
            })
            const getGestures = () => getRequests(fetchMock).filter(({ method }) => method === 'device.io.gesture').map(({ params }) => params.actions as Record<string, unknown>[])
            return { fetchMock, getGestures, getOffset: () => offset }
        }

        it('scrolls during the find, and finds the element it scrolled to', async () => {
            const session = android()
            const { getGestures, getOffset } = mockList()

            const element = await findElement(session, USING, `${LIST}.scrollIntoView(new UiSelector().text("five"))`)

            expect(await getElementText(session, idOf(element))).toBe('five')
            expect(getOffset()).toBe(2)
            // one swipe back to the start of the list, which does not move it, and two forward
            expect(getGestures()).toHaveLength(3)
        })

        it('scrolls with a finger that moves for a second over the middle of the list and holds still before it lifts', async () => {
            const session = android()
            const { getGestures } = mockList()

            await findElement(session, USING, `${LIST}.scrollForward()`)

            expect(getGestures()).toEqual([[
                { type: 'pointerMove', x: 540, y: 1820, button: 0 },
                { type: 'pointerDown', button: 0 },
                { type: 'pointerMove', x: 540, y: 380, duration: 1000, button: 0 },
                { type: 'pointerMove', x: 540, y: 380, duration: 250, button: 0 },
                { type: 'pointerUp', button: 0 }
            ]])
        })

        it('moves the finger as long as the steps ask for, 5 ms each, when that is more than a second', async () => {
            const session = android()
            const { getGestures } = mockList()

            await findElement(session, USING, `${LIST}.scrollForward(300)`)

            expect(getGestures()[0][2]).toEqual({ type: 'pointerMove', x: 540, y: 380, duration: 1500, button: 0 })
        })

        it('flings with a fast finger that does not hold still', async () => {
            const session = android()
            const { getGestures } = mockList()

            await findElement(session, USING, `${LIST}.flingForward()`)

            expect(getGestures()).toEqual([[
                { type: 'pointerMove', x: 540, y: 1820, button: 0 },
                { type: 'pointerDown', button: 0 },
                { type: 'pointerMove', x: 540, y: 380, duration: 25, button: 0 },
                { type: 'pointerUp', button: 0 }
            ]])
        })

        it('does not scroll again when the element is read after the find', async () => {
            const session = android()
            const { getGestures } = mockList()
            const element = idOf(await findElement(session, USING, `${LIST}.scrollIntoView(new UiSelector().text("five"))`))
            const scrolls = getGestures().length
            session.lastDump = undefined
            session.elements.forgetObservations()

            expect(await getElementText(session, element)).toBe('five')
            expect(await isElementDisplayed(session, element)).toBe(true)

            expect(getGestures()).toHaveLength(scrolls)
        })

        it('does not scroll to an element that is on the screen', async () => {
            const session = android()
            const { getGestures, fetchMock } = mockList()

            const element = await findElement(session, USING, `${LIST}.scrollIntoView(new UiSelector().text("two"))`)

            expect(await getElementText(session, idOf(element))).toBe('two')
            expect(getGestures()).toEqual([])
            // the find shares the look that saw the element
            expect(getLooks(fetchMock)).toEqual(['raw'])
        })

        it('gives the scrollable element for a method that only scrolls, and after a setter', async () => {
            const session = android()
            mockList()

            const list = await findElement(session, USING, `${LIST}.scrollToEnd(5)`)
            expect(await getElementAttribute(session, idOf(list), 'content-desc')).toBe('list')

            const afterSetter = await findElement(session, USING, `${LIST}.setAsVerticalList().scrollIntoView(new UiSelector().text("one"))`)
            expect(await getElementAttribute(session, idOf(afterSetter), 'content-desc')).toBe('list')
        })

        it('gives the row of getChildByText', async () => {
            const session = android()
            const { getOffset } = mockList()

            const row = await findElement(session, USING, `${LIST}.getChildByText(new UiSelector().className("android.widget.TextView"), "six")`)

            expect(await getElementText(session, idOf(row))).toBe('six')
            expect(getOffset()).toBe(3)
        })

        it('keeps setMaxSearchSwipes for the next find of the session', async () => {
            const session = android()
            const { getGestures } = mockList()

            await findElement(session, USING, `${LIST}.setMaxSearchSwipes(1).scrollIntoView(new UiSelector().text("six"))`)
            expect(getGestures()).toHaveLength(2)
            expect(session.uiAutomator).toEqual({ maxSearchSwipes: 1 })
        })

        it('has no element when the scrollable element or the row is not there, for $ and for $$', async () => {
            const session = android()
            const { getGestures } = mockList()
            const missing = 'new UiScrollable(new UiSelector().className("not.a.Class")).scrollIntoView(new UiSelector().text("six"))'

            expect(await findElement(session, USING, missing)).toEqual(NO_SUCH_ELEMENT)
            expect(await findElements(session, USING, missing)).toEqual([])
            expect(await findElements(session, USING, `${LIST}.getChildByText(new UiSelector().className("android.widget.TextView"), "one", false); new UiSelector().text("one")`)).toHaveLength(1)
            expect(await findElements(session, USING, `${LIST}.getChildByText(new UiSelector().className("android.widget.TextView"), "nope", false); new UiSelector().text("one")`)).toEqual([])
            expect(getGestures()).toEqual([])
        })

        it('keeps an element what it was when the same string stands for another element later', async () => {
            const session = android()
            mockList()
            const string = `${LIST}.setAsVerticalList().scrollIntoView(new UiSelector().text("five"))`
            // the row is not on the screen: after the setter the string stands for the list
            const list = idOf(await findElement(session, USING, string))
            // now it is, and the same string stands for the row
            const row = idOf(await findElement(session, USING, string))
            const rows = await findElements(session, USING, string) as Reference[]
            session.lastDump = undefined
            session.elements.forgetObservations()

            expect(await getElementAttribute(session, list, 'content-desc')).toBe('list')
            expect(await getElementText(session, row)).toBe('five')
            expect(await getElementText(session, idOf(rows[0]))).toBe('five')
            expect(row).not.toBe(list)
        })

        it('swipes in the list after a turn of the device, with the new size of the screen', async () => {
            const session = android()
            const node = (type: string, [x, y, width, height]: number[], more: object = {}, children: object[] = []) => ({
                class: type, package: 'com.example.app', visible: true, enabled: true, rect: { x, y, width, height }, ...more, children
            })
            const fetchMock = mockServer({
                'device.dump.ui': () => ({
                    rawData: JSON.stringify({
                        hierarchy: [node('android.widget.FrameLayout', [0, 0, 2424, 1080], {}, [
                            node('android.widget.ScrollView', [1500, 0, 900, 1000], { scrollable: true })
                        ])]
                    })
                }),
                'device.info': () => ({ device: { ...ANDROID_DEVICE, screenSize: { width: 2424, height: 1080, scale: 1 } } }),
                'device.io.gesture': () => undefined
            })

            await findElement(session, USING, `${LIST}.scrollForward()`)

            const [gesture] = getRequests(fetchMock).filter(({ method }) => method === 'device.io.gesture')
            expect((gesture.params.actions as Record<string, unknown>[])[0]).toEqual({ type: 'pointerMove', x: 1950, y: 900, button: 0 })
        })

        it('stops at the end of the list, also when something else on the screen changes', async () => {
            const session = android()
            const { getGestures } = mockList()

            expect(await findElement(session, USING, `${LIST}.scrollIntoView(new UiSelector().text("not there"))`)).toEqual(NO_SUCH_ELEMENT)

            // one swipe back that does not move the list, three forward that do and one that does not
            expect(getGestures()).toHaveLength(5)
        })

        it('starts no swipe when the test is about to time out', async () => {
            vi.useFakeTimers({ toFake: ['Date'] })
            const session = android()
            session.testTimeout = 60_000
            // a swipe that takes half a minute
            const { getGestures } = mockList({ onGesture: () => vi.setSystemTime(Date.now() + 30_000) })

            await expect(findElement(session, USING, `${LIST}.scrollToEnd(10)`)).rejects.toThrow(
                `Element not found before the test timeout of 60000ms: the UiScrollable of the selector "${LIST}.scrollToEnd(10)" stopped after 2 swipes, 5000ms before the timeout`
            )
            expect(getGestures()).toHaveLength(2)
        })

        it('scrolls for every statement, also for $ that only takes the first one', async () => {
            const session = android()
            const { getOffset } = mockList()

            const element = await findElement(session, USING, `new UiSelector().description("list");${LIST}.scrollTextIntoView("six");`)

            expect(await getElementAttribute(session, idOf(element), 'content-desc')).toBe('list')
            expect(getOffset()).toBe(3)
        })

        it('throws an invalid selector error before it scrolls', async () => {
            const session = android()
            const { fetchMock } = mockList()

            await expect(findElement(session, USING, `${LIST}.scrollToEnd(5).scrollIntoview(text("six"))`)).rejects.toThrow(expect.objectContaining({ name: 'invalid selector' }))
            expect(fetchMock).not.toHaveBeenCalled()
        })
    })

    describe('more than one element that looks the same', () => {
        const node = (type: string, [x, y, width, height]: number[], more: object = {}, children: object[] = []) => ({
            class: type, package: 'com.example.app', visible: true, enabled: true, rect: { x, y, width, height }, ...more, children
        })
        const text = (value: string, y: number) => node('android.widget.TextView', [0, y, 1080, 100], { text: value })

        it('searches in the element that was found, not in one around it that looks the same', async () => {
            const session = android()
            // two layouts with the same place and no label, one in the other
            mockServer({
                'device.dump.ui': () => ({
                    rawData: JSON.stringify({
                        hierarchy: [node('android.widget.FrameLayout', [0, 0, 1080, 2424], {}, [
                            node('android.view.ViewGroup', [0, 0, 1080, 1000], {}, [
                                text('outside', 0),
                                node('android.view.ViewGroup', [0, 0, 1080, 1000], {}, [text('inside', 100)])
                            ])
                        ])]
                    })
                })
            })
            const inner = await findElementId(session, USING, 'new UiSelector().className("android.view.ViewGroup").instance(1)')

            const texts = await findElementsFromElement(session, inner, USING, 'new UiSelector().className("android.widget.TextView")') as Reference[]

            expect(await Promise.all(texts.map((reference) => getElementText(session, idOf(reference))))).toEqual(['inside'])
            expect(await findElementsFromElement(session, inner, USING, 'new UiSelector().className("android.view.ViewGroup")')).toEqual([])
            expect(await findElementsFromElement(session, inner, 'xpath', './/android.widget.TextView')).toHaveLength(1)
        })

        it('counts instance over all windows, so that $$ has the elements of each of them', async () => {
            const session = android()
            mockServer({
                'device.dump.ui': () => ({
                    rawData: JSON.stringify({
                        hierarchy: [
                            node('android.widget.FrameLayout', [0, 0, 1080, 400], {}, [text('p1', 0), text('p2', 100)]),
                            node('android.widget.FrameLayout', [0, 0, 1080, 2424], {}, [text('a1', 400), text('a2', 500), text('a3', 600)])
                        ]
                    })
                })
            })

            const texts = await findElements(session, USING, 'new UiSelector().className("android.widget.TextView")') as Reference[]
            const third = await findElement(session, USING, 'new UiSelector().className("android.widget.TextView").instance(2)')

            expect(await Promise.all(texts.map((reference) => getElementText(session, idOf(reference))))).toEqual(['p1', 'p2', 'a1', 'a2', 'a3'])
            expect(await getElementText(session, idOf(third))).toBe('a1')
        })
    })

    describe('mobile: scroll', () => {
        it('fails when the list or the row of a UiScrollable is not there', async () => {
            const session = android()
            mockScreen(ANDROID_TREE, ANDROID_RAW)

            await expect(mobileScrollToSelector(session, {
                strategy: USING,
                selector: 'new UiScrollable(new UiSelector().className("not.a.Class")).scrollIntoView(new UiSelector().text("Nope"))'
            })).rejects.toThrow(expect.objectContaining({ name: 'no such element' }))
        })

        it('takes the strategy, and fails for a string that can not be read', async () => {
            const session = android()
            mockScreen(ANDROID_TREE, ANDROID_RAW)

            await expect(mobileScrollToSelector(session, { strategy: USING, selector: 'new UiSelector().nope()' })).rejects.toThrow('UiSelector has no `nope` method')
        })
    })
})

describe('a mobilecli that leaves out the properties of mobile-next/mobilecli#679', () => {
    const LEFT_OUT = ['focusable', 'long-clickable', 'package', 'password', 'scrollable']
    const RAW = JSON.stringify(JSON.parse(ANDROID_RAW), (key, value) => (LEFT_OUT.includes(key) ? undefined : value))
    const NEEDS = /needs a mobilecli with mobile-next\/mobilecli#679/

    it('rejects a UiSelector that asks for one of them, instead of matching nothing', async () => {
        const session = android()
        mockScreen(ANDROID_TREE, RAW)

        await expect(findElement(session, USING, 'new UiSelector().scrollable(true)')).rejects.toThrow(NEEDS)
        await expect(findElement(session, USING, 'new UiSelector().packageName("com.example.app")')).rejects.toThrow(NEEDS)
    })

    it('rejects a UiScrollable that scrolls a list by one of them', async () => {
        const session = android()
        mockScreen(ANDROID_TREE, RAW)

        await expect(
            findElement(session, USING, 'new UiScrollable(new UiSelector().scrollable(true)).scrollIntoView(new UiSelector().text("Login"))')
        ).rejects.toThrow(NEEDS)
    })

    it.each([
        'new UiSelector().focusable(true)',
        'new UiSelector().longClickable(true)',
        'new UiSelector().packageNameMatches(".*example.*")',
        'new UiSelector().childSelector(new UiSelector().scrollable(true))',
        'new UiSelector().fromParent(new UiSelector().focusable(true))',
        'new UiSelector().text("Login").childSelector(new UiSelector().packageName("com.example.app"))'
    ])('rejects %s', async (value) => {
        const session = android()
        mockScreen(ANDROID_TREE, RAW)

        await expect(findElement(session, USING, value)).rejects.toThrow(NEEDS)
    })

    it.each([
        'new UiScrollable(new UiSelector().className("android.widget.FrameLayout")).scrollIntoView(new UiSelector().packageName("com.example.app"))',
        'new UiScrollable(new UiSelector().className("android.widget.FrameLayout")).getChildByText(new UiSelector().focusable(true), "Login")'
    ])('rejects a selector of a UiScrollable method before any swipe: %s', async (value) => {
        const session = android()
        const { fetchMock } = mockScreen(ANDROID_TREE, RAW)

        await expect(findElement(session, USING, value)).rejects.toThrow(NEEDS)
        expect(getMethods(fetchMock)).not.toContain('io.gesture')
    })

    it('finds by checkable, which the raw dump still has, and rejects getAttribute of scrollable', async () => {
        const session = android()
        mockScreen(ANDROID_TREE, RAW)
        session.mobilecliVersion = '1.0.33'

        const element = await findElement(session, USING, 'new UiSelector().checkable(false).className("android.widget.EditText").instance(1)')

        expect(await getElementAttribute(session, idOf(element), 'resource-id')).toBe(PASSWORD)
        await expect(getElementAttribute(session, idOf(element), 'scrollable')).rejects.toThrow(NEEDS)
    })

    it('finds an element with a selector that does not ask for them, and reads its other attributes', async () => {
        const session = android()
        mockScreen(ANDROID_TREE, RAW)

        const element = await findElement(session, USING, 'new UiSelector().text("Login")')

        expect(await getElementText(session, idOf(element))).toBe('Login')
        expect(await getElementAttribute(session, idOf(element), 'resource-id')).toBe('com.example.app:id/title')
    })

    it('rejects getAttribute of one of them', async () => {
        const session = android()
        mockScreen(ANDROID_TREE, RAW)
        const element = await findElement(session, USING, 'new UiSelector().text("Login")')
        session.mobilecliVersion = '1.0.33'

        await expect(getElementAttribute(session, idOf(element), 'scrollable')).rejects.toThrow(NEEDS)
    })

    it('rejects getAttribute of one of them on an element found by accessibility id', async () => {
        const session = android()
        mockScreen(ANDROID_TREE, RAW)
        session.mobilecliVersion = '1.0.33'

        const element = await findElement(session, 'accessibility id', 'username')

        await expect(getElementAttribute(session, idOf(element), 'focusable')).rejects.toThrow(NEEDS)
    })

    it('rejects getAttribute of one of them after a look for a UiSelector, which the look for an accessibility id replaces', async () => {
        const session = android()
        mockScreen(ANDROID_TREE, RAW)
        session.mobilecliVersion = '1.0.33'
        await findElement(session, USING, 'new UiSelector().text("Login")')
        const element = await findElement(session, 'accessibility id', 'username')

        await expect(getElementAttribute(session, idOf(element), 'scrollable')).rejects.toThrow(NEEDS)
    })

    it('reads them on an element found by accessibility id when mobilecli sends them', async () => {
        const session = android()
        mockScreen(ANDROID_TREE, ANDROID_RAW)
        session.mobilecliVersion = '1.0.33'

        const element = await findElement(session, 'accessibility id', 'username')

        expect(await getElementAttribute(session, idOf(element), 'scrollable')).toBe('false')
    })
})
