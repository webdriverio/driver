import { describe, it, expect } from 'vitest'

import { toFullTree } from '../../src/fullTree.js'
import { findByPredicate, parsePredicate, type Predicate } from '../../src/strategies/predicate/index.js'
import type { Expression } from '../../src/strategies/predicate/parser.js'
import type { TreeNode } from '../../src/tree.js'
import { LOGIN_EXPECTED, LOGIN_FORUM, LOGIN_RAW, LOGIN_SCREEN } from '../__fixtures__/predicateScreen.js'

/**
 * What a predicate string has to find on the login screen of the demo app
 * was measured with Appium (XCUITest) on 2027-01-02: see
 * `predicateScreen.ts` and the entry in `PLAN.md`.
 */

const full = toFullTree(LOGIN_RAW, 'ios')
const describeNode = (node: TreeNode) => `${node.type}|${node.name ?? ''}|${node.rect.x},${node.rect.y},${node.rect.width},${node.rect.height}`
const find = (text: string, context?: TreeNode) => findByPredicate(full, text, context, LOGIN_SCREEN)
const names = (text: string, context?: TreeNode) => find(text, context).map((node) => node.name ?? node.type)
const count = (text: string) => find(text).length
const failure = (text: string) => {
    try {
        parsePredicate(text)
    } catch (error) {
        expect((error as Error).name).toBe('invalid selector')
        return (error as Error).message
    }
    return 'no error'
}
const reason = (text: string) => failure(text).replace(/^The predicate string ".*" is not valid/s, '')

/**
 * Appium does not read an attribute that is inside a sum, a function or a
 * list (`rect.x + 10 > 50`, `lowercase(name) == "login"`): WebDriverAgent
 * only gives the attributes on the two sides of a comparison their name.
 * The driver reads them everywhere.
 */
function readsMoreThanAppium (predicate: Predicate): boolean {
    const nested = (expression: Expression, inside: boolean): boolean => {
        switch (expression.kind) {
        case 'attribute': return inside
        case 'list': return expression.items.some((item) => nested(item, true))
        case 'function': return expression.args.some((item) => nested(item, true))
        case 'sum': return nested(expression.left, true) || nested(expression.right, true)
        default: return false
        }
    }
    switch (predicate.kind) {
    case 'and': case 'or': return predicate.items.some(readsMoreThanAppium)
    case 'not': return readsMoreThanAppium(predicate.item)
    case 'comparison': return nested(predicate.left, false) || nested(predicate.right, false)
    default: return false
    }
}

/**
 * what the driver does not read and Appium does, each with a clear error
 */
const NOT_READ = [
    /is not supported yet: mobilecli does not return it/,
    /is not supported: /,
    / is for a list, and an attribute of an element is one value/,
    / can not be read: after /,
    /"rect" is the place and the size of an element/,
    /SELF is the element itself/,
    /the function ".*" is not supported/,
    /is not an operator/
]

describe('findByPredicate', () => {
    describe('next to Appium', () => {
        const check = ([text, expectedCount, first]: [string, number, string[], ...unknown[]]) => {
            let found: TreeNode[]
            try {
                found = find(text)
            } catch (error) {
                const { name, message } = error as Error
                expect(name, text).toBe('invalid selector')
                // a string that Appium finds elements for is only refused for what the driver does not read
                if (expectedCount > 0) {
                    expect(NOT_READ.some((pattern) => pattern.test(message)), `${text}: ${message}`).toBe(true)
                }
                return 'refused'
            }
            if (expectedCount === 0 && found.length > 0 && readsMoreThanAppium(parsePredicate(text))) {
                return 'more'
            }
            expect(found.length, text).toBe(expectedCount)
            expect(found.slice(0, 4).map(describeNode), text).toEqual(first)
            return found.length > 0 ? 'found' : 'nothing'
        }

        it('finds the elements that Appium finds for the strings of the forum, the docs and the tests of WebDriverAgent', () => {
            const results = LOGIN_FORUM.map(check)

            expect(LOGIN_FORUM.length).toBe(183)
            expect(results.filter((result) => result === 'found').length).toBeGreaterThan(15)
            expect(results.filter((result) => result === 'more')).toEqual([])
        })

        it('finds the elements that Appium finds for strings that cover the language', () => {
            const results = LOGIN_EXPECTED.map(check)

            expect(LOGIN_EXPECTED.length).toBeGreaterThan(700)
            expect(results.filter((result) => result === 'found').length).toBeGreaterThan(350)
            expect(results.filter((result) => result === 'more').length).toBeLessThan(20)
        })
    })

    describe('the order', () => {
        it('returns the elements level by level from the top of the tree, not in the order of the page source', () => {
            // the tab is higher in the tree than the text of the button, which comes first in the page source
            expect(find('name == "Login"').map((node) => node.type)).toEqual(['Button', 'StaticText', 'StaticText'])
            expect(find('TRUEPREDICATE')[0].type).toBe('Application')
            expect(find('TRUEPREDICATE')[1].type).toBe('Window')
        })

        it('finds an element once that iOS reports twice below one parent', () => {
            const bar = (): TreeNode => ({ type: 'Other', name: 'Vertical scroll bar', rect: { x: 390, y: 0, width: 10, height: 700 }, children: [{ type: 'Other', rect: { x: 392, y: 0, width: 6, height: 200 } }] })
            const tree: TreeNode[] = [{
                type: 'ScrollView',
                rect: { x: 0, y: 0, width: 400, height: 700 },
                children: [bar(), bar(), { ...bar(), name: 'Horizontal scroll bar' }, { ...bar(), children: [] }]
            }]

            expect(findByPredicate(tree, 'name BEGINSWITH "Vertical"')).toHaveLength(2)
            expect(findByPredicate(tree, 'type == "XCUIElementTypeOther"')).toHaveLength(5)
        })
    })

    describe('in an element', () => {
        const container = find('name == "button-login-container"')[0]

        it('searches the element itself and the elements below it', () => {
            expect(names('TRUEPREDICATE', container)).toEqual(['button-login-container', 'Login', 'Login'])
            expect(names('name == "button-login-container"', container)).toEqual(['button-login-container'])
            expect(names('name == "Home"', container)).toEqual([])
        })

        it('gives the element the index 0, as it has no parent in the search', () => {
            expect(names('index == 0', container)).toEqual(['button-login-container', 'Login', 'Login'])
            expect(names('index == 0 AND name == "button-login-container"')).toEqual([])
        })

        it('finds nothing in an element that is not of the tree', () => {
            expect(find('TRUEPREDICATE', { ...container })).toEqual([])
        })
    })

    describe('comparisons', () => {
        it('compares a text exactly, or without case and accents', () => {
            expect(count('name == "Login"')).toBe(3)
            expect(count('name = \'Login\'')).toBe(3)
            expect(count('name == "LOGIN"')).toBe(2)
            expect(count('name ==[c] "LOGIN"')).toBe(5)
            expect(count('name ==[cd] "LÖGIN"')).toBe(5)
            expect(count('name ==[d] "Lögin"')).toBe(3)
            expect(count('name != "Login"')).toBe(68)
            expect(count('name <> "Login"')).toBe(68)
        })

        it('takes [n] as the texts as they are, and any other letter as nothing', () => {
            expect(count('name CONTAINS[cdn] "LOGIN"')).toBe(count('name CONTAINS "LOGIN"'))
            expect(count('name CONTAINS[x] "Login"')).toBe(count('name CONTAINS "Login"'))
            expect(count('name CONTAINS[lw] "Login"')).toBe(count('name CONTAINS "Login"'))
        })

        it('matches the start, the end and a part of a text', () => {
            expect(names('name BEGINSWITH "input-"')).toEqual(['input-email', 'input-password'])
            expect(names('name ENDSWITH[c] "EMAIL"')).toEqual(['input-email'])
            expect(names('name CONTAINS "put-pass"')).toEqual(['input-password'])
            expect(names('"input-email and more" CONTAINS name')).toEqual(['input-email'])
            expect(names('"put-e" IN name')).toEqual(['input-email'])
        })

        it('finds an empty text in no text', () => {
            expect(count('label == ""')).toBe(2)
            expect(count('label CONTAINS ""')).toBe(0)
            expect(count('label BEGINSWITH ""')).toBe(0)
            expect(count('label ENDSWITH ""')).toBe(0)
            expect(count('label LIKE ""')).toBe(0)
            expect(count('label MATCHES ""')).toBe(0)
            expect(count('"" IN label')).toBe(0)
            expect(count('label LIKE "*"')).toBe(count('label != nil'))
        })

        it('matches LIKE with * and ?, on the whole text', () => {
            expect(names('name LIKE "input-*"')).toEqual(['input-email', 'input-password'])
            expect(names('name LIKE "input-emai?"')).toEqual(['input-email'])
            expect(names('name LIKE[c] "INPUT-E*"')).toEqual(['input-email'])
            expect(names('name LIKE "put"')).toEqual([])
            expect(names('name LIKE "Login / Sign up Form"')).toEqual(['Login / Sign up Form', 'Login / Sign up Form'])
            expect(count('name LIKE "\\\\*"')).toBe(0)
        })

        it('matches MATCHES with a regular expression, on the whole text', () => {
            expect(names('name MATCHES "^(input|button)-[a-z]+$"')).toEqual(['input-email', 'input-password'])
            expect(names('name MATCHES "input"')).toEqual([])
            expect(names('name MATCHES[c] "INPUT-E.*"')).toEqual(['input-email'])
            expect(names('name MATCHES "(?i)INPUT-E.*"')).toEqual(['input-email'])
            expect(names('name MATCHES "^(?s)input-e.*"')).toEqual(['input-email'])
            expect(names('name MATCHES[d] "input-émail"')).toEqual(['input-email'])
            expect(count('type MATCHES "XCUIElementType(Button|SecureTextField)"')).toBe(8)
        })

        it('reads what only the regular expressions of ICU have', () => {
            expect(names('name MATCHES "\\\\Ainput-email\\\\z"')).toEqual(['input-email'])
            expect(names('name MATCHES "input-email\\\\Z"')).toEqual(['input-email'])
            expect(names('name MATCHES "\\\\Qinput-email\\\\E"')).toEqual(['input-email'])
            expect(names('name MATCHES "\\\\Qinput-\\\\Eemail"')).toEqual(['input-email'])
            expect(names('name MATCHES "\\\\Qinput-email"')).toEqual(['input-email'])
            expect(names('name MATCHES "input\\\\x{2d}email\\\\E"')).toEqual(['input-email'])
            expect(names('name MATCHES "input[[:punct:]][[:alpha:]]+"')).toEqual(['input-email', 'input-password'])
            expect(names('name MATCHES "[[:lower:][:digit:]]+-[[:alnum:][:upper:][:space:][:xdigit:]]+"').length).toBeGreaterThan(1)
            // a backslash before a character that needs none
            expect(names('name MATCHES "input\\\\-e\\\\mail"'.replace('\\\\m', 'm'))).toEqual(['input-email'])
            expect(names('name MATCHES "input[\\\\-_]email"')).toEqual(['input-email'])
            expect(names('name MATCHES "Login \\\\/ Sign up\\\\ Form"')).toEqual(['Login / Sign up Form', 'Login / Sign up Form'])
            expect(names('name MATCHES "(?iuw)INPUT-EMAIL"')).toEqual(['input-email'])
            // (?x): white space and comments are not of the expression, but for a class and an escaped space
            expect(names('name MATCHES "(?x) input - email # the field"')).toEqual(['input-email'])
            expect(names('name MATCHES "(?x) input - email # the field\\n | nope"')).toEqual(['input-email'])
            expect(names('name MATCHES "(?x) Login [ ] / \\\\ Sign [ ] up \\\\ Form"')).toEqual(['Login / Sign up Form', 'Login / Sign up Form'])
        })

        it('fails for what JavaScript does not have of ICU, and does not find nothing in silence', () => {
            const end = '. The expression is read as one of JavaScript, which does not have all of ICU'
            expect(reason('name MATCHES "(?q) a | d "')).toBe(` at position 14 (""(?q) a | d "...): the regular expression "(?q) a | d " of MATCHES can not be read: the flag "(?q)" is not supported${end}`)
            expect(reason('name MATCHES "\\\\h+"')).toContain('the escape "\\h" is not supported')
            expect(reason('name MATCHES "\\\\X"')).toContain('the escape "\\X" is not supported')
            expect(reason('name MATCHES "[[:cntrl:]]"')).toContain('the class "[:cntrl:]" is not supported')
            expect(reason('name MATCHES "[[:alpha"')).toContain('the class "[:" is not supported')
            expect(reason('name MATCHES "a*+"')).toContain('of MATCHES can not be read: ')
        })

        it('reads \\w, \\d and \\b as ICU: for every letter and digit, not only the ASCII ones', () => {
            const node = (name: string): TreeNode => ({ type: 'Other', name, label: name, rect: { x: 0, y: 0, width: 10, height: 10 } })
            const tree = [node('Réservé'), node('١٢٣'), node('foo\nbar'), node('a😀b'), node('a-z'), node('zero'), node('abc')]
            const found = (text: string) => findByPredicate(tree, text).map(({ name }) => name)

            expect(found('label MATCHES "\\\\w+"')).toEqual(['Réservé', '١٢٣', 'zero', 'abc'])
            expect(found('label MATCHES "[\\\\w]+"')).toEqual(['Réservé', '١٢٣', 'zero', 'abc'])
            expect(found('label MATCHES "\\\\d+"')).toEqual(['١٢٣'])
            expect(found('label MATCHES "[\\\\d]+"')).toEqual(['١٢٣'])
            expect(found('label MATCHES "\\\\D+"')).toEqual(['Réservé', 'foo\nbar', 'a😀b', 'a-z', 'zero', 'abc'])
            expect(found('label MATCHES "\\\\bRéservé\\\\b"')).toEqual(['Réservé'])
            expect(found('label MATCHES "R\\\\Béservé"')).toEqual(['Réservé'])
            expect(found('label MATCHES "a\\\\W+z"')).toEqual(['a-z'])
            expect(found('label MATCHES "foo\\\\vbar"')).toEqual(['foo\nbar'])
            expect(found('label MATCHES "foo[\\\\v]bar"')).toEqual(['foo\nbar'])
            expect(() => found('label MATCHES "[\\\\W]"')).toThrow('the escape "\\W" is not supported in a class ("[...]")')
            // the whole text, also with (?m)
            expect(found('label MATCHES "(?m)foo"')).toEqual([])
            expect(found('label MATCHES "(?m)^foo$\\\\s^bar$"')).toEqual(['foo\nbar'])
            // accents, in the text and in the expression
            expect(found('label MATCHES[d] "Réservé"')).toEqual(['Réservé'])
            expect(found('label MATCHES[cd] "réserv.*"')).toEqual(['Réservé'])
            expect(found('label MATCHES[d] "Reserve"')).toEqual(['Réservé'])
            expect(found('label LIKE[d] "Réserv?"')).toEqual(['Réservé'])
            // one character, also an emoji
            expect(found('label LIKE "a?b"')).toEqual(['a😀b'])
            expect(found('label MATCHES "a.b"')).toEqual(['a😀b'])
            expect(found('label LIKE "a/?"')).toEqual([])
            // a class by itself, and a literal in a class
            expect(found('label MATCHES "[:alpha:]+"')).toEqual(['Réservé', 'zero', 'abc'])
            expect(found('label MATCHES "[\\\\Qa-z\\\\E]+"')).toEqual(['a-z'])
            expect(found('label MATCHES "[[:digit:]]+"')).toEqual(['١٢٣'])
            // a text of the app is not run as a regular expression: it could be made to take forever
            expect(() => found('name MATCHES label')).toThrow(
                'is not valid at position 14 ("label"): the regular expression of MATCHES has to be written out as a text between quotes, as in: name MATCHES "row-[0-9]+". ' +
                'A value of an element is not run as a regular expression'
            )
            expect(() => found('name MATCHES lowercase("A")')).toThrow('the regular expression of MATCHES has to be written out')
            expect(found('name MATCHES nil')).toEqual([])
        })

        it('matches LIKE in a time that does not depend on what the pattern is, also for a pattern of the app', () => {
            const node = (name: string, label: string): TreeNode => ({ type: 'Other', name, label, rect: { x: 0, y: 0, width: 10, height: 10 } })
            const tree = [node(`${'a'.repeat(5000)}!`, `${'*a'.repeat(40)}*b`), node('Login\n', 'Login'), node('a*b', 'a\\*b'), node('axb', 'a\\*b'), node('abc', '**a**?c**'), node('', '*')]
            const start = Date.now()

            expect(findByPredicate(tree, 'name LIKE label').map(({ label }) => label)).toEqual(['a\\*b', '**a**?c**', '*'])
            expect(Date.now() - start).toBeLessThan(1000)
            // the whole text: a line break at the end is a character too
            expect(findByPredicate(tree, 'name LIKE "Login"')).toEqual([])
            expect(findByPredicate(tree, 'name LIKE "Login?"')).toHaveLength(1)
            expect(findByPredicate(tree, 'name LIKE[c] "A?C"')).toHaveLength(1)
            expect(findByPredicate(tree, 'name LIKE "a*c*"')).toHaveLength(1)
            expect(findByPredicate(tree, 'name LIKE "a*d"')).toEqual([])
            expect(findByPredicate(tree, 'name LIKE "abc?"')).toEqual([])
            // any case, character by character: "İ" is two characters in lower case, "Σ" and "ς" are the same in upper case
            const greek = [node('ς', ''), node('İ', ''), node('ÉCOLE', '')]
            expect(findByPredicate(greek, 'name LIKE[c] "Σ"').map(({ name }) => name)).toEqual(['ς'])
            expect(findByPredicate(greek, 'name LIKE "Σ"')).toEqual([])
            expect(findByPredicate(greek, 'name LIKE[c] "?"').map(({ name }) => name)).toEqual(['ς', 'İ'])
            expect(findByPredicate(greek, 'name LIKE[c] "i*"').map(({ name }) => name)).toEqual([])
            expect(findByPredicate(greek, 'name LIKE[cd] "ecol?"').map(({ name }) => name)).toEqual(['ÉCOLE'])
            expect(findByPredicate(greek, 'name LIKE[c] "ecole"')).toEqual([])
        })

        it('fails for a regular expression that can not be read', () => {
            expect(() => find('name MATCHES "("')).toThrow(expect.objectContaining({
                name: 'invalid selector',
                message: expect.stringContaining('the regular expression "(" of MATCHES can not be read')
            }))
        })

        it('orders texts and numbers, and not a text with a number', () => {
            expect(count('name < "Login"')).toBe(6)
            expect(count('name >= "Login"')).toBe(26)
            expect(count('name =< "Login"')).toBe(9)
            expect(count('name => "Login"')).toBe(26)
            expect(count('rect.y > 700')).toBe(count('rect.y >= 701'))
            expect(count('rect.width <= 100')).toBe(21)
            expect(count('name > 0')).toBe(0)
            expect(count('index > "0"')).toBe(0)
            expect(count('name <[c] "LOGIN"')).toBeGreaterThan(0)
        })

        it('never finds a text equal to a number', () => {
            expect(count('index == 1')).toBe(7)
            expect(count('index == "1"')).toBe(0)
            expect(count('index == 1.0')).toBe(7)
            expect(count('index == 0x1')).toBe(7)
            expect(count('index == 0b1')).toBe(7)
            expect(count('index == 0o1')).toBe(7)
            expect(count('index == 1e0')).toBe(7)
            expect(count('value == 1')).toBe(0)
        })

        it('reads true, YES, false and NO as 1 and 0', () => {
            for (const yes of ['1', 'true', 'TRUE', 'YES', 'yes', '1.0']) {
                expect(count(`enabled == ${yes}`), yes).toBe(71)
                expect(count(`selected == ${yes}`), yes).toBe(1)
            }
            for (const no of ['0', 'false', 'FALSE', 'NO']) {
                expect(count(`enabled == ${no}`), no).toBe(0)
                expect(count(`selected == ${no}`), no).toBe(70)
            }
            expect(count('enabled == "true"')).toBe(0)
            expect(count('visible == 1')).toBe(71)
            expect(count('focused == 1')).toBe(0)
            expect(count('index == true')).toBe(7)
        })

        it('compares with nil', () => {
            expect(count('name == nil')).toBe(39)
            expect(count('name != nil')).toBe(32)
            expect(count('name == NULL')).toBe(39)
            expect(count('nil == name')).toBe(39)
            expect(count('name CONTAINS nil')).toBe(0)
            expect(count('name < nil')).toBe(0)
            expect(count('nil == nil')).toBe(71)
        })

        it('finds a value in a list with IN, whatever the options, and a missing value in no list', () => {
            expect(names('name IN {"input-email", "input-password", "nope"}')).toEqual(['input-email', 'input-password'])
            expect(count('name IN[c] {"LOGIN"}')).toBe(2)
            expect(count('name IN {"Login", 1, nil}')).toBe(3)
            expect(count('index IN {0, 1}')).toBe(54)
            expect(count('name IN {}')).toBe(0)
            expect(names('{"input-email", "x"} CONTAINS name')).toEqual(['input-email'])
            expect(count('{1, 2} == {1, 2}')).toBe(71)
            expect(count('{1, 2} == {1, 3}')).toBe(0)
            expect(count('{1, 2} == 1')).toBe(0)
        })

        it('finds a value between two others, in any order', () => {
            expect(count('index BETWEEN {1, 2}')).toBe(count('index == 1 OR index == 2'))
            expect(count('index BETWEEN {2, 1}')).toBe(count('index BETWEEN {1, 2}'))
            expect(count('name BETWEEN {"A", "M"}')).toBe(12)
            expect(count('name BETWEEN {1, 2}')).toBe(0)
        })

        it('fails for BETWEEN without two values', () => {
            expect(() => find('index BETWEEN {0}')).toThrow('BETWEEN takes a list of two values, as in: index BETWEEN {0, 100}')
            expect(() => find('index BETWEEN 3')).toThrow('BETWEEN takes a list of two values')
            expect(() => find('name == "zzz" AND rect.x BETWEEN rect.y')).toThrow('BETWEEN takes a list of two values, as in: rect.x BETWEEN {0, 100}')
            expect(() => find('index BETWEEN abs(1)')).toThrow('BETWEEN takes a list of two values')
        })
    })

    describe('values', () => {
        it('reads the parts of rect and the index', () => {
            expect(names('rect.x == 69 AND rect.y == 251 AND rect.width == 303 AND rect.height == 40')).toEqual(['Other', 'input-email'])
            expect(find('index == 6 AND type == "XCUIElementTypeButton"').map((node) => node.name)).toEqual(['Swipe'])
        })

        it('reads the attributes with wd before them and after SELF', () => {
            expect(count('wdName == "Login"')).toBe(3)
            expect(count('wdType == "XCUIElementTypeButton" AND wdVisible == 1 AND wdEnabled == true')).toBe(7)
            expect(count('SELF.name == "Login"')).toBe(3)
            expect(count('self.wdLabel == "Login"')).toBe(3)
            expect(count('#name == "Login"')).toBe(3)
        })

        it('reads the value as XCUITest gives it: the placeholder of an empty field, the label of a text', () => {
            expect(names('value == "Email"')).toEqual(['input-email'])
            expect(names('placeholderValue == "Password"')).toEqual(['input-password'])
            expect(count('type == "XCUIElementTypeStaticText" AND value == label')).toBe(count('type == "XCUIElementTypeStaticText"'))
            expect(find('selected == 1 AND value == "1"').map((node) => node.name)).toEqual(['Login'])
        })

        it('reads a part of a text', () => {
            expect(count('name.length == 5')).toBe(count('name LIKE "?????"'))
            expect(count('name.length == nil')).toBe(39)
            expect(count('name.lowercaseString == "login"')).toBe(5)
            expect(count('name.uppercaseString == "LOGIN"')).toBe(5)
            expect(count('name.capitalizedString == "Login"')).toBe(5)
            expect(count('value.intValue == 1')).toBe(1)
            expect(count('value.integerValue == 0')).toBe(18)
            expect(count('value.doubleValue > 0')).toBe(1)
            expect(count('value.floatValue > 0.5')).toBe(1)
            expect(count('value.boolValue == 1')).toBe(1)
        })

        it('reads a part of a number', () => {
            expect(count('index.stringValue == "0"')).toBe(count('index == 0'))
            expect(count('index.intValue == 1')).toBe(7)
            expect(count('index.integerValue == 1')).toBe(7)
            expect(count('index.doubleValue == 1')).toBe(7)
            expect(count('index.floatValue == 1')).toBe(7)
            expect(count('enabled.boolValue == 1')).toBe(71)
            expect(count('index.boolValue == 0')).toBe(count('index == 0'))
        })

        it('calculates, and divides two whole numbers without a rest', () => {
            expect(count('1 + 2 * 3 == 7')).toBe(71)
            expect(count('(1 + 2) * 3 == 9')).toBe(71)
            expect(count('2 ** 3 == 8')).toBe(71)
            expect(count('2 ** 3 ** 2 == 512')).toBe(71)
            expect(count('5 - 3 == 2')).toBe(71)
            expect(count('7 / 2 == 3')).toBe(71)
            expect(count('7 / 2 == 3.5')).toBe(0)
            expect(count('7.0 / 2 == 3.5')).toBe(71)
            expect(count('(3 + 4) / 2 == 3')).toBe(71)
            expect(count('index / 2 == 0')).toBe(count('index < 2'))
            expect(count('name.length / 2 == 2')).toBe(count('name.length == 4 OR name.length == 5'))
            expect(count('2 ** 3 / 3 > 2.5')).toBe(71)
            // a minus before a value keeps it a whole number, a part that is no whole number does not
            expect(count('-index / 2 == -1')).toBe(count('index == 2 OR index == 3'))
            expect(count('index / -2 == -1')).toBe(count('index == 2 OR index == 3'))
            expect(count('index.doubleValue / 2 == 1.5')).toBe(count('index == 3'))
            expect(count('index.intValue / 2 == 1')).toBe(count('index == 2 OR index == 3'))
            // a number that starts with a dot, also after a word
            expect(count('index > 0 AND .5 < index')).toBe(count('index > 0'))
            expect(count('.5 < index')).toBe(count('index > 0'))
            expect(count('-1 < 0')).toBe(71)
            expect(count('-(1) < 0')).toBe(71)
            expect(count('rect.y > -1')).toBe(71)
            expect(count('"a" + 1 == nil')).toBe(71)
            expect(count('rect.width > 100 + 20')).toBe(count('rect.width > 120'))
        })

        it('calls the functions', () => {
            expect(count('lowercase("LOGIN") == "login"')).toBe(71)
            expect(count('uppercase("login") == "LOGIN"')).toBe(71)
            expect(count('name == uppercase("login")')).toBe(2)
            expect(count('lowercase(1) == nil')).toBe(71)
            expect(count('uppercase(1) == nil')).toBe(71)
            expect(count('abs(-1) == 1')).toBe(71)
            expect(count('sqrt(4) == 2')).toBe(71)
            expect(count('floor(1.5) == 1')).toBe(71)
            expect(count('ceiling(1.5) == 2')).toBe(71)
            expect(count('trunc(1.5) == 1')).toBe(71)
            expect(count('exp(0) == 1')).toBe(71)
            expect(count('ln(1) == 0')).toBe(71)
            expect(count('log(100) == 2')).toBe(71)
            for (const name of ['abs', 'sqrt', 'floor', 'ceiling', 'trunc', 'exp', 'ln', 'log']) {
                expect(count(`${name}("a") == nil`), name).toBe(71)
            }
        })

        it('reads an attribute in a sum, a function and a list, which Appium does not', () => {
            expect(count('rect.x + rect.width > 400')).toBe(33)
            expect(count('lowercase(name) == "login"')).toBe(5)
            expect(count('"Login" IN {name, "x"}')).toBe(3)
        })

        it('reads the escapes of a text', () => {
            expect(count('"a\\"b" == \'a"b\'')).toBe(71)
            expect(count("'it\\'s' == \"it's\"")).toBe(71)
            expect(count('"\\u004cogin" == "Login"')).toBe(71)
            expect(count('"\\x4cogin" == "Login"')).toBe(71)
            expect(count('"a\\\\b" == "a\\x5cb"')).toBe(71)
            expect(count('"a\\nb\\tc\\rd" == "a\\x0ab\\x09c\\x0dd"')).toBe(71)
            expect(count('"\\q" == "q"')).toBe(71)
            expect(count('"\\uzz" == "uzz"')).toBe(71)
        })
    })

    describe('AND, OR and NOT', () => {
        it('binds AND before OR, and NOT before both', () => {
            expect(names('name == "input-email" OR name == "input-password" AND type == "XCUIElementTypeButton"')).toEqual(['input-email'])
            expect(names('(name == "input-email" OR name == "input-password") AND type == "XCUIElementTypeSecureTextField"')).toEqual(['input-password'])
            expect(names('NOT name == "input-email" AND name BEGINSWITH "input-"')).toEqual(['input-password'])
            expect(count('NOT (name == "input-email" AND name BEGINSWITH "input-")')).toBe(70)
        })

        it('reads the words in any case, and as symbols', () => {
            expect(names('name == "input-email" or name == "input-password"')).toEqual(['input-email', 'input-password'])
            expect(names('name == "input-email" || name == "input-password"')).toEqual(['input-email', 'input-password'])
            expect(names('name beginswith "input-" And type contains "Secure"')).toEqual(['input-password'])
            expect(names('name BEGINSWITH "input-" && !(type CONTAINS "Secure")')).toEqual(['input-email'])
            expect(count('not not name == "Login"')).toBe(3)
            expect(count('!!(name == "Login")')).toBe(3)
        })

        it('reads TRUEPREDICATE and FALSEPREDICATE', () => {
            expect(count('TRUEPREDICATE')).toBe(71)
            expect(count('falsepredicate')).toBe(0)
            expect(count('NOT FALSEPREDICATE AND name == "Login"')).toBe(3)
        })

        it('reads brackets around a predicate and around a value', () => {
            expect(count('((name == "Login"))')).toBe(3)
            expect(count('(name == "Login") AND (type == "XCUIElementTypeButton")')).toBe(1)
            expect(count('(index) == 1')).toBe(7)
            expect(count('(index + 1) * 2 == 4')).toBe(7)
        })
    })
})

describe('parsePredicate', () => {
    it('keeps what it read of a string', () => {
        expect(parsePredicate('name == "Login"')).toBe(parsePredicate('name == "Login"'))
        for (let index = 0; index < 510; index++) {
            parsePredicate(`index == ${index}`)
        }
        expect(parsePredicate('name ==[c] "a"')).toEqual({
            kind: 'comparison',
            operator: '==',
            anyCase: true,
            anyAccent: false,
            left: { kind: 'attribute', name: 'name', written: 'name' },
            right: { kind: 'value', value: 'a' },
            written: 'name ==[c] "a"'
        })
    })

    describe('says what is wrong and where', () => {
        it('for an empty string', () => {
            expect(failure('')).toBe('The predicate string "" is not valid: it is empty. Write a comparison, such as: label == "Login"')
            expect(reason('  ')).toBe(': it is empty. Write a comparison, such as: label == "Login"')
        })

        it('for a value that is missing', () => {
            expect(failure('name ==')).toBe(
                'The predicate string "name ==" is not valid at the end: expected a value after == (an attribute, a text between quotes, a number, true, false or nil), found the end of the string'
            )
            expect(reason('== "Login"')).toBe(' at position 1 ("== "Login""): expected a value before an operator (an attribute, a text between quotes, a number, true, false or nil), found "=="')
            expect(reason('name == AND')).toContain('expected a value (an attribute, a text between quotes, a number, true, false or nil), found the word AND')
            expect(reason('name IN {"a",')).toContain('a "{" has no "}" after it')
            expect(reason('name IN {"a"')).toContain('a "{" has no "}" after it')
            expect(reason('name IN {"a" "b"}')).toContain('expected "," or "}" in a list, found ""b""')
            expect(reason('index == (1')).toContain('expected ")" after a value, found the end of the string')
            expect(reason('index == +1')).toContain('expected a value after == ')
            expect(reason('name == "a" AND')).toBe(' at the end: expected a comparison after AND, such as: label == "Login", found the end of the string')
            expect(reason('name == "a" ||')).toContain('expected a comparison after OR')
            expect(reason('NOT')).toContain('expected a comparison after NOT')
            expect(reason('(name == "a" AND)')).toContain('expected a comparison after AND, such as: label == "Login", found ")"')
        })

        it('for an operator that is missing or unknown', () => {
            expect(reason('name')).toBe(
                ' at the end: a value alone is not a comparison: expected an operator (==, !=, <, >, <=, >=, BETWEEN, IN, CONTAINS, BEGINSWITH, ENDSWITH, LIKE, MATCHES) after it, ' +
                'found the end of the string. Write it as: label == "Login"'
            )
            expect(reason('visible AND name == "a"')).toContain('Write it as: visible == 1')
            expect(reason('(enabled)')).toContain('Write it as: enabled == 1')
            expect(reason('name EQUALS "Login"')).toBe(
                ' at position 6 ("EQUALS "Logi"...): "EQUALS" is not an operator. The operators are ==, !=, <, >, <=, >=, BETWEEN, IN, CONTAINS, BEGINSWITH, ENDSWITH, LIKE and MATCHES'
            )
            expect(reason('name === "Login"')).toContain('expected a value after == ')
            expect(reason('name NOT CONTAINS "Login"')).toContain('NOT is written before a comparison, not inside it: NOT (name CONTAINS "a")')
            expect(reason('name "Login"')).toContain('expected an operator (==, !=, <, >, <=, >=, BETWEEN, IN, CONTAINS, BEGINSWITH, ENDSWITH, LIKE, MATCHES) after a value, found ""Login""')
            expect(reason('name [c] "Login"')).toContain('an index ("[0]") is for a list')
        })

        it('for what comes after a comparison', () => {
            expect(reason('name == "Login" extra')).toBe(' at position 17 ("extra"): expected AND, OR or the end of the string after a comparison, found "extra"')
            expect(reason('name == "Login")')).toBe(' at position 16 (")"): this ")" has no "(" before it')
            expect(reason('(name == "Login"')).toContain('a "(" has no ")" after it')
            expect(reason('(name == "Login" extra)')).toContain('expected AND, OR or ")" after a comparison, found "extra"')
            expect(reason('(name == "Login") == 1')).toContain('a comparison between brackets can not be compared')
            expect(reason('index > 1,000')).toContain('expected AND, OR or the end of the string after a comparison, found ","')
        })

        it('for a text without its closing quote, and other characters', () => {
            expect(reason('name == "Login')).toBe(' at position 9 (""Login"): the text that starts with " has no closing "')
            expect(reason("name == 'Login\\")).toContain("the text that starts with ' has no closing '")
            expect(reason('name == ‘Login’')).toContain('the character "‘" is not of a predicate')
            expect(reason('name == "Login";')).toContain('the character ";" is not of a predicate')
        })

        it('for what only code can use', () => {
            expect(reason('name == %@')).toContain('"%@" is a place for a value that only code can fill in. Write the value itself, a text between quotes')
            expect(reason('name == $VALUE')).toContain('a variable ("$name") is not supported: a predicate string has no values for it')
            expect(reason('name == @"Login"')).toContain('a text is written between quotes, without "@" before it')
            expect(reason('FUNCTION(name, "length") > 3')).toContain('FUNCTION() is not supported: it calls code of the app under test')
            expect(reason('CAST(value, "NSNumber") > 0')).toContain('CAST() is not supported')
            expect(reason('now() > 0')).toContain('the function "now" is not supported. The functions are lowercase, uppercase, abs, sqrt, floor, ceiling, trunc, exp, ln and log')
        })

        it('for what is for a list', () => {
            expect(reason('ANY name == "Login"')).toBe(' at position 1 ("ANY name == "...): ANY is for a list, and an attribute of an element is one value')
            expect(reason('SUBQUERY(children, $c, $c.name == "a").@count > 0')).toBe(' at position 1 ("SUBQUERY(chi"...): SUBQUERY is for a list, and an attribute of an element is one value')
            expect(reason('name.@count > 0')).toContain('"@count" is for a list, and an attribute of an element is one value')
            expect(reason('name[0] == "L"')).toContain('an index ("[0]") is for a list, and an attribute of an element is one value')
            expect(reason('sum({1, 2}) == 3')).toContain('sum() is for a list')
        })

        it('for the values of a function', () => {
            expect(reason('abs(1, 2) == 1')).toContain('abs() takes 1 value, found 2')
            expect(reason('abs(1 2) == 1')).toContain('expected "," or ")" in the values of abs(), found "2"')
        })

        it('for options that are not written as [c]', () => {
            expect(reason('name CONTAINS[] "a"')).toBe(' at position 14 ("[] "a""): the options of CONTAINS are written as [c] (any case), [d] (any accent) or [cd], found "[]"')
            expect(reason('name CONTAINS[c "a"')).toContain('the options of CONTAINS are written as [c]')
        })

        it('for an attribute that is not one, with the one that was meant', () => {
            const attributes = 'The attributes are "name", "label", "value", "type", "placeholderValue", "enabled", "visible", "selected", "focused", "index" and "rect"'
            expect(reason('noSuch == 1')).toBe(` at position 1 ("noSuch == 1"): "noSuch" is not an attribute of an element. A text is written between quotes ("noSuch"). ${attributes}`)
            expect(reason('name == Login')).toContain('"Login" is not an attribute of an element. A text is written between quotes ("Login").')
            expect(reason('Name == "Login"')).toContain(`"Name" is not an attribute of an element. Did you mean "name"? ${attributes}`)
            expect(reason('identifier == "Login"')).toContain('Did you mean "name"?')
            expect(reason('elementType == 9')).toContain('Did you mean "type"?')
            expect(reason('text == "Login"')).toContain('Did you mean "label"?')
            expect(reason('width > 100')).toContain('Did you mean "rect" ("rect.width")?')
            expect(reason('uid != nil')).toContain('Did you mean "UID"?')
            expect(reason('SELF.noSuch == 1')).toContain('"noSuch" is not an attribute of an element')
            expect(reason('SELF.1 == 1')).toContain('expected an attribute after "SELF.", found "1"')
            expect(reason('SELF == "a"')).toContain('SELF is the element itself, which can not be compared. Compare an attribute of it, such as: SELF.name == "Login"')
            expect(reason('constructor == 1')).toContain('"constructor" is not an attribute of an element')
        })

        it('for an attribute that mobilecli does not return yet', () => {
            for (const name of ['accessible', 'accessibilityContainer', 'nativeAccessibilityElement', 'traits', 'minValue', 'maxValue', 'wdAccessible']) {
                expect(reason(`${name} == 1`), name).toBe(
                    ` at position 1 ("${`${name} == 1`.slice(0, 12)}"${name.length > 7 ? '...' : ''}): the attribute "${name}" is not supported yet: mobilecli does not return it for an element. ` +
                    '@wdio/mobilecli-driver supports "name", "label", "value", "type", "placeholderValue", "enabled", "visible", "selected", "focused", "index" and "rect"'
                )
            }
        })

        it('for an attribute that the driver will not get, with why', () => {
            expect(reason('hittable == 1')).toContain(
                'the attribute "hittable" is not supported: XCUITest asks the device for it with a call for every element, which mobilecli does not do. An element that is "visible" and "enabled" can be tapped'
            )
            expect(reason('customActions != nil')).toContain('the attribute "customActions" is not supported: XCUITest asks the device for it with a call for every element')
            expect(reason('UID != nil')).toContain('the attribute "UID" is not supported: it is the id that WebDriverAgent gives an element')
            expect(reason('wdUID != nil')).toContain('the attribute "wdUID" is not supported')
            expect(reason('frame != nil')).toContain('the attribute "frame" is not supported: it is not a value that a predicate can compare. Use "rect.x", "rect.y", "rect.width" and "rect.height"')
            expect(reason('nativeFrame != nil')).toContain('the attribute "nativeFrame" is not supported')
        })

        it('for a part of an attribute that it does not read', () => {
            expect(reason('rect == nil')).toContain('"rect" is the place and the size of an element. Compare a part of it: "rect.x", "rect.y", "rect.width" or "rect.height"')
            expect(reason('rect.foo == 1')).toContain('"rect.foo" can not be read: after "rect." the driver reads "x", "y", "width" or "height"')
            expect(reason('rect.x.y == 1')).toContain('"rect.x." can not be read')
            expect(reason('name.foo == 1')).toContain(
                '"name.foo" can not be read: after "name." the driver reads "length", "lowercaseString", "uppercaseString", "capitalizedString", "intValue", "integerValue", "doubleValue", "floatValue" or "boolValue"'
            )
            expect(reason('enabled.length == 1')).toContain('after "enabled." the driver reads "intValue", "integerValue", "doubleValue", "floatValue", "boolValue" or "stringValue"')
            expect(reason('name. == 1')).toContain('expected a name after "name.", found "=="')
        })
    })
})
