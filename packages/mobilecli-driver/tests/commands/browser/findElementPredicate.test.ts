import path from 'node:path'
import { describe, it, expect, vi, afterEach } from 'vitest'

import { findElement } from '../../../src/commands/browser/findElement.js'
import { findElements } from '../../../src/commands/browser/findElements.js'
import { elementClick } from '../../../src/commands/element/elementClick.js'
import { findElementFromElement } from '../../../src/commands/element/findElementFromElement.js'
import { findElementsFromElement } from '../../../src/commands/element/findElementsFromElement.js'
import { getElementAttribute } from '../../../src/commands/element/getElementAttribute.js'
import { getElementRect } from '../../../src/commands/element/getElementRect.js'
import { getElementText } from '../../../src/commands/element/getElementText.js'
import { isElementDisplayed } from '../../../src/commands/element/isElementDisplayed.js'
import { scrollIntoView } from '../../../src/commands/mobile/scrollIntoView/index.js'
import { mobileScroll } from '../../../src/commands/mobile/scrollScripts/index.js'
import { ElementRegistry } from '../../../src/elements.js'
import { LOGIN_RAW } from '../../__fixtures__/predicateScreen.js'
import { IOS_RAW } from '../../__fixtures__/rawTrees.js'
import { ANDROID_DEVICE, IOS_DEVICE, getRequests, mockServer } from '../../__fixtures__/server.js'
import { ELEMENT_KEY, NO_WAIT, createSession, findElementId, getTaps, mockScreen } from '../../__fixtures__/session.js'
import { ANDROID_TREE, IOS_TREE } from '../../__fixtures__/trees.js'

vi.mock('@wdio/logger', () => import(path.join(process.cwd(), 'tests', '__mocks__', '@wdio/logger')))

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

type Reference = Record<string, string>

const USING = '-ios predicate string'
const GENERAL = 'com.apple.settings.general'
const LIST = 'com.apple.settings.sidebar.collectionView'
const NO_SUCH_ELEMENT = expect.objectContaining({ error: 'no such element' })

const getLooks = (fetchMock: ReturnType<typeof mockServer>) => getRequests(fetchMock)
    .filter(({ method }) => method === 'device.dump.ui')
    .map(({ params }) => params.format ?? 'json')
const idOf = (reference: unknown) => (reference as Reference)[ELEMENT_KEY]
const typesOf = (session: ReturnType<typeof createSession>, references: unknown) => Promise.all(
    (references as Reference[]).map((reference) => getElementAttribute(session, idOf(reference), 'type'))
)

describe('-ios predicate string', () => {
    describe('the look at the screen', () => {
        it('finds an element in the full tree, with one look that takes only the raw tree', async () => {
            const session = createSession()
            const { fetchMock } = mockScreen(IOS_TREE, IOS_RAW)

            const element = await findElement(session, USING, 'type == "XCUIElementTypeButton" AND label == "General"')

            expect(await getElementAttribute(session, idOf(element), 'name')).toBe(GENERAL)
            expect(getLooks(fetchMock)).toEqual(['raw'])
            expect(getRequests(fetchMock)[0].params).toEqual({ deviceId: IOS_DEVICE.id, format: 'raw' })
        })

        it('takes only the raw tree in every look for an element of a predicate', async () => {
            const session = createSession()
            const { fetchMock } = mockScreen(IOS_TREE, IOS_RAW)
            const button = await findElementId(session, USING, 'name == "com.apple.settings.general"')

            await expect(getElementRect(session, button)).resolves.toEqual({ x: 16, y: 293, width: 371, height: 53 })
            await expect(getElementText(session, button)).resolves.toBe('General')

            expect(getLooks(fetchMock).every((look) => look === 'raw')).toBe(true)
        })

        it('does not take the raw tree for another selector after it', async () => {
            const session = createSession()
            const { fetchMock } = mockScreen(IOS_TREE, IOS_RAW)
            await findElementId(session, USING, 'label == "General"')
            session.lastDump = undefined
            fetchMock.mockClear()

            await findElementId(session, 'accessibility id', GENERAL)

            expect(getLooks(fetchMock)).toEqual(['json'])
        })

        it('shares a look between finds with a predicate', async () => {
            const session = createSession()
            const { fetchMock } = mockScreen(IOS_TREE, IOS_RAW)

            await findElement(session, USING, 'label == "General"')
            await findElement(session, USING, 'label == "Accessibility"')

            expect(getLooks(fetchMock)).toEqual(['raw'])
        })

        it('knows from the selector which trees a look needs', () => {
            const elements = new ElementRegistry()
            const byId = elements.register({ using: 'accessibility id', value: 'a', index: 0 })
            const byPredicate = elements.register({ using: USING, value: 'name == "a"', index: 0 })

            expect(elements.getTreeNeed(byPredicate)).toBe('full')
            expect(elements.getTreeNeed({ using: USING })).toBe('full')
            expect(elements.getTreeNeed({ using: USING, parent: byPredicate })).toBe('full')
            expect(elements.getTreeNeed({ using: 'accessibility id', parent: byPredicate })).toBe('full')
            // the element at the top is found in the UI tree
            expect(elements.getTreeNeed({ using: USING, parent: byId })).toBe('both')
        })
    })

    describe('what it finds', () => {
        it('finds an element that the UI tree does not have', async () => {
            const session = createSession()
            mockScreen(IOS_TREE, IOS_RAW)

            expect(await typesOf(session, await findElements(session, USING, 'type IN {"XCUIElementTypeWindow", "XCUIElementTypeCell"}')))
                .toEqual(['XCUIElementTypeWindow', 'XCUIElementTypeCell', 'XCUIElementTypeCell', 'XCUIElementTypeCell'])
        })

        it('finds all elements level by level from the top of the tree, each with its own id', async () => {
            const session = createSession()
            mockScreen(IOS_TREE, IOS_RAW)

            // in the page source the text in the navigation bar comes before the collection view
            const found = await findElements(session, USING, 'label == "Settings" OR name BEGINSWITH "com.apple.settings.sidebar"') as Reference[]

            expect(await typesOf(session, found)).toEqual(['XCUIElementTypeApplication', 'XCUIElementTypeCollectionView', 'XCUIElementTypeStaticText'])
            expect(new Set(found.map(idOf)).size).toBe(3)
        })

        it('takes the match that is highest in the tree for $', async () => {
            const session = createSession()
            mockScreen(IOS_TREE, IOS_RAW)

            const element = await findElement(session, USING, 'label == "General"')

            expect(await getElementAttribute(session, idOf(element), 'type')).toBe('XCUIElementTypeButton')
        })

        it('gives the same element the same id when it is found again', async () => {
            const session = createSession()
            mockScreen(IOS_TREE, IOS_RAW)

            const first = await findElementId(session, USING, 'label ENDSWITH "bility"')
            session.lastDump = undefined

            expect(await findElementId(session, USING, 'label ENDSWITH "bility"')).toBe(first)
        })

        it('returns no elements and a no such element error for a predicate that matches nothing', async () => {
            const session = createSession()
            mockScreen(IOS_TREE, IOS_RAW)

            expect(await findElements(session, USING, 'label == "Nope"')).toEqual([])
            expect(await findElement(session, USING, 'label == "Nope"')).toEqual(NO_SUCH_ELEMENT)
        })

        it('finds an element above the screen, which is not visible', async () => {
            const session = createSession()
            mockScreen(IOS_TREE, IOS_RAW)

            const wifi = await findElementId(session, USING, 'label == "Wi-Fi" AND visible == 0')

            await expect(isElementDisplayed(session, wifi)).resolves.toBe(false)
            expect(await findElements(session, USING, 'label == "Wi-Fi" AND visible == 1')).toEqual([])
        })

        it('finds on the screen of an app what Appium finds', async () => {
            const session = createSession()
            mockScreen([], LOGIN_RAW)

            const fields = await findElements(session, USING, 'type CONTAINS "TextField" AND name BEGINSWITH[c] "INPUT-"') as Reference[]

            expect(await Promise.all(fields.map((field) => getElementAttribute(session, idOf(field), 'name')))).toEqual(['input-email', 'input-password'])
            expect(await Promise.all(fields.map((field) => getElementAttribute(session, idOf(field), 'value')))).toEqual(['Email', 'Password'])
        })

        it('reads, taps and checks an element that was found with it', async () => {
            const session = createSession()
            const { fetchMock } = mockScreen(IOS_TREE, IOS_RAW)
            const text = await findElementId(session, USING, 'type == "XCUIElementTypeStaticText" AND label == "General"')

            await expect(getElementText(session, text)).resolves.toBe('General')
            await expect(isElementDisplayed(session, text)).resolves.toBe(true)
            await elementClick(session, text)

            expect(getTaps(fetchMock)).toEqual([{ deviceId: IOS_DEVICE.id, x: 81, y: 319 }])
        })

        it('does not find an element anymore that is not on the screen anymore', async () => {
            const session = createSession(undefined, NO_WAIT)
            const { screen } = mockScreen(IOS_TREE, IOS_RAW)
            const button = await findElementId(session, USING, 'label == "General"')

            screen.raw = { ...IOS_RAW, children: [] }

            await expect(getElementRect(session, button)).rejects.toThrow(
                'Element with the selector "label == "General"" (-ios predicate string): no matching element found after 0ms. ' +
                'Mobilecli leaves the on-screen keyboard and the status bar out of its UI tree.'
            )
        })
    })

    describe('a string that can not be used', () => {
        it('throws an invalid selector error that says what is wrong and where, without a look at the screen', async () => {
            const { fetchMock } = mockScreen(IOS_TREE, IOS_RAW)

            await expect(findElement(createSession(), USING, 'label = "General" AND')).rejects.toThrow(expect.objectContaining({
                name: 'invalid selector',
                message: 'The predicate string "label = "General" AND" is not valid at the end: ' +
                    'expected a comparison after AND, such as: label == "Login", found the end of the string'
            }))
            await expect(findElements(createSession(), USING, 'lable == "General"')).rejects.toThrow(expect.objectContaining({
                name: 'invalid selector',
                message: expect.stringContaining('"lable" is not an attribute of an element')
            }))
            expect(fetchMock).not.toHaveBeenCalled()
        })

        it('says which attribute is not supported, and why', async () => {
            const { fetchMock } = mockScreen(IOS_TREE, IOS_RAW)

            await expect(findElement(createSession(), USING, 'accessible == 1')).rejects.toThrow(expect.objectContaining({
                name: 'invalid selector',
                message: expect.stringContaining('the attribute "accessible" is not supported yet: mobilecli does not return it for an element')
            }))
            await expect(findElement(createSession(), USING, 'hittable == 1')).rejects.toThrow(expect.objectContaining({
                name: 'invalid selector',
                message: expect.stringContaining('the attribute "hittable" is not supported: XCUITest asks the device for it with a call for every element')
            }))
            expect(fetchMock).not.toHaveBeenCalled()
        })

        it('says what is wrong with a regular expression and a BETWEEN, without a look at the screen', async () => {
            const { fetchMock } = mockScreen(IOS_TREE, IOS_RAW)

            await expect(findElement(createSession(), USING, 'name MATCHES "("')).rejects.toThrow(expect.objectContaining({
                name: 'invalid selector',
                message: expect.stringContaining('is not valid at position 14 (""(""): the regular expression "(" of MATCHES can not be read')
            }))
            await expect(findElement(createSession(), USING, 'rect.x BETWEEN {0}')).rejects.toThrow(expect.objectContaining({
                name: 'invalid selector',
                message: expect.stringContaining('is not valid at position 16 ("{0}"): BETWEEN takes a list of two values, as in: rect.x BETWEEN {0, 100}')
            }))
            expect(fetchMock).not.toHaveBeenCalled()
        })

        it('is for iOS only, and says so on Android', async () => {
            const { fetchMock } = mockScreen(ANDROID_TREE)

            await expect(findElement(createSession(ANDROID_DEVICE), USING, 'label == "Login"')).rejects.toThrow(expect.objectContaining({
                name: 'invalid selector',
                message: 'The selector "label == "Login"" uses the strategy "-ios predicate string", which is for iOS: the device of this session runs Android. ' +
                    'Supported on Android are: accessibility id, id, class name, xpath, -android uiautomator, and a css selector that is only a class, such as "android.webkit.WebView".'
            }))
            expect(fetchMock).not.toHaveBeenCalled()
        })
    })

    describe('chained selectors', () => {
        it('finds in an element of another selector: the element itself and the elements below it', async () => {
            const session = createSession()
            const { fetchMock } = mockScreen(IOS_TREE, IOS_RAW)
            const general = await findElementId(session, 'accessibility id', GENERAL)
            session.lastDump = undefined
            fetchMock.mockClear()

            const found = await findElementsFromElement(session, general, USING, 'label == "General"') as Reference[]
            const texts = await findElementsFromElement(session, general, USING, 'type == "XCUIElementTypeStaticText"') as Reference[]

            // with Appium too, the element that is searched is found when it matches
            expect(await typesOf(session, found)).toEqual(['XCUIElementTypeButton', 'XCUIElementTypeStaticText'])
            expect(texts).toHaveLength(1)
            // one look with both trees: the element is of the UI tree, the predicate of the full tree
            expect(getLooks(fetchMock).sort()).toEqual(['json', 'raw'])
        })

        it('gives the element that is searched the index 0', async () => {
            const session = createSession()
            mockScreen(IOS_TREE, IOS_RAW)
            const list = await findElementId(session, 'accessibility id', LIST)

            // the collection view is the second child of its parent
            expect(await typesOf(session, await findElementsFromElement(session, list, USING, 'index == 1'))).toEqual(['XCUIElementTypeCell', 'XCUIElementTypeImage', 'XCUIElementTypeImage'])
            expect(await typesOf(session, await findElementsFromElement(session, list, USING, 'index == 0 AND type ENDSWITH "View"'))).toEqual(['XCUIElementTypeCollectionView'])
        })

        it('finds another selector and a predicate in an element of a predicate, with the raw tree only', async () => {
            const session = createSession()
            const { fetchMock } = mockScreen(IOS_TREE, IOS_RAW)
            const list = await findElementId(session, USING, 'type == "XCUIElementTypeCollectionView"')

            const cells = await findElementsFromElement(session, list, 'class name', 'XCUIElementTypeCell') as Reference[]
            const text = await findElementFromElement(session, idOf(cells[1]), USING, 'type == "XCUIElementTypeStaticText"')

            expect(cells).toHaveLength(3)
            await expect(getElementText(session, idOf(text))).resolves.toBe('Accessibility')
            expect(getLooks(fetchMock).every((look) => look === 'raw')).toBe(true)
        })

        it('returns no such element for a predicate that matches nothing in the element', async () => {
            const session = createSession()
            mockScreen(IOS_TREE, IOS_RAW)
            const general = await findElementId(session, 'accessibility id', GENERAL)

            expect(await findElementFromElement(session, general, USING, 'label == "Accessibility"')).toEqual(NO_SUCH_ELEMENT)
            expect(await findElementsFromElement(session, general, USING, 'label == "Accessibility"')).toEqual([])
        })

        it('says that the parent is stale when the full tree does not have it anymore', async () => {
            const session = createSession()
            const { screen } = mockScreen(IOS_TREE, IOS_RAW)
            const list = await findElementId(session, 'accessibility id', LIST)
            await findElementId(session, USING, 'type == "XCUIElementTypeWindow"')

            screen.raw = { ...IOS_RAW, children: [] }

            await expect(findElementFromElement(session, list, USING, 'type == "XCUIElementTypeButton"'))
                .rejects.toThrow(expect.objectContaining({ name: 'stale element reference' }))
        })
    })

    describe('scrolling', () => {
        it('swipes one call at a time to an element of a predicate: mobilecli does not know predicates', async () => {
            const session = createSession()
            const fetchMock = mockServer({
                'device.dump.ui': ({ format }) => (format === 'raw' ? { rawData: IOS_RAW } : { elements: IOS_TREE }),
                'device.info': () => ({ device: IOS_DEVICE }),
                'device.io.scrollUntil': () => ({ found: true, scrolls: 1, endReached: false, matches: 1 }),
                'device.io.swipe': () => undefined
            })
            const browser = { swipe: vi.fn().mockResolvedValue(undefined) }
            const wifi = await findElementId(session, USING, 'label == "Wi-Fi"')
            const element = { parent: browser, isDisplayed: vi.fn(async () => browser.swipe.mock.calls.length >= 2) }

            await scrollIntoView(session, { ...element, elementId: wifi })

            expect(getRequests(fetchMock).filter(({ method }) => method === 'device.io.scrollUntil')).toEqual([])
            expect(browser.swipe).toHaveBeenCalledTimes(2)
        })

        const frame = (x: number, y: number, width: number, height: number) => ({ X: x, Y: y, Width: width, Height: height })
        /**
         * a screen with a logo below it, which every swipe brings onto it
         * until `end` swipes were made
         */
        const mockLogo = (end = Infinity) => {
            let moves = 0
            const logoY = () => (moves > 0 ? 300 : 1374)
            return mockServer({
                'device.dump.ui': ({ format }) => (format === 'raw'
                    ? {
                        rawData: {
                            elementType: 0,
                            frame: frame(0, 0, 0, 0),
                            children: [{
                                elementType: 2,
                                label: 'app',
                                frame: frame(0, 0, 402, 874),
                                children: [{
                                    elementType: 46,
                                    identifier: 'list',
                                    frame: frame(0, 100, 402, 600),
                                    children: [{ elementType: 43, identifier: 'logo', frame: frame(76, logoY(), 250, 250) }]
                                }]
                            }]
                        }
                    }
                    : { elements: [{ type: 'Image', identifier: 'logo', name: 'logo', rect: { x: 76, y: logoY(), width: 250, height: 250 } }] }),
                'device.info': () => ({ device: IOS_DEVICE }),
                'device.io.swipe': () => {
                    moves = Math.min(moves + 1, end)
                    return { status: 'ok' }
                },
                'device.io.scrollUntil': () => ({ found: true, scrolls: 1 })
            })
        }

        it('swipes until an element of predicateString is on the screen for "mobile: scroll"', async () => {
            const session = createSession()
            const fetchMock = mockLogo()

            await expect(mobileScroll(session, { predicateString: 'type == "XCUIElementTypeImage" AND name == "logo"' })).resolves.toBeNull()

            const actions = getRequests(fetchMock).filter(({ method }) => method.startsWith('device.io.'))
            expect(actions.map(({ method }) => method)).toEqual(['device.io.swipe'])
            // the logo is below the screen: the finger moves up
            expect(actions[0].params.y2).toBeLessThan(actions[0].params.y1)
        })

        it('fails for "mobile: scroll" when the swipes did not bring an element of predicateString onto the screen', async () => {
            const session = createSession()
            mockLogo(0)

            await expect(mobileScroll(session, { predicateString: 'name == "logo"' })).rejects.toThrow(
                '"mobile: scroll" did not bring an element of the predicate string "name == "logo"" onto the screen in 10 swipes'
            )
        })
    })
})
