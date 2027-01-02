import { describe, it, expect } from 'vitest'

import { toFullTree } from '../../src/fullTree.js'
import type { TreeNode } from '../../src/tree.js'
import {
    findBySelectors, findFirst, parseSelector, parseUiAutomator, runScrollable,
    type ScrollableCall, type UiDevice, type UiSelector
} from '../../src/strategies/uiautomator/index.js'
import { usesNodeProperties } from '../../src/strategies/uiautomator/selector.js'
import { LOGIN_EXPECTED, LOGIN_RAW } from '../__fixtures__/uiautomatorScreen.js'

/**
 * The strings come from the Appium forum, Stack Overflow, the docs of
 * UiAutomator2 and the tests of its server. What they have to find on the
 * login screen of the demo app was measured with Appium (UiAutomator2) on
 * 2027-01-01: see `uiautomatorScreen.ts` and the entry in `PLAN.md`.
 */

const INVALID = expect.objectContaining({ name: 'invalid selector' })
const failure = (text: string) => {
    try {
        parseUiAutomator(text)
    } catch (error) {
        return (error as Error).message
    }
    return 'no error'
}
const selectorsOf = (text: string) => parseUiAutomator(text).map(({ selector }) => selector)

describe('parseUiAutomator', () => {
    describe('a UiSelector', () => {
        it('reads every method with a text', () => {
            expect(selectorsOf('new UiSelector().text("Cancel").className("android.widget.Button")')).toEqual([{ text: 'Cancel', className: 'android.widget.Button' }])
            expect(parseSelector('new UiSelector().textContains("a").textStartsWith("b").description("c").descriptionContains("d").descriptionStartsWith("e")'))
                .toEqual({ textContains: 'a', textStartsWith: 'b', description: 'c', descriptionContains: 'd', descriptionStartsWith: 'e' })
            expect(parseSelector('new UiSelector().resourceId("android:id/list").packageName("com.android.settings")'))
                .toEqual({ resourceId: 'android:id/list', packageName: 'com.android.settings' })
        })

        it('reads the methods with a pattern, where a dot only matches a line break in a text or a description', () => {
            expect(parseSelector('new UiSelector().textMatches("(?is).*SEND.*").descriptionMatches("Home.*")')).toEqual({
                textMatches: { regex: '(?is).*SEND.*', dotAll: true },
                descriptionMatches: { regex: 'Home.*', dotAll: true }
            })
            expect(parseSelector('new UiSelector().classNameMatches(".*").resourceIdMatches(".*id/username.*").packageNameMatches("com\\..*")')).toEqual({
                classNameMatches: { regex: '.*', dotAll: false },
                resourceIdMatches: { regex: '.*id/username.*', dotAll: false },
                packageNameMatches: { regex: 'com\\..*', dotAll: false }
            })
        })

        it('reads the methods with a number or true and false', () => {
            expect(parseSelector('new UiSelector().className("android.widget.Button").index(0).instance(1)'))
                .toEqual({ className: 'android.widget.Button', index: 0, instance: 1 })
            expect(parseSelector(
                'new UiSelector().enabled(true).focused(false).focusable(true).scrollable(false).selected(true)' +
                '.checked(false).clickable(true).checkable(false).longClickable(true)'
            )).toEqual({
                enabled: true, focused: false, focusable: true, scrollable: false, selected: true,
                checked: false, clickable: true, checkable: false, longClickable: true
            })
        })

        it('takes a class without quotes, as Appium loads the class by its name', () => {
            expect(parseSelector('new UiSelector().clickable(true).className(android.widget.TextView).index(1)'))
                .toEqual({ clickable: true, className: 'android.widget.TextView', index: 1 })
            expect(failure('new UiSelector().className(android.widget.TextView.class)')).toContain('android.widget.TextView.class class could not be found')
            expect(failure('new UiSelector().className(android.widget.TextView.class.getName())')).toContain('`UiSelector` doesn\'t have suitable method `className`')
        })

        it('takes the short forms: no "new", no constructor, and a period first', () => {
            const expected = [{ text: 'Display' }]
            expect(selectorsOf('UiSelector().text("Display")')).toEqual(expected)
            expect(selectorsOf('text("Display")')).toEqual(expected)
            expect(selectorsOf('.text("Display")')).toEqual(expected)
            expect(selectorsOf('new UiSelector()')).toEqual([{}])
        })

        it('skips spaces around periods, names and parentheses, and a last semicolon', () => {
            expect(selectorsOf('  new UiSelector() . text ( "test" ) . clickable ( false ) ')).toEqual([{ text: 'test', clickable: false }])
            expect(selectorsOf('new UiSelector().text("عربي").instance(0);')).toEqual([{ text: 'عربي', instance: 0 }])
            expect(selectorsOf('new UiSelector().text("your_text").fromParent(new UiSelector(). className("android.widget.Button"))'))
                .toEqual([{ text: 'your_text', parent: { className: 'android.widget.Button' } }])
        })

        it('keeps what is in a text: parentheses, commas, semicolons, a line break and an emoji', () => {
            expect(parseSelector('new UiSelector().text(")test(test)(")')).toEqual({ text: ')test(test)(' })
            expect(parseSelector('new UiSelector().text("a, b")')).toEqual({ text: 'a, b' })
            expect(selectorsOf('new UiSelector().text("te;st")')).toEqual([{ text: 'te;st' }])
            expect(parseSelector('new UiSelector().text("te\nst")')).toEqual({ text: 'te\nst' })
            expect(parseSelector('new UiSelector().text("🇧🇪 Belgium")')).toEqual({ text: '🇧🇪 Belgium' })
            expect(parseSelector('new UiSelector().resourceId("com.android.settings$AccessibilitySettingsActivity:id/title").instance(3)'))
                .toEqual({ resourceId: 'com.android.settings$AccessibilitySettingsActivity:id/title', instance: 3 })
        })

        it('only unescapes a quote: every other backslash stays', () => {
            expect(parseSelector('new UiSelector().text("\\"\\"tes\\t(\\"test)(")')).toEqual({ text: '""tes\\t("test)(' })
            expect(parseSelector('new UiSelector().textMatches("^(?i)(?=.*\\bsound\\b).*$")').textMatches?.regex).toBe('^(?i)(?=.*\\bsound\\b).*$')
            expect(parseSelector('new UiSelector().textMatches("\\\\d+")').textMatches?.regex).toBe('\\\\d+')
        })

        it('puts a child or parent selector at the end of the chain, and everything else on the first selector', () => {
            expect(parseSelector('new UiSelector().className("a.List").childSelector(new UiSelector().className("a.Row").clickable(true))'))
                .toEqual({ className: 'a.List', child: { className: 'a.Row', clickable: true } })
            // two calls of childSelector nest
            expect(parseSelector(
                'new UiSelector().className("a.A").index(3).instance(0).childSelector(new UiSelector().className("a.B").index(1))' +
                '.childSelector(new UiSelector().className("a.C").index(1))'
            )).toEqual({ className: 'a.A', index: 3, instance: 0, child: { className: 'a.B', index: 1, child: { className: 'a.C', index: 1 } } })
            // a method after childSelector is of the first selector
            expect(parseSelector('new UiSelector().childSelector(new UiSelector().text("Home")).text("x")')).toEqual({ text: 'x', child: { text: 'Home' } })
            expect(parseSelector('new UiSelector().text("a").instance(0).fromParent(new UiSelector().instance(0).fromParent(new UiSelector().resourceId("b").instance(0)))'))
                .toEqual({ text: 'a', instance: 0, parent: { instance: 0, parent: { resourceId: 'b', instance: 0 } } })
            // fromParent after childSelector goes below the child
            expect(parseSelector('new UiSelector().description("a").childSelector(new UiSelector().className("b.B")).fromParent(new UiSelector().className("c.C"))'))
                .toEqual({ description: 'a', child: { className: 'b.B', parent: { className: 'c.C' } } })
        })

        it('reads four selectors in each other, from the forum', () => {
            expect(selectorsOf(
                'new UiSelector().className("android.widget.ListView").childSelector(new UiSelector().className("android.widget.RelativeLayout")' +
                '.childSelector(new UiSelector().childSelector(new UiSelector().className("android.widget.TextView").textContains("DOC Test")))' +
                '.fromParent(new UiSelector().resourceId("app.package.name:id/options_overFlow")));'
            )[0]).toEqual({
                className: 'android.widget.ListView',
                child: {
                    className: 'android.widget.RelativeLayout',
                    child: { child: { className: 'android.widget.TextView', textContains: 'DOC Test', parent: { resourceId: 'app.package.name:id/options_overFlow' } } }
                }
            })
        })

        it('does not change the selector that a method is called on', () => {
            const inner = parseSelector('new UiSelector().text("a")')
            expect(parseSelector('new UiSelector().childSelector(new UiSelector().text("a")).childSelector(new UiSelector().text("b"))'))
                .toEqual({ child: { text: 'a', child: { text: 'b' } } })
            expect(inner).toEqual({ text: 'a' })
        })
    })

    describe('several statements', () => {
        it('splits on a semicolon outside a text', () => {
            expect(selectorsOf('new UiSelector().clickable(true); new UiSelector().clickable(false);')).toEqual([{ clickable: true }, { clickable: false }])
            expect(selectorsOf('  new UiSelector().text("te;st") ; new UiSelector().description("Home") ; ')).toEqual([{ text: 'te;st' }, { description: 'Home' }])
        })

        it('reads a UiScrollable next to a UiSelector', () => {
            const statements = parseUiAutomator(
                'new UiSelector().text("Radio Group");new UiScrollable(new UiSelector().resourceId("android:id/list")).scrollIntoView(new UiSelector().text("Radio Group"));'
            )
            expect(statements).toEqual([
                { selector: { text: 'Radio Group' } },
                { selector: { resourceId: 'android:id/list' }, calls: [{ name: 'scrollIntoView', args: [{ text: 'Radio Group' }], returns: 'value' }] }
            ])
        })
    })

    describe('a UiScrollable', () => {
        const callsOf = (text: string) => (parseUiAutomator(text)[0] as { calls: ScrollableCall[] }).calls.map(({ name, args }) => [name, ...args])

        it('reads the scrollable element and the methods to call on it', () => {
            expect(parseUiAutomator('new UiScrollable(new UiSelector().scrollable(true).instance(0)).scrollIntoView(new UiSelector().text("WebView").instance(0));')).toEqual([{
                selector: { scrollable: true, instance: 0 },
                calls: [{ name: 'scrollIntoView', args: [{ text: 'WebView', instance: 0 }], returns: 'value' }]
            }])
        })

        it('takes a selector without its constructor as an argument', () => {
            expect(callsOf('new UiScrollable(new UiSelector()).scrollIntoView(text("Send"))')).toEqual([['scrollIntoView', { text: 'Send' }]])
            expect(parseUiAutomator('new UiScrollable(UiSelector().scrollable(true).instance(1)).scrollIntoView(new UiSelector().textContains("ADVANCED"))')[0].selector)
                .toEqual({ scrollable: true, instance: 1 })
            expect(parseUiAutomator('UiScrollable(new UiSelector()).flingBackward()')[0].selector).toEqual({})
        })

        it('reads the setters and the methods with numbers', () => {
            expect(callsOf('new UiScrollable(new UiSelector()).setAsHorizontalList().setMaxSearchSwipes(10).scrollIntoView(new UiSelector())'))
                .toEqual([['setAsHorizontalList'], ['setMaxSearchSwipes', 10], ['scrollIntoView', {}]])
            expect(callsOf('new UiScrollable(new UiSelector()).setAsVerticalList().setSwipeDeadZonePercentage(10).flingToBeginning(5);'))
                .toEqual([['setAsVerticalList'], ['setSwipeDeadZonePercentage', 10], ['flingToBeginning', 5]])
            expect(callsOf('new UiScrollable(new UiSelector().scrollable(true)).scrollToEnd(1,5)')).toEqual([['scrollToEnd', 1, 5]])
            expect(callsOf('new UiScrollable(new UiSelector()).scrollForward(3).scrollBackward().flingForward().flingBackward().scrollToBeginning(10).flingToEnd(35)'))
                .toEqual([['scrollForward', 3], ['scrollBackward'], ['flingForward'], ['flingBackward'], ['scrollToBeginning', 10], ['flingToEnd', 35]])
        })

        it('reads the methods that give a row of a list', () => {
            expect(callsOf('new UiScrollable(new UiSelector().scrollable(true).instance(0)).getChildByText(new UiSelector().className("android.widget.TextView"),"Log off")'))
                .toEqual([['getChildByText', { className: 'android.widget.TextView' }, 'Log off']])
            expect(callsOf('new UiScrollable(new UiSelector()).getChildByText(new UiSelector().resourceId("testId"), "text", true)'))
                .toEqual([['getChildByText', { resourceId: 'testId' }, 'text', true]])
            expect(callsOf('new UiScrollable(new UiSelector()).getChildByDescription(new UiSelector().className("a.B").instance(0)," Last (Z)")'))
                .toEqual([['getChildByDescription', { className: 'a.B', instance: 0 }, ' Last (Z)']])
            expect(callsOf('new UiScrollable(new UiSelector()).getChildByInstance(new UiSelector().className("a.B"), 2)')).toEqual([['getChildByInstance', { className: 'a.B' }, 2]])
            expect(callsOf('new UiScrollable(new UiSelector().index(0)).scrollTextIntoView("te;xt")')).toEqual([['scrollTextIntoView', 'te;xt']])
            expect(callsOf('new UiScrollable(new UiSelector()).scrollDescriptionIntoView("test")')).toEqual([['scrollDescriptionIntoView', 'test']])
        })
    })

    describe('a string that can not be read', () => {
        it('fails with invalid selector', () => {
            expect(() => parseUiAutomator('new UiSelector().nope()')).toThrow(INVALID)
        })

        it('fails with the message of Appium', () => {
            expect(failure('')).toBe(
                'Could not parse expression ``: Tried to parse an empty string. Expected to see a string consisting of text to be interpreted as UiAutomator java code.'
            )
            expect(failure('new UiSelector().test("a")')).toBe('Could not parse expression `new UiSelector().test("a")`: UiSelector has no `test` method')
            expect(failure('new UiSelector().text("Login"')).toBe('Could not parse expression `new UiSelector().text("Login"`: Unclosed paren in expression')
            expect(failure('new UiSelector()text("a")')).toBe('Could not parse expression `new UiSelector()text("a")`: Expected "." at position 16')
            expect(failure('new UiSelector().text')).toBe('Could not parse expression `new UiSelector().text`: No opening parenthesis after method name at position 17')
            expect(failure('new UiSelector().("a")')).toBe('Could not parse expression `new UiSelector().("a")`: Missing method name at position 17')
            expect(failure('new UiSelector().text("a",)')).toContain('Missing argument at position')
            expect(failure('new UiSelector("a").text("a")')).toBe('Could not parse expression `new UiSelector("a").text("a")`: UiSelector has no suitable constructor with arguments ["a"]')
        })

        it('says which argument is wrong', () => {
            expect(failure('new UiSelector().text(\'Sign Out\')')).toContain('\'Sign Out\' is not a string')
            expect(failure('new UiSelector().text(Login)')).toContain('Login is not a string')
            expect(failure('new UiSelector().index("1")')).toContain('"1" is not a integer')
            expect(failure('new UiSelector().index(1.5)')).toContain('1.5 is not a integer')
            expect(failure('new UiSelector().clickable(1)')).toContain('1 is not a boolean')
            expect(failure('new UiSelector().clickable(TRUE)')).toContain('TRUE is not a boolean')
            expect(failure('new UiSelector().text("test1", 5)')).toContain('`UiSelector` doesn\'t have suitable method `text` with arguments ["test1", 5]: ')
            expect(failure('new UiSelector().text("test1", 5)')).toContain('Invalid arguments count. Actual: 2. Expected: 1.')
            expect(failure('new UiSelector().text()')).toContain('Invalid arguments count. Actual: 0. Expected: 1.')
        })

        it('fails for the mistakes of the forum', () => {
            for (const text of [
                'new UiSelector().classname("android.widget.NumberPicker").scrollable(true).instance(0)',
                'new UiSelector().class("android.widget.ImageView")',
                'new UiSelector().className("android.view.View").getinstance(1)',
                'new UiSelector().xpath("//android.widget.TextView[@text=\'a\']")',
                'new UiSelector().className("android.widget.ListView").flingToBeginning(10);',
                'new UiSelector().scrollable(true).setAsHorizontalList().instance(0)',
                'new    UiSelector().text("Login")',
                'newUiSelector().text("Login")',
                'new UISelector().text("Login")',
                'new UiSelector().classNameMatches("a").childSelector(new UISelector().text("REST URL"))',
                'new UiSelector().text("a").fromParent(new UiSelector(),resourceId("b"))',
                'new UiSelector().instance(0).className(EditText.class)',
                'new UiScrollable(newUiSelector().scrollable(true)).scrollIntoView(new UiSelector().text("India"));',
                'new UiScrollable(new UiSelector()).scrollIntoview(text("a"))',
                'new UiScrollable(new UiSelector()).scrollIntoView(text(country))',
                'new UiScrollable("new UiSelector().descriptionContains(\\"Law\\")").scrollToEnd(50)',
                'new UiScrollable()',
                'UiScrollable().flingBackward()',
                'new UiScrollable(new UiSelector()).click()',
                'new UiScrollable(new UiSelector()).getChild(new UiSelector())',
                'new UiScrollable(new UiSelector()).exists(new UiSelector())',
                'new UiScrollable(new UiSelector()).scrollToEnd()',
                'new UiScrollable(new UiSelector()).setSwipeDeadZonePercentage("a")'
            ]) {
                expect(() => parseUiAutomator(text), text).toThrow(INVALID)
            }
        })

        it('fails for a pattern that can not be read', () => {
            expect(() => parseUiAutomator('new UiSelector().textMatches("[")')).toThrow(INVALID)
            expect(() => parseUiAutomator('new UiSelector().resourceIdMatches("*.my_id")')).toThrow(INVALID)
            expect(failure('new UiSelector().textMatches("[")')).toContain('java.util.regex.PatternSyntaxException')
        })

        it('does not take the name of a field of an object as a method', () => {
            expect(() => parseUiAutomator('new UiSelector().constructor("a")')).toThrow(INVALID)
            expect(() => parseUiAutomator('new UiSelector().toString()')).toThrow(INVALID)
        })
    })
})

const LOGIN = toFullTree(LOGIN_RAW, 'android')
const BOUNDS = ({ rect }: TreeNode) => `[${rect.x},${rect.y}][${rect.x + rect.width},${rect.y + rect.height}]`
/**
 * an element as the probe wrote it down with Appium: its class, its `text`
 * attribute (the hint of an empty field), its `content-desc` and its bounds
 */
const describeNode = (node: TreeNode) => `${node.type}|${node.text || node.placeholder || ''}|${node.label ?? ''}|${BOUNDS(node)}`
const find = (text: string, multiple: boolean, context?: TreeNode) => findBySelectors(LOGIN, selectorsOf(text), multiple, context)
const one = (text: string) => find(text, false).map(describeNode)[0]
const texts = (nodes: TreeNode[]) => nodes.map((node) => node.label ?? (node.text || node.type))

describe('findBySelectors', () => {
    describe('on the login screen of the demo app, as measured with Appium', () => {
        it.each(LOGIN_EXPECTED)('%s', (selector, first, count, all) => {
            if (first === 'invalid') {
                expect(() => parseUiAutomator(selector)).toThrow(INVALID)
                return
            }
            expect(one(selector) ?? null).toBe(first)
            const found = find(selector, true).map(describeNode)
            expect(found.length).toBe(count)
            expect(found.slice(0, all.length)).toEqual(all)
        })
    })

    describe('a text', () => {
        it('matches text() as a whole and with its case, and textContains() and textStartsWith() without', () => {
            expect(texts(find('new UiSelector().text("LOGIN")', true))).toEqual(['LOGIN'])
            expect(texts(find('new UiSelector().text("login")', true))).toEqual([])
            expect(find('new UiSelector().textContains("login")', true).length).toBe(5)
            expect(find('new UiSelector().textStartsWith("log")', true).length).toBe(4)
        })

        it('matches a pattern on the whole text, with the flags of Java at its start', () => {
            expect(find('new UiSelector().textMatches("Log")', true)).toEqual([])
            expect(find('new UiSelector().textMatches("Login")', true).length).toBe(2)
            expect(find('new UiSelector().textMatches("(?i).*login.*")', true).length).toBe(5)
            expect(find('new UiSelector().textMatches("^(?i)(?=.*\\bform\\b).*$")', true).length).toBe(1)
        })

        it('matches no text at all for an element without one, and the hint of an empty field', () => {
            const all = find('new UiSelector()', true).length
            const withText = find('new UiSelector().textMatches(".*")', true)
            expect(withText.length).toBeLessThan(all)
            expect(find('new UiSelector().textContains("")', true)).toEqual(withText)
            expect(find('new UiSelector().text("")', true)).toEqual([])
            expect(find('new UiSelector().textMatches("")', true)).toEqual([])
            expect(texts(find('new UiSelector().text("Email")', true))).toEqual(['input-email'])
        })

        it('matches no description or resource id for an element without one', () => {
            expect(find('new UiSelector().descriptionContains("")', true)).toEqual(find('new UiSelector().descriptionMatches(".*")', true))
            expect(find('new UiSelector().descriptionMatches(".*")', true).length).toBeLessThan(find('new UiSelector()', true).length)
            expect(find('new UiSelector().resourceIdMatches(".*")', true).length).toBe(4)
        })
    })

    describe('index and instance', () => {
        it('takes index as the place among the children of the parent, and instance as the place among all matches', () => {
            const views = find('new UiSelector().className("android.widget.TextView")', true)
            expect(find('new UiSelector().className("android.widget.TextView").instance(3)', true)).toEqual([views[3]])
            expect(find('new UiSelector().className("android.widget.TextView").index(1)', true).length).toBe(7)
            expect(find('new UiSelector().className("android.widget.TextView").instance(200)', true)).toEqual([])
        })

        it('counts a child selector with an instance over the whole screen, not per parent', () => {
            const inScroll = find('new UiSelector().className("android.widget.ScrollView").childSelector(new UiSelector().className("android.widget.TextView").instance(2))', false)
            expect(texts(inScroll)).toEqual(['Sign up'])
        })
    })

    describe('a child and a parent selector', () => {
        it('finds a child anywhere below the element, not the element itself', () => {
            expect(texts(find('new UiSelector().description("button-LOGIN").childSelector(new UiSelector().text("LOGIN"))', true))).toEqual(['LOGIN'])
            expect(find('new UiSelector().description("button-LOGIN").childSelector(new UiSelector().description("button-LOGIN"))', true)).toEqual([])
        })

        it('finds with fromParent below the parent of the element: the element and the ones next to it', () => {
            expect(texts(find('new UiSelector().description("Home").fromParent(new UiSelector().description("Drag"))', false))).toEqual(['Drag'])
            // the parent of the tab also holds the screen, which comes first
            expect(texts(find('new UiSelector().description("Home").fromParent(new UiSelector().clickable(true))', false))).toEqual(['button-login-container'])
            expect(texts(find('new UiSelector().description("Home").fromParent(new UiSelector().className("android.widget.Button"))', false))).toEqual(['Home'])
            // the password field is not below the parent of the email field
            expect(find('new UiSelector().description("input-email").fromParent(new UiSelector().className("android.widget.EditText").instance(1))', false)).toEqual([])
        })
    })

    describe('$$', () => {
        it('gives the elements of every statement, each element once', () => {
            const clickable = find('new UiSelector().clickable(true)', true)
            const other = find('new UiSelector().clickable(false)', true)
            expect(find('new UiSelector().clickable(true); new UiSelector().clickable(false);', true)).toEqual([...clickable, ...other])
            expect(find('new UiSelector().description("Home"); new UiSelector().description("Home"); new UiSelector().description("Drag")', true).length).toBe(2)
        })

        it('gives one element for a selector with an instance', () => {
            expect(find('new UiSelector().clickable(true).instance(0)', true).length).toBe(1)
        })
    })

    describe('$', () => {
        it('takes the first statement only, also when it finds nothing', () => {
            expect(find('new UiSelector().className("not.a.class"); new UiSelector().className("android.widget.TextView")', false)).toEqual([])
            expect(find('new UiSelector().className("not.a.class"); new UiSelector().className("android.widget.TextView")', true).length).toBe(24)
        })
    })

    describe('in an element', () => {
        const screen = find('new UiSelector().description("Login-screen")', false)[0]

        it('searches below the element, not the element itself', () => {
            expect(find('new UiSelector().description("Login-screen")', true, screen)).toEqual([])
            expect(find('new UiSelector().description("Home")', true, screen)).toEqual([])
            expect(texts(find('new UiSelector().className("android.widget.EditText")', true, screen))).toEqual(['input-email', 'input-password'])
            expect(texts(find('new UiSelector().className("android.widget.TextView").instance(2)', false, screen))).toEqual(['Sign up'])
        })

        it('finds nothing in an element that is not in the tree', () => {
            expect(find('new UiSelector()', true, { type: 'a.B', rect: { x: 0, y: 0, width: 1, height: 1 } })).toEqual([])
        })
    })
})

/**
 * A list of rows in a scrollable element. Three rows fit on the screen.
 */
function createList (items: string[], { horizontal = false } = {}) {
    let offset = 0
    const swipes: { from: { x: number, y: number }, to: { x: number, y: number }, steps: number }[] = []
    let looks = 0
    const tree = (): TreeNode[] => [{
        type: 'android.widget.FrameLayout',
        text: '',
        rect: { x: 0, y: 0, width: 1000, height: 2000 },
        children: [
            {
                type: 'android.widget.ScrollView',
                text: '',
                scrollable: true,
                rect: { x: 0, y: 100, width: 1000, height: 1500 },
                children: items.slice(offset, offset + 3).map((text, index) => ({
                    type: 'android.view.ViewGroup',
                    text: '',
                    label: `row-${text}`,
                    rect: { x: 0, y: 100 + index * 500, width: 1000, height: 500 },
                    children: [{ type: 'android.widget.TextView', text, rect: { x: 0, y: 100 + index * 500, width: 500, height: 100 } }]
                }))
            },
            { type: 'android.widget.Button', text: 'Done', rect: { x: 0, y: 1700, width: 1000, height: 200 } }
        ]
    }]
    const device: UiDevice = {
        async look () {
            looks++
            return tree()
        },
        async swipe (from, to, steps) {
            swipes.push({ from, to, steps })
            const forward = horizontal ? to.x < from.x : to.y < from.y
            const next = Math.max(0, Math.min(items.length - 3, offset + (forward ? 1 : -1)))
            const scrolled = next !== offset
            offset = next
            return scrolled
        },
        screen: { width: 1000, height: 2000 },
        state: {}
    }
    return { device, swipes, getOffset: () => offset, setOffset: (value: number) => { offset = value }, getLooks: () => looks, tree }
}

const ITEMS = ['one', 'two', 'three', 'four', 'five', 'six']
const run = (device: UiDevice, text: string) => runScrollable(device, parseUiAutomator(text)[0] as { selector: UiSelector, calls: ScrollableCall[] })
const LIST = 'new UiScrollable(new UiSelector().scrollable(true))'
const NOT_FOUND = expect.objectContaining({ name: 'no such element' })

describe('runScrollable', () => {
    describe('scrollIntoView', () => {
        it('does not scroll to an element that is on the screen, and stands for that element', async () => {
            const { device, swipes } = createList(ITEMS)

            expect(await run(device, `${LIST}.scrollIntoView(new UiSelector().text("two"))`)).toEqual({ text: 'two' })
            expect(swipes).toEqual([])
        })

        it('goes to the start of the list first, then forward until the element is there', async () => {
            const { device, swipes, getOffset, setOffset } = createList(ITEMS)
            setOffset(1)

            expect(await run(device, `${LIST}.scrollIntoView(new UiSelector().text("six"))`)).toEqual({ text: 'six' })

            // two swipes back: the second one does not move the list, which is its start
            expect(swipes.map(({ from, to }) => to.y > from.y ? 'back' : 'forward')).toEqual(['back', 'back', 'forward', 'forward', 'forward'])
            expect(getOffset()).toBe(3)
        })

        it('swipes over the middle of the list, a tenth of its height from its edges, in 55 steps', async () => {
            const { device, swipes } = createList(ITEMS)

            await run(device, `${LIST}.scrollIntoView(new UiSelector().text("four"))`)

            expect(swipes[0]).toEqual({ from: { x: 500, y: 250 }, to: { x: 500, y: 1450 }, steps: 55 })
            expect(swipes[1]).toEqual({ from: { x: 500, y: 1450 }, to: { x: 500, y: 250 }, steps: 55 })
        })

        it('stops at the end of the list, and still stands for the element that is not there', async () => {
            const { device, swipes, getOffset } = createList(ITEMS)

            expect(await run(device, `${LIST}.scrollIntoView(new UiSelector().text("nope"))`)).toEqual({ text: 'nope' })

            expect(getOffset()).toBe(3)
            // one back, three that move the list and one that does not
            expect(swipes.length).toBe(5)
        })

        it('only finds the element in the scrollable element once it scrolls', async () => {
            const { device, swipes } = createList(ITEMS)

            // on the screen, so no scroll, also though it is not in the list
            expect(await run(device, `${LIST}.scrollIntoView(new UiSelector().text("Done"))`)).toEqual({ text: 'Done' })
            expect(swipes).toEqual([])
        })

        it('stops after the swipes of setMaxSearchSwipes, which stays for the next find', async () => {
            const { device, swipes, setOffset } = createList(ITEMS)

            await run(device, `${LIST}.setMaxSearchSwipes(1).scrollIntoView(new UiSelector().text("six"))`)
            expect(swipes.length).toBe(2)
            expect(device.state.maxSearchSwipes).toBe(1)

            setOffset(0)
            swipes.length = 0
            await run(device, `${LIST}.scrollIntoView(new UiSelector().text("six"))`)
            expect(swipes.length).toBe(2)
        })

        it('stands for the scrollable element after a setter, if it had to scroll', async () => {
            const { device } = createList(ITEMS)

            expect(await run(device, `${LIST}.setAsVerticalList().scrollIntoView(new UiSelector().text("six"))`)).toEqual({ scrollable: true })
            expect(await run(device, `${LIST}.setAsVerticalList().scrollIntoView(new UiSelector().text("six"))`)).toEqual({ text: 'six' })
            expect(await run(device, `${LIST}.setAsVerticalList().setMaxSearchSwipes(10)`)).toEqual({ scrollable: true })
        })

        it('scrolls to a text and to a description', async () => {
            const { device, getOffset } = createList(ITEMS)

            expect(await run(device, `${LIST}.scrollTextIntoView("five")`)).toEqual({ text: 'five' })
            expect(getOffset()).toBe(2)
            expect(await run(device, `${LIST}.scrollDescriptionIntoView("row-one")`)).toEqual({ description: 'row-one' })
            expect(getOffset()).toBe(0)
        })

        it('swipes sideways in a horizontal list', async () => {
            const { device, swipes, getOffset } = createList(ITEMS, { horizontal: true })

            await run(device, `${LIST}.setAsHorizontalList().scrollIntoView(new UiSelector().text("four"))`)

            expect(swipes[0]).toEqual({ from: { x: 100, y: 850 }, to: { x: 900, y: 850 }, steps: 55 })
            expect(swipes[1]).toEqual({ from: { x: 900, y: 850 }, to: { x: 100, y: 850 }, steps: 55 })
            expect(getOffset()).toBe(1)
        })

        it('fails with no such element without a scrollable element, once it has to scroll', async () => {
            const { device } = createList(ITEMS)

            await expect(run(device, 'new UiScrollable(new UiSelector().className("not.a.Class")).scrollIntoView(new UiSelector().text("six"))')).rejects.toThrow(NOT_FOUND)
            expect(await run(device, 'new UiScrollable(new UiSelector().className("not.a.Class")).scrollIntoView(new UiSelector().text("one"))')).toEqual({ text: 'one' })
        })
    })

    describe('the scrolls and flings', () => {
        it('scrolls one swipe, in the steps that are given, and stands for the scrollable element', async () => {
            const { device, swipes, getOffset } = createList(ITEMS)

            expect(await run(device, `${LIST}.scrollForward()`)).toEqual({ scrollable: true })
            expect(await run(device, `${LIST}.scrollForward(200)`)).toEqual({ scrollable: true })
            expect(await run(device, `${LIST}.scrollBackward()`)).toEqual({ scrollable: true })
            expect(await run(device, `${LIST}.scrollBackward(7)`)).toEqual({ scrollable: true })
            expect(await run(device, `${LIST}.flingForward()`)).toEqual({ scrollable: true })
            expect(await run(device, `${LIST}.flingBackward()`)).toEqual({ scrollable: true })

            expect(swipes.map(({ steps }) => steps)).toEqual([55, 200, 55, 7, 5, 5])
            expect(getOffset()).toBe(0)
        })

        it('scrolls to the end and the start until a swipe does not move the list, or the swipes are used up', async () => {
            const { device, swipes, getOffset } = createList(ITEMS)

            await run(device, `${LIST}.scrollToEnd(10)`)
            expect(getOffset()).toBe(3)
            expect(swipes.length).toBe(4)

            await run(device, `${LIST}.scrollToBeginning(2, 10)`)
            expect(getOffset()).toBe(1)
            expect(swipes.slice(4).map(({ steps }) => steps)).toEqual([10, 10])

            await run(device, `${LIST}.flingToEnd(1)`)
            await run(device, `${LIST}.flingToBeginning(1)`)
            expect(swipes.slice(6).map(({ steps }) => steps)).toEqual([5, 5])
        })

        it('swipes over a smaller part with setSwipeDeadZonePercentage', async () => {
            const { device, swipes } = createList(ITEMS)

            await run(device, `${LIST}.setSwipeDeadZonePercentage(0.4).scrollForward()`)

            expect(swipes[0]).toEqual({ from: { x: 500, y: 1000 }, to: { x: 500, y: 700 }, steps: 55 })
        })

        it('runs the methods in their order', async () => {
            const { device, getOffset } = createList(ITEMS)

            await run(device, `${LIST}.scrollToEnd(5).scrollBackward()`)

            expect(getOffset()).toBe(2)
        })

        it('only swipes over the part of the list that is on the screen', async () => {
            const { device, swipes } = createList(ITEMS)
            device.screen = { width: 800, height: 1100 }

            await run(device, `${LIST}.scrollForward()`)

            expect(swipes[0]).toEqual({ from: { x: 400, y: 1000 }, to: { x: 400, y: 200 }, steps: 55 })
        })

        it('fails with no such element without a scrollable element', async () => {
            const { device } = createList(ITEMS)

            await expect(run(device, 'new UiScrollable(new UiSelector().className("not.a.Class")).scrollForward()')).rejects.toThrow(NOT_FOUND)
        })
    })

    describe('the rows of a list', () => {
        const ROW = 'new UiSelector().className("android.view.ViewGroup")'
        const rowOf = async (device: UiDevice, selector: UiSelector) => findFirst(await device.look(), selector)?.label

        it('gives the row with a text, after a scroll to the text', async () => {
            const { device, getOffset } = createList(ITEMS)

            const row = await run(device, `${LIST}.getChildByText(${ROW}, "five")`)

            expect(getOffset()).toBe(2)
            expect(await rowOf(device, row)).toBe('row-five')
        })

        it('gives the row that has the text itself', async () => {
            const { device } = createList(ITEMS)

            const row = await run(device, `${LIST}.getChildByText(new UiSelector().className("android.widget.TextView"), "two")`)

            expect(findFirst(await device.look(), row)?.text).toBe('two')
        })

        it('does not scroll with false as the last argument', async () => {
            const { device, swipes } = createList(ITEMS)

            await expect(run(device, `${LIST}.getChildByText(${ROW}, "five", false)`)).rejects.toThrow(NOT_FOUND)
            expect(swipes).toEqual([])
            expect(await rowOf(device, await run(device, `${LIST}.getChildByText(${ROW}, "three", false)`))).toBe('row-three')
        })

        it('gives the row with a part of a description', async () => {
            const { device, getOffset } = createList(ITEMS)

            const row = await run(device, `${LIST}.getChildByDescription(${ROW}, "row-fi")`)

            expect(getOffset()).toBe(2)
            expect(await rowOf(device, row)).toBe('row-five')
        })

        it('gives the row at a place, without a scroll', async () => {
            const { device, swipes } = createList(ITEMS)

            expect(await rowOf(device, await run(device, `${LIST}.getChildByInstance(${ROW}, 1)`))).toBe('row-two')
            expect(await rowOf(device, await run(device, `${LIST}.getChildByInstance(${ROW}, 7)`))).toBeUndefined()
            expect(swipes).toEqual([])
        })

        it('fails with no such element for a text that no row has', async () => {
            const { device } = createList(ITEMS)

            await expect(run(device, `${LIST}.getChildByText(${ROW}, "nope")`)).rejects.toThrow(NOT_FOUND)
            await expect(run(device, `${LIST}.getChildByDescription(${ROW}, "nope")`)).rejects.toThrow(NOT_FOUND)
        })
    })
})

describe('strings that are not complete', () => {
    it.each([
        ['new UiSelector().text("a",)', 'Missing argument'],
        ['new UiSelector().resourceIdMatches(,"a")', 'Missing argument'],
        ['new UiSelector().text("a"', 'Unclosed paren in expression'],
        [';', 'No selector in the expression'],
        ['new UiSelector("a")', 'UiSelector has no suitable constructor with arguments ["a"]'],
        ['new UiScrollable()', 'UiScrollable has no suitable constructor with arguments []']
    ])('%s: %s', (selector, message) => {
        expect(() => parseUiAutomator(selector)).toThrow(expect.objectContaining({
            name: 'invalid selector',
            message: expect.stringContaining(message)
        }))
    })
})

describe('usesNodeProperties', () => {
    const below: [string, UiSelector][] = [
        ['child', { child: { focusable: true } }],
        ['parent', { parent: { scrollable: true } }],
        ['container', { container: { longClickable: true }, pattern: {} }],
        ['pattern', { container: {}, pattern: { focusable: true } }],
        ['pattern of a child', { child: { pattern: { packageName: 'com.example.app' } } }]
    ]
    it.each(below)('finds a criterion of mobilecli 1.0.33 below the %s', (_name, selector) => {
        expect(usesNodeProperties(selector)).toBe(true)
    })

    it('does not find one in a selector with other criteria only', () => {
        expect(usesNodeProperties({ text: 'Login', child: { className: 'android.widget.TextView' } })).toBe(false)
    })
})
