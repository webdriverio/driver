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
import { ElementRegistry } from '../../../src/elements.js'
import { LOGIN_RAW } from '../../__fixtures__/predicateScreen.js'
import { IOS_RAW } from '../../__fixtures__/rawTrees.js'
import { ANDROID_DEVICE, IOS_DEVICE, getRequests, type mockServer } from '../../__fixtures__/server.js'
import { ELEMENT_KEY, NO_WAIT, createSession, findElementId, getTaps, mockScreen } from '../../__fixtures__/session.js'
import { ANDROID_TREE, IOS_TREE } from '../../__fixtures__/trees.js'

vi.mock('@wdio/logger', () => import(path.join(process.cwd(), 'tests', '__mocks__', '@wdio/logger')))

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

type Reference = Record<string, string>

const USING = '-ios class chain'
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

describe('-ios class chain', () => {
    describe('the look at the screen', () => {
        it('finds an element in the full tree, with one look that takes only the raw tree', async () => {
            const session = createSession()
            const { fetchMock } = mockScreen(IOS_TREE, IOS_RAW)

            const element = await findElement(session, USING, '**/XCUIElementTypeButton[`label == "General"`]')

            expect(await getElementAttribute(session, idOf(element), 'name')).toBe(GENERAL)
            expect(getLooks(fetchMock)).toEqual(['raw'])
            expect(getRequests(fetchMock)[0].params).toEqual({ deviceId: IOS_DEVICE.id, format: 'raw' })
        })

        it('takes only the raw tree in every look for an element of a chain', async () => {
            const session = createSession()
            const { fetchMock } = mockScreen(IOS_TREE, IOS_RAW)
            const button = await findElementId(session, USING, '**/*[`name == "com.apple.settings.general"`]')

            await expect(getElementRect(session, button)).resolves.toEqual({ x: 16, y: 293, width: 371, height: 53 })
            await expect(getElementText(session, button)).resolves.toBe('General')

            expect(getLooks(fetchMock).every((look) => look === 'raw')).toBe(true)
        })

        it('does not take the raw tree for another selector after it', async () => {
            const session = createSession()
            const { fetchMock } = mockScreen(IOS_TREE, IOS_RAW)
            await findElementId(session, USING, '**/XCUIElementTypeButton')
            session.lastDump = undefined
            fetchMock.mockClear()

            await findElementId(session, 'accessibility id', GENERAL)

            expect(getLooks(fetchMock)).toEqual(['json'])
        })

        it('shares a look with other chains, a predicate string and XPath', async () => {
            const session = createSession()
            const { fetchMock } = mockScreen(IOS_TREE, IOS_RAW)

            await findElement(session, USING, '**/XCUIElementTypeButton[`label == "General"`]')
            await findElement(session, USING, '**/XCUIElementTypeCell[2]')
            await findElement(session, '-ios predicate string', 'label == "Accessibility"')
            await findElement(session, 'xpath', '//XCUIElementTypeCollectionView')

            expect(getLooks(fetchMock)).toEqual(['raw'])
        })

        it('knows from the selector which trees a look needs', () => {
            const elements = new ElementRegistry()
            const byId = elements.register({ using: 'accessibility id', value: 'a', index: 0 })
            const byChain = elements.register({ using: USING, value: '**/XCUIElementTypeButton', index: 0 })

            expect(elements.getTreeNeed(byChain)).toBe('full')
            expect(elements.getTreeNeed({ using: USING })).toBe('full')
            expect(elements.getTreeNeed({ using: USING, parent: byChain })).toBe('full')
            expect(elements.getTreeNeed({ using: 'accessibility id', parent: byChain })).toBe('full')
            // the element at the top is found in the UI tree
            expect(elements.getTreeNeed({ using: USING, parent: byId })).toBe('both')
        })
    })

    describe('what it finds', () => {
        it('finds an element that the UI tree does not have', async () => {
            const session = createSession()
            mockScreen(IOS_TREE, IOS_RAW)

            expect(await typesOf(session, await findElements(session, USING, 'XCUIElementTypeWindow'))).toEqual(['XCUIElementTypeWindow'])
            expect(await typesOf(session, await findElements(session, USING, '**/XCUIElementTypeCell')))
                .toEqual(['XCUIElementTypeCell', 'XCUIElementTypeCell', 'XCUIElementTypeCell'])
        })

        it('finds all elements of a chain, each with its own id, and the first one for $', async () => {
            const session = createSession()
            mockScreen(IOS_TREE, IOS_RAW)

            const cells = await findElements(session, USING, '**/XCUIElementTypeCell') as Reference[]
            const first = await findElement(session, USING, '**/XCUIElementTypeCell')

            expect(new Set(cells.map(idOf)).size).toBe(3)
            expect(idOf(first)).toBe(idOf(cells[0]))
        })

        it('finds the element of a position, a predicate and an axis', async () => {
            const session = createSession()
            mockScreen(IOS_TREE, IOS_RAW)
            const textOf = async (chain: string) => getElementText(session, await findElementId(session, USING, chain))

            await expect(textOf('**/XCUIElementTypeCell[2]/**/XCUIElementTypeStaticText')).resolves.toBe('Accessibility')
            await expect(textOf('**/XCUIElementTypeCell[$label == "Accessibility"$]/**/XCUIElementTypeStaticText')).resolves.toBe('Accessibility')
            await expect(textOf('**/XCUIElementTypeStaticText[`label == "General"`]/^XCUIElementTypeCell/>XCUIElementTypeCell[1]/**/XCUIElementTypeStaticText')).resolves.toBe('Accessibility')
        })

        it('gives the same element the same id when it is found again', async () => {
            const session = createSession()
            mockScreen(IOS_TREE, IOS_RAW)

            const first = await findElementId(session, USING, '**/XCUIElementTypeCell[-1]')
            session.lastDump = undefined

            expect(await findElementId(session, USING, '**/XCUIElementTypeCell[-1]')).toBe(first)
        })

        it('returns no elements and a no such element error for a chain that matches nothing', async () => {
            const session = createSession()
            mockScreen(IOS_TREE, IOS_RAW)

            expect(await findElements(session, USING, '**/XCUIElementTypeButton[`label == "Nope"`]')).toEqual([])
            expect(await findElement(session, USING, '**/XCUIElementTypeButton[`label == "Nope"`]')).toEqual(NO_SUCH_ELEMENT)
        })

        it('finds on the screen of an app what Appium finds', async () => {
            const session = createSession()
            mockScreen([], LOGIN_RAW)

            const fields = await findElements(session, USING, '**/XCUIElementTypeOther[`name == "Login-screen"`]/**/*[`type CONTAINS "TextField"`]') as Reference[]

            expect(await Promise.all(fields.map((field) => getElementAttribute(session, idOf(field), 'name')))).toEqual(['input-email', 'input-password'])
            expect(await Promise.all(fields.map((field) => getElementAttribute(session, idOf(field), 'value')))).toEqual(['Email', 'Password'])
        })

        it('reads, taps and checks an element that was found with it', async () => {
            const session = createSession()
            const { fetchMock } = mockScreen(IOS_TREE, IOS_RAW)
            const text = await findElementId(session, USING, '**/XCUIElementTypeStaticText[`label == "General"`]')

            await expect(getElementText(session, text)).resolves.toBe('General')
            await expect(isElementDisplayed(session, text)).resolves.toBe(true)
            await elementClick(session, text)

            expect(getTaps(fetchMock)).toEqual([{ deviceId: IOS_DEVICE.id, x: 81, y: 319 }])
        })

        it('does not find an element anymore that is not on the screen anymore', async () => {
            const session = createSession(undefined, NO_WAIT)
            const { screen } = mockScreen(IOS_TREE, IOS_RAW)
            const button = await findElementId(session, USING, '**/XCUIElementTypeButton[`label == "General"`]')

            screen.raw = { ...IOS_RAW, children: [] }

            await expect(getElementRect(session, button)).rejects.toThrow(
                'Element with the selector "**/XCUIElementTypeButton[`label == "General"`]" (-ios class chain): no matching element found after 0ms.'
            )
        })
    })

    describe('a chain that can not be used', () => {
        it('throws an invalid selector error that says what is wrong and where, without a look at the screen', async () => {
            const { fetchMock } = mockScreen(IOS_TREE, IOS_RAW)

            await expect(findElement(createSession(), USING, '**/XCUIElementTypeButton[0]')).rejects.toThrow(expect.objectContaining({
                name: 'invalid selector',
                message: 'The class chain "**/XCUIElementTypeButton[0]" is not valid at position 25 ("[0]"): ' +
                    'the position "0" is not a whole number other than 0: the first element is [1], the last one is [-1]'
            }))
            // Appium answers a find of all elements with an empty list for such a chain
            await expect(findElements(createSession(), USING, '//XCUIElementTypeButton')).rejects.toThrow(expect.objectContaining({ name: 'invalid selector' }))
            expect(fetchMock).not.toHaveBeenCalled()
        })

        it('says which type is not one, and which attribute is not supported', async () => {
            const { fetchMock } = mockScreen(IOS_TREE, IOS_RAW)
            const session = createSession()

            await expect(findElement(session, USING, '**/XCUIElementTypebutton')).rejects.toThrow('Did you mean "XCUIElementTypeButton"?')
            await expect(findElement(session, USING, '**/XCUIElementTypeButton[`hittable == 1`]')).rejects.toThrow(expect.objectContaining({
                name: 'invalid selector',
                message: expect.stringContaining('its predicate can not be used. The predicate string "hittable == 1" is not valid at position 1 ("hittable == "...): the attribute "hittable" is not supported')
            }))
            expect(fetchMock).not.toHaveBeenCalled()
        })

        it('fails in an element too, without a look at the screen', async () => {
            const session = createSession()
            const { fetchMock } = mockScreen(IOS_TREE, IOS_RAW)
            const list = await findElementId(session, 'accessibility id', LIST)
            fetchMock.mockClear()

            await expect(findElementFromElement(session, list, USING, '**/XCUIElementTypeCell[')).rejects.toThrow(expect.objectContaining({ name: 'invalid selector' }))
            await expect(findElementsFromElement(session, list, USING, '')).rejects.toThrow('it is empty')
            expect(fetchMock).not.toHaveBeenCalled()
        })

        it('is for iOS only, and says so on Android', async () => {
            const { fetchMock } = mockScreen(ANDROID_TREE)

            await expect(findElement(createSession(ANDROID_DEVICE), USING, '**/XCUIElementTypeButton')).rejects.toThrow(expect.objectContaining({
                name: 'invalid selector',
                message: 'The selector "**/XCUIElementTypeButton" uses the strategy "-ios class chain", which is for iOS: the device of this session runs Android. ' +
                    'Supported on Android are: accessibility id, id, class name, xpath, -android uiautomator, and a css selector that is only a class, such as "android.webkit.WebView".'
            }))
            expect(fetchMock).not.toHaveBeenCalled()
        })
    })

    describe('chained selectors', () => {
        it('finds in an element of another selector: the elements below it, not the element itself', async () => {
            const session = createSession()
            const { fetchMock } = mockScreen(IOS_TREE, IOS_RAW)
            const general = await findElementId(session, 'accessibility id', GENERAL)
            session.lastDump = undefined
            fetchMock.mockClear()

            const found = await findElementsFromElement(session, general, USING, '**/*[`label == "General"`]') as Reference[]

            // with a predicate string the button itself is a match too
            expect(await typesOf(session, found)).toEqual(['XCUIElementTypeStaticText'])
            // one look with both trees: the element is of the UI tree, the chain of the full tree
            expect(getLooks(fetchMock).sort()).toEqual(['json', 'raw'])
        })

        it('finds the children of the element with a step without "**/"', async () => {
            const session = createSession()
            mockScreen(IOS_TREE, IOS_RAW)
            const list = await findElementId(session, 'accessibility id', LIST)

            expect(await typesOf(session, await findElementsFromElement(session, list, USING, '*')))
                .toEqual(['XCUIElementTypeCell', 'XCUIElementTypeCell', 'XCUIElementTypeCell'])
            expect(await findElementsFromElement(session, list, USING, 'XCUIElementTypeStaticText')).toEqual([])
        })

        it('leaves the element with an axis', async () => {
            const session = createSession()
            mockScreen(IOS_TREE, IOS_RAW)
            const general = await findElementId(session, 'accessibility id', GENERAL)

            expect(await typesOf(session, await findElementsFromElement(session, general, USING, '^XCUIElementTypeCell'))).toEqual(['XCUIElementTypeCell'])
            expect(await typesOf(session, await findElementsFromElement(session, general, USING, '^XCUIElementTypeCollectionView/XCUIElementTypeCell')))
                .toEqual(['XCUIElementTypeCell', 'XCUIElementTypeCell', 'XCUIElementTypeCell'])
        })

        it('finds another selector and a chain in an element of a chain, with the raw tree only', async () => {
            const session = createSession()
            const { fetchMock } = mockScreen(IOS_TREE, IOS_RAW)
            const list = await findElementId(session, USING, '**/XCUIElementTypeCollectionView')

            const cells = await findElementsFromElement(session, list, 'class name', 'XCUIElementTypeCell') as Reference[]
            const text = await findElementFromElement(session, idOf(cells[1]), USING, '**/XCUIElementTypeStaticText')

            expect(cells).toHaveLength(3)
            await expect(getElementText(session, idOf(text))).resolves.toBe('Accessibility')
            expect(getLooks(fetchMock).every((look) => look === 'raw')).toBe(true)
        })

        it('returns no such element for a chain that matches nothing in the element', async () => {
            const session = createSession()
            mockScreen(IOS_TREE, IOS_RAW)
            const general = await findElementId(session, 'accessibility id', GENERAL)

            expect(await findElementFromElement(session, general, USING, '**/*[`label == "Accessibility"`]')).toEqual(NO_SUCH_ELEMENT)
            expect(await findElementsFromElement(session, general, USING, '**/*[`label == "Accessibility"`]')).toEqual([])
        })

        it('says that the parent is stale when the full tree does not have it anymore', async () => {
            const session = createSession()
            const { screen } = mockScreen(IOS_TREE, IOS_RAW)
            const list = await findElementId(session, 'accessibility id', LIST)
            await findElementId(session, USING, 'XCUIElementTypeWindow')

            screen.raw = { ...IOS_RAW, children: [] }

            await expect(findElementFromElement(session, list, USING, '**/XCUIElementTypeButton'))
                .rejects.toThrow(expect.objectContaining({ name: 'stale element reference' }))
        })
    })
})
