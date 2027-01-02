import { describe, it, expect } from 'vitest'

import { toFullTree } from '../../src/fullTree.js'
import { findByClassChain, parseClassChain } from '../../src/strategies/classChain/index.js'
import type { TreeNode } from '../../src/tree.js'
import { CHAIN_EXPECTED, CHAIN_FORUM, CHAIN_INSIDE, CHAIN_ORDER, CHAIN_REFUSED } from '../__fixtures__/classChainScreen.js'
import { LOGIN_RAW, LOGIN_SCREEN } from '../__fixtures__/predicateScreen.js'

/**
 * What a class chain has to find on the login screen of the demo app was
 * measured with Appium (XCUITest) on 2027-01-02: see `classChainScreen.ts`
 * and the entry in `PLAN.md`.
 */

const full = toFullTree(LOGIN_RAW, 'ios')
const describeNode = (node: TreeNode) => `${node.type}|${node.name ?? ''}|${node.rect.x},${node.rect.y},${node.rect.width},${node.rect.height}`
const find = (chain: string, context?: TreeNode) => findByClassChain(full, chain, context, LOGIN_SCREEN)
const names = (chain: string, context?: TreeNode) => find(chain, context).map((node) => node.name ?? node.type)
const failure = (chain: string) => {
    try {
        parseClassChain(chain)
    } catch (error) {
        expect((error as Error).name).toBe('invalid selector')
        return (error as Error).message
    }
    return 'no error'
}
const reason = (chain: string) => failure(chain).replace(/^The class chain ".*?" is not valid/s, '')

const all: TreeNode[] = []
const collect = (nodes: TreeNode[]) => nodes.forEach((node) => {
    all.push(node)
    collect(node.children ?? [])
})
collect(full)
const byName = (name: string) => all.find((node) => node.name === name)!

/**
 * the first element of the selectors that the probe searched in
 */
const PARENTS: Record<string, TreeNode> = {
    '~Login-screen': byName('Login-screen'),
    '~input-email': byName('input-email'),
    '~button-LOGIN': byName('button-LOGIN'),
    '-ios predicate string:type == "XCUIElementTypeScrollView"': all.find((node) => node.type === 'ScrollView')!
}

const expectFound = (found: TreeNode[], count: number, first: (string | null)[]) => {
    expect(found).toHaveLength(count)
    // Appium returns the window and the app as an ancestor, and can not read them after
    expect(found.slice(0, first.length).map((node, at) => (first[at] === null ? null : describeNode(node)))).toEqual(first)
}

/**
 * a tree of elements with a name, for what the login screen does not have
 */
const tree = (name: string, type = 'Other', children: TreeNode[] = []): TreeNode => ({
    type, name, identifier: name, rect: { x: 0, y: 0, width: 10, height: 10 }, ...(children.length > 0 ? { children } : {})
}) as TreeNode

describe('findByClassChain', () => {
    describe('what Appium finds on the login screen', () => {
        it.each(CHAIN_EXPECTED)('%s', (chain, count, first) => {
            expectFound(find(chain), count, first)
        })
    })

    describe('the order that Appium finds the elements of the login screen in', () => {
        it.each(CHAIN_ORDER)('%s', (chain, count, first) => {
            expectFound(find(chain), count, first)
        })
    })

    describe('what Appium finds in an element of the login screen', () => {
        it.each(CHAIN_INSIDE)('in %s: %s', (parent, chain, count, first) => {
            expectFound(find(chain, PARENTS[parent]), count, first)
        })
    })

    describe('the chains of the forum, Stack Overflow and GitHub', () => {
        it.each(CHAIN_FORUM)('%s', (chain, count, first) => {
            expectFound(find(chain), count, first)
        })
    })

    describe('the chains that WebDriverAgent does not read', () => {
        it.each(CHAIN_REFUSED)('%s', (chain) => {
            expect(failure(chain)).toMatch(/^The class chain ".*" is not valid/s)
            expect(() => find(chain)).toThrow(expect.objectContaining({ name: 'invalid selector' }))
        })
    })

    describe('the steps', () => {
        it('starts at the app: the first step is a child of the app, and the app is no match', () => {
            expect(names('*')).toEqual(['Window'])
            expect(names('XCUIElementTypeWindow')).toEqual(['Window'])
            expect(find('XCUIElementTypeApplication')).toEqual([])
            expect(find('**/XCUIElementTypeApplication')).toEqual([])
            expect(find('XCUIElementTypeButton')).toEqual([])
        })

        it('finds the children of a step without "**/" and all elements below it with "**/"', () => {
            expect(find('**/XCUIElementTypeOther/XCUIElementTypeStaticText')).toHaveLength(9)
            expect(find('**/XCUIElementTypeOther/**/XCUIElementTypeStaticText')).toHaveLength(18)
            expect(names('**/XCUIElementTypeScrollView/*')).toEqual(['Other', 'Vertical scroll bar, 1 page', 'Horizontal scroll bar, 1 page'])
        })

        it('takes "*" and "XCUIElementTypeAny" as any type', () => {
            expect(find('**/*')).toHaveLength(70)
            expect(find('**/XCUIElementTypeAny').map(describeNode)).toEqual(find('**/*').map(describeNode))
        })

        it('gives the matches level by level from the top of the tree, not in the order of the page source', () => {
            const texts = find('**/XCUIElementTypeStaticText')
            const depth = (node: TreeNode, nodes = full, at = 0): number => {
                for (const candidate of nodes) {
                    const found = candidate === node ? at : depth(node, candidate.children ?? [], at + 1)
                    if (found >= 0) {
                        return found
                    }
                }
                return -1
            }
            const depths = texts.map((node) => depth(node))

            expect(depths).toEqual([...depths].sort((a, b) => a - b))
            // in the page source the deepest text is not the last one
            expect(all.filter((node) => node.type === 'StaticText').map(describeNode)).not.toEqual(texts.map(describeNode))
        })

        it('keeps the matches per element of the step before in a chain with a position before its last step', () => {
            const table = tree('table', 'Table', [
                tree('cell 1', 'Cell', [tree('text 1', 'StaticText'), tree('box', 'Other', [tree('deep 1', 'StaticText')])]),
                tree('cell 2', 'Cell', [tree('text 2', 'StaticText')])
            ])
            const screen = tree('app', 'Application', [tree('window', 'Window', [table])])
            const found = (chain: string) => findByClassChain([screen], chain).map((node) => node.name)

            // a query of XCUITest: level by level
            expect(found('**/XCUIElementTypeTable/XCUIElementTypeCell/**/XCUIElementTypeStaticText')).toEqual(['text 1', 'text 2', 'deep 1'])
            expect(found('**/XCUIElementTypeTable/XCUIElementTypeCell/**/XCUIElementTypeStaticText[2]')).toEqual(['text 2'])
            // a snapshot: all of the first cell, then of the second
            expect(found('**/XCUIElementTypeTable[1]/XCUIElementTypeCell/**/XCUIElementTypeStaticText')).toEqual(['text 1', 'deep 1', 'text 2'])
            expect(found('**/XCUIElementTypeTable[1]/XCUIElementTypeCell/**/XCUIElementTypeStaticText[2]')).toEqual(['deep 1'])
            expect(found('**/XCUIElementTypeTable[1]/XCUIElementTypeCell/**/XCUIElementTypeStaticText[-1]')).toEqual(['text 2'])
            // with an axis a position counts per element of the step before, and the matches come level by level
            expect(found('**/XCUIElementTypeTable/../**/XCUIElementTypeCell/**/XCUIElementTypeStaticText')).toEqual(['text 1', 'text 2', 'deep 1'])
            expect(found('**/XCUIElementTypeTable/../**/XCUIElementTypeCell/**/XCUIElementTypeStaticText[2]')).toEqual(['deep 1'])
            expect(found('**/XCUIElementTypeOther/../**/XCUIElementTypeStaticText')).toEqual(['text 1', 'deep 1'])
        })

        it('finds an element once that two elements of the step before lead to', () => {
            // every text is below more than one "Other"
            expect(find('**/XCUIElementTypeOther/**/XCUIElementTypeStaticText')).toHaveLength(find('**/XCUIElementTypeStaticText').length)
        })

        it('finds nothing after a step that finds nothing', () => {
            expect(find('**/XCUIElementTypeTable/**/XCUIElementTypeCell/..')).toEqual([])
            expect(find('**/XCUIElementTypeButton[99]/*')).toEqual([])
        })
    })

    describe('a position', () => {
        it('counts from 1, and from the end with a negative number', () => {
            const buttons = names('**/XCUIElementTypeButton')

            expect(buttons).toEqual(['Home', 'Webview', 'Login', 'Forms', 'Swipe', 'Drag', 'Menu'])
            expect(names('**/XCUIElementTypeButton[1]')).toEqual(['Home'])
            expect(names('**/XCUIElementTypeButton[01]')).toEqual(['Home'])
            expect(names('**/XCUIElementTypeButton[7]')).toEqual(['Menu'])
            expect(names('**/XCUIElementTypeButton[-1]')).toEqual(['Menu'])
            expect(names('**/XCUIElementTypeButton[-7]')).toEqual(['Home'])
            expect(find('**/XCUIElementTypeButton[8]')).toEqual([])
            expect(find('**/XCUIElementTypeButton[-8]')).toEqual([])
        })

        it('counts over all matches of its step, not per parent', () => {
            expect(find('**/XCUIElementTypeOther/XCUIElementTypeStaticText')).toHaveLength(9)
            expect(find('**/XCUIElementTypeOther/XCUIElementTypeStaticText[1]').map(describeNode)).toEqual(['StaticText|Login / Sign up Form|77,57,248,36'])
            expect(names('**/XCUIElementTypeOther/XCUIElementTypeStaticText[-1]')).toEqual(['LOGIN'])
        })

        it('counts after the predicates of its step', () => {
            expect(names('**/*[`name BEGINSWITH "input"`]')).toEqual(['input-email', 'input-password'])
            expect(names('**/*[`name BEGINSWITH "input"`][-1]')).toEqual(['input-password'])
            expect(names('**/*[`name BEGINSWITH "input"`][1]')).toEqual(['input-email'])
        })

        it('makes a step one element, where the next step starts', () => {
            expect(names('**/XCUIElementTypeWindow[1]/**/XCUIElementTypeTextField')).toEqual(['input-email'])
            expect(find('**/XCUIElementTypeOther[-1]/**/XCUIElementTypeStaticText')).toEqual([])
        })
    })

    describe('a predicate', () => {
        it('matches the element itself between backticks, with the attributes of a predicate string', () => {
            expect(names('**/XCUIElementTypeTextField[`name == "input-email"`]')).toEqual(['input-email'])
            expect(names('**/XCUIElementTypeTextField[`wdName == "input-email" AND visible == 1`]')).toEqual(['input-email'])
            expect(names('**/XCUIElementTypeTextField[`value == "Email"`]')).toEqual(['input-email'])
            expect(find('**/XCUIElementTypeOther[`index == 1`]')).toHaveLength(5)
        })

        it('takes every predicate of a step: an element matches all of them', () => {
            expect(names('**/*[`name BEGINSWITH "input"`][`type == "XCUIElementTypeSecureTextField"`]')).toEqual(['input-password'])
            expect(names('**/XCUIElementTypeOther[`name == "Login-screen"`][$type == "XCUIElementTypeSecureTextField"$]')).toEqual(['Login-screen'])
            expect(names('**/XCUIElementTypeOther[$type == "XCUIElementTypeSecureTextField"$][`name == "Login-screen"`]')).toEqual(['Login-screen'])
        })

        it('matches an element with a match below it between dollar signs', () => {
            expect(find('**/XCUIElementTypeOther[$name == "input-email"$]')).toHaveLength(25)
            expect(find('**/XCUIElementTypeOther[$name == "input-email"$][-1]').map(describeNode)).toEqual(['Other||69,251,303,40'])
            expect(find('**/XCUIElementTypeButton[$name == "input-email"$]')).toEqual([])
        })

        it('also matches an element that matches the predicate itself between dollar signs, as a query of XCUITest', () => {
            expect(names('**/XCUIElementTypeTextField[$name == "input-email"$]')).toEqual(['input-email'])
            expect(find('**/*[$visible == 1$]')).toHaveLength(70)
        })

        it('does not match the element itself between dollar signs in a chain that WebDriverAgent matches in a snapshot', () => {
            const screen = tree('app', 'Application', [tree('window', 'Window', [tree('list', 'Table', [tree('cell', 'Cell', [tree('text', 'StaticText')])])])])
            const found = (chain: string) => findByClassChain([screen], chain).map((node) => node.name)

            // a query: the text matches itself
            expect(found('**/XCUIElementTypeStaticText[$name == "text"$]')).toEqual(['text'])
            expect(found('**/XCUIElementTypeCell/XCUIElementTypeStaticText[$name == "text"$]')).toEqual(['text'])
            // a position before the last step, or an axis: a snapshot
            expect(found('**/XCUIElementTypeCell[1]/XCUIElementTypeStaticText[$name == "text"$]')).toEqual([])
            expect(found('**/XCUIElementTypeCell[1]/..[$name == "text"$]')).toEqual(['list'])
            expect(found('**/XCUIElementTypeTable/../*[$name == "list"$]')).toEqual([])
            // the steps before the first axis are a query
            expect(found('**/XCUIElementTypeStaticText[$name == "text"$]/..')).toEqual(['cell'])
            expect(found('**/XCUIElementTypeStaticText[$name == "text"$][1]/..')).toEqual(['cell'])
            expect(found('**/XCUIElementTypeCell[1]/XCUIElementTypeStaticText[$name == "text"$]/..')).toEqual([])
        })

        it('reads a backtick and a dollar sign that are written twice as one', () => {
            const screen = tree('app', 'Application', [tree('a`b', 'Button'), tree('a$b', 'Button'), tree('c', 'Other', [tree('a$b', 'StaticText')])])
            const found = (chain: string) => findByClassChain([screen], chain).map((node) => `${node.type} ${node.name}`)

            expect(found('**/XCUIElementTypeButton[`name == "a``b"`]')).toEqual(['Button a`b'])
            expect(found('**/XCUIElementTypeButton[`name == "a$b"`]')).toEqual(['Button a$b'])
            expect(found('**/XCUIElementTypeOther[$name == "a$$b"$]')).toEqual(['Other c'])
            expect(parseClassChain('*[`name == "к``ири````\'лиця"`][3]/XCUIElementTypeButton[`value == "blabla"`][-1]')[0].predicates[0].text).toBe('name == "к`ири``\'лиця"')
        })
    })

    describe('an element that iOS reports twice', () => {
        it('is one element in a chain that WebDriverAgent matches with a query', () => {
            expect(all.filter((node) => node.name === 'Vertical scroll bar, 1 page')).toHaveLength(2)
            expect(names('**/XCUIElementTypeOther[`name CONTAINS "scroll bar"`]')).toEqual(['Vertical scroll bar, 1 page', 'Horizontal scroll bar, 1 page'])
            expect(names('*/*', PARENTS['~Login-screen'])).toEqual(['Other', 'Vertical scroll bar, 1 page', 'Horizontal scroll bar, 1 page'])
        })

        it('is two elements in a chain that WebDriverAgent matches in a snapshot', () => {
            expect(names('*[1]/*', PARENTS['~Login-screen']))
                .toEqual(['Other', 'Vertical scroll bar, 1 page', 'Horizontal scroll bar, 1 page', 'Vertical scroll bar, 1 page', 'Horizontal scroll bar, 1 page'])
        })
    })

    describe('an axis', () => {
        const screen = tree('app', 'Application', [
            tree('window', 'Window', [
                tree('bar', 'NavigationBar', [tree('back', 'Button'), tree('title', 'StaticText'), tree('edit', 'Button')]),
                tree('list', 'Table', [
                    tree('first', 'Cell', [tree('one', 'StaticText'), tree('open one', 'Button')]),
                    tree('second', 'Cell', [tree('two', 'StaticText'), tree('open two', 'Button')])
                ])
            ])
        ])
        const found = (chain: string, context?: string) => {
            const nodes: TreeNode[] = []
            const visit = (node: TreeNode) => {
                nodes.push(node)
                node.children?.forEach(visit)
            }
            visit(screen)
            return findByClassChain([screen], chain, context ? nodes.find((node) => node.name === context) : undefined).map((node) => node.name)
        }

        it('finds the parent with ".."', () => {
            expect(found('**/XCUIElementTypeButton[`name == "open two"`]/..')).toEqual(['second'])
            expect(found('**/XCUIElementTypeButton[`name == "open two"`]/../..')).toEqual(['list'])
            expect(found('**/XCUIElementTypeStaticText/..')).toEqual(['bar', 'first', 'second'])
            expect(found('**/XCUIElementTypeStaticText/..[`name BEGINSWITH "s"`]')).toEqual(['second'])
            expect(found('**/XCUIElementTypeStaticText/..[$name == "open one"$]')).toEqual(['first'])
            expect(found('**/XCUIElementTypeButton[`name == "open two"`]/../XCUIElementTypeStaticText')).toEqual(['two'])
        })

        it('finds the ancestors with "^", from the nearest for a position', () => {
            expect(found('**/XCUIElementTypeStaticText[`name == "two"`]/^*')).toEqual(['app', 'window', 'list', 'second'])
            expect(found('**/XCUIElementTypeStaticText[`name == "two"`]/^*[1]')).toEqual(['second'])
            expect(found('**/XCUIElementTypeStaticText[`name == "two"`]/^*[2]')).toEqual(['list'])
            expect(found('**/XCUIElementTypeStaticText[`name == "two"`]/^*[-1]')).toEqual(['app'])
            expect(found('**/XCUIElementTypeStaticText[`name == "two"`]/^XCUIElementTypeTable')).toEqual(['list'])
            expect(found('**/XCUIElementTypeStaticText[`name == "two"`]/^XCUIElementTypeWindow')).toEqual(['window'])
            expect(found('**/XCUIElementTypeStaticText/^XCUIElementTypeCell')).toEqual(['first', 'second'])
            expect(found('**/XCUIElementTypeStaticText[`name == "two"`]/^XCUIElementTypeTable/XCUIElementTypeCell[1]/*')).toEqual(['one', 'open one'])
        })

        it('finds the siblings after with ">", before with "<" and all of them with "~"', () => {
            expect(found('**/XCUIElementTypeStaticText[`name == "title"`]/>*')).toEqual(['edit'])
            expect(found('**/XCUIElementTypeStaticText[`name == "title"`]/<*')).toEqual(['back'])
            expect(found('**/XCUIElementTypeStaticText[`name == "title"`]/~*')).toEqual(['back', 'edit'])
            expect(found('**/XCUIElementTypeStaticText[`name == "title"`]/~XCUIElementTypeButton[`name == "edit"`]')).toEqual(['edit'])
            expect(found('**/XCUIElementTypeButton[`name == "back"`]/<*')).toEqual([])
            expect(found('**/XCUIElementTypeButton[`name == "edit"`]/>*')).toEqual([])
        })

        it('counts a position from the nearest sibling before, and in the order of the tree after', () => {
            expect(found('**/XCUIElementTypeButton[`name == "edit"`]/<*')).toEqual(['back', 'title'])
            expect(found('**/XCUIElementTypeButton[`name == "edit"`]/<*[1]')).toEqual(['title'])
            expect(found('**/XCUIElementTypeButton[`name == "edit"`]/<*[-1]')).toEqual(['back'])
            expect(found('**/XCUIElementTypeButton[`name == "back"`]/>*[1]')).toEqual(['title'])
            expect(found('**/XCUIElementTypeButton[`name == "back"`]/>*[-1]')).toEqual(['edit'])
            expect(found('**/XCUIElementTypeButton[`name == "back"`]/~*[2]')).toEqual(['edit'])
        })

        it('counts a position over the siblings of all elements of the step before', () => {
            expect(found('**/XCUIElementTypeButton/<*')).toEqual(['back', 'title', 'one', 'two'])
            // from the nearest of the first button that has one, then of the next
            expect(found('**/XCUIElementTypeButton/<*[1]')).toEqual(['title'])
            expect(found('**/XCUIElementTypeButton/>*[1]')).toEqual(['title'])
            expect(found('**/XCUIElementTypeButton/~*[1]')).toEqual(['back'])
            expect(found('**/XCUIElementTypeButton/~*[-1]')).toEqual(['two'])
        })

        it('starts at the element that is searched, and can leave it', () => {
            expect(found('..', 'second')).toEqual(['list'])
            expect(found('../..', 'second')).toEqual(['window'])
            expect(found('^*', 'second')).toEqual(['app', 'window', 'list'])
            expect(found('^*[1]', 'second')).toEqual(['list'])
            expect(found('../**/XCUIElementTypeButton', 'second')).toEqual(['open one', 'open two'])
            expect(found('**/XCUIElementTypeButton/^XCUIElementTypeTable', 'second')).toEqual(['list'])
        })

        it('finds the siblings of the element that is searched', () => {
            expect(found('~*', 'second')).toEqual(['first'])
            expect(found('<*', 'second')).toEqual(['first'])
            expect(found('>*', 'first')).toEqual(['second'])
            expect(found('>*', 'second')).toEqual([])
        })

        it('finds nothing above the app', () => {
            expect(found('..')).toEqual([])
            expect(found('^*')).toEqual([])
            expect(found('~*')).toEqual([])
            expect(found('XCUIElementTypeWindow/../..')).toEqual([])
            expect(found('XCUIElementTypeWindow/..')).toEqual(['app'])
        })
    })

    describe('in an element', () => {
        it('starts at the element, which is no match itself', () => {
            const screen = PARENTS['~Login-screen']

            expect(names('*', screen)).toEqual(['ScrollView'])
            expect(find('XCUIElementTypeOther', screen)).toEqual([])
            expect(find('**/*[`name == "Login-screen"`]', screen)).toEqual([])
            expect(names('**/*[`name == "input-email"`]', screen)).toEqual(['input-email'])
            expect(find('**/XCUIElementTypeStaticText', screen)).toHaveLength(18)
            expect(find('**/XCUIElementTypeStaticText', PARENTS['~input-email'])).toEqual([])
        })

        it('gives an element below it the place that it has among the children of its parent', () => {
            expect(names('**/XCUIElementTypeTextField[`index == 0`]', PARENTS['~Login-screen'])).toEqual(['input-email'])
        })

        it('finds nothing in an element that is not of the tree', () => {
            expect(find('**/*', { ...PARENTS['~Login-screen'] })).toEqual([])
        })
    })
})

describe('parseClassChain', () => {
    it('reads the steps of a chain', () => {
        expect(parseClassChain('XCUIElementTypeWindow/XCUIElementTypeButton[3]/*[4]/*[5]/XCUIElementTypeAlert').map(({ predicates: _predicates, ...step }) => step)).toEqual([
            { axis: 'child', type: 'Window' },
            { axis: 'child', type: 'Button', position: 3 },
            { axis: 'child', position: 4 },
            { axis: 'child', position: 5 },
            { axis: 'child', type: 'Alert' }
        ])
        expect(parseClassChain('**/*/*/XCUIElementTypeButton').map(({ axis, type }) => [axis, type])).toEqual([['descendant', undefined], ['child', undefined], ['child', 'Button']])
        expect(parseClassChain('**/XCUIElementTypeButton/**/XCUIElementTypeImage').map(({ axis, type }) => [axis, type])).toEqual([['descendant', 'Button'], ['descendant', 'Image']])
        expect(parseClassChain('XCUIElementTypeWindow/XCUIElementTypeButton[-1]')[1].position).toBe(-1)
        expect(parseClassChain('**/XCUIElementTypeAny')[0].type).toBeUndefined()
    })

    it('reads the predicates of a step, in the order that they are written', () => {
        const [step] = parseClassChain('**/XCUIElementTypeTable[$type == \'XCUIElementTypeImage\' AND name == \'olala\'$][`value == \'peace\'`][$value == \'yolo\'$][10]')

        expect(step.predicates.map(({ kind, text }) => [kind, text])).toEqual([
            ['descendant', 'type == \'XCUIElementTypeImage\' AND name == \'olala\''],
            ['self', 'value == \'peace\''],
            ['descendant', 'value == \'yolo\'']
        ])
        expect(step.position).toBe(10)
    })

    it('reads the axes', () => {
        const axes = (chain: string) => parseClassChain(chain).map(({ axis, type }) => (type ? `${axis} ${type}` : axis))

        expect(axes('**/*/..')).toEqual(['descendant', 'parent'])
        expect(axes('../..')).toEqual(['parent', 'parent'])
        expect(axes('**/*/^XCUIElementTypeKey')).toEqual(['descendant', 'ancestor Key'])
        expect(axes('**/*/>*/<XCUIElementTypeKey/~*')).toEqual(['descendant', 'following', 'preceding Key', 'sibling'])
        expect(axes('^XCUIElementTypeGroup[1]')).toEqual(['ancestor Group'])
        expect(parseClassChain('**/*/..[`name == "B"`]')[1].predicates).toHaveLength(1)
    })

    it('reads a chain once', () => {
        expect(parseClassChain('**/XCUIElementTypeButton[`name == "once"`]')).toBe(parseClassChain('**/XCUIElementTypeButton[`name == "once"`]'))
    })

    it('forgets the chains that it read when there are too many', () => {
        const first = parseClassChain('**/XCUIElementTypeButton[1]')
        for (let at = 2; at < 510; at++) {
            parseClassChain(`**/XCUIElementTypeButton[${at}]`)
        }

        expect(parseClassChain('**/XCUIElementTypeButton[1]')).not.toBe(first)
        expect(parseClassChain('**/XCUIElementTypeButton[1]')).toEqual(first)
    })

    describe('a chain that can not be read', () => {
        it('says that the chain is empty', () => {
            expect(failure('')).toBe('The class chain "" is not valid: it is empty. A chain is one or more steps, such as "**/XCUIElementTypeButton"')
        })

        it('says where the chain goes wrong', () => {
            expect(failure('**/XCUIElementTypeButton/')).toContain('is not valid at the end: a step is missing')
            expect(failure('**/ XCUIElementTypeButton')).toContain('is not valid at position 4 (" XCUIElement"...): a chain has no spaces between its parts')
            expect(failure('XCUIElementTypeWindow[ 2 ]')).toContain('at position 23 (" 2 ]")')
        })

        it.each([
            ['/XCUIElementTypeWindow', 'a chain does not start with "/"'],
            ['//XCUIElementTypeWindow', 'a chain does not start with "/"'],
            ['XCUIElementTypeWindow/', 'a step is missing: a step is a type ("XCUIElementTypeButton") or "*"'],
            ['XCUIElementTypeWindow//*', 'a step is missing between two "/"'],
            ['XCUIElementTypeWindow*/*', 'a type has letters only'],
            ['XCUIElementType*', 'a type has letters only'],
            ['XCUIElementTypeButton2', 'a type has letters only'],
            [' XCUIElementTypeWindow', 'a chain has no spaces between its parts'],
            ['XCUIElementTypeWindow ', 'a chain has no spaces between its parts'],
            ['XCUIElementTypeWindow / *', 'a chain has no spaces between its parts'],
            ['XCUIElementTypeWindow[1] [`visible = 1`]', 'a chain has no spaces between its parts: after it comes "/"'],
            ['XCUIElementTypeWindow[2]]', 'after it comes "/" and the next step'],
            ['#id', 'a step is a type ("XCUIElementTypeButton") or "*"'],
            ['**', '"**" is only read as "**/", before a step'],
            ['***/XCUIElementTypeButton', '"**" is only read as "**/", before a step'],
            ['**/*/**', '"**" is only read as "**/", before a step'],
            ['**[1]/XCUIElementTypeWindow', '"**" is only read as "**/", before a step'],
            ['**/', 'a step is missing'],
            ['**/**/XCUIElementTypeButton', '"**/" is written once before a step'],
            ['XCUIElementTypeWindow/**/**/**/*', '"**/" is written once before a step']
        ])('the steps: %s', (chain, expected) => {
            expect(reason(chain)).toContain(expected)
        })

        it.each([
            ['XCUIElementTypeWindow[0]', 'the position "0" is not a whole number other than 0'],
            ['XCUIElementTypeWindow[-0]', 'the position "-0" is not a whole number other than 0'],
            ['XCUIElementTypeWindow[--1]', 'the position "--1" is not a whole number other than 0'],
            ['XCUIElementTypeWindow[1-]', 'the position "1-" is not a whole number other than 0'],
            ['XCUIElementTypeWindow[99999999999]', 'the position "99999999999" is not a whole number other than 0'],
            ['XCUIElementTypeWindow[1][1]', 'a step has one position'],
            ['XCUIElementTypeWindow[1][`visible = 1`]', 'a predicate comes before the position of its step'],
            ['XCUIElementTypeWindow[ 2 ]', 'a chain has no spaces between its parts: after "[" comes'],
            ['XCUIElementTypeWindow[1.5]', 'a position is a whole number without spaces'],
            ['XCUIElementTypeWindow[1', 'a position is a whole number without spaces'],
            ['XCUIElementTypeWindow[+1]', 'after "[" comes a predicate between backticks'],
            ['XCUIElementTypeWindow[a]', 'after "[" comes a predicate between backticks'],
            ['XCUIElementTypeWindow[]', 'after "[" comes a predicate between backticks'],
            ['XCUIElementTypeWindow[[2]', 'after "[" comes a predicate between backticks'],
            ['XCUIElementTypeWindow[visible = 1]', 'after "[" comes a predicate between backticks'],
            ['XCUIElementTypeWindow["Login"]', 'after "[" comes a predicate between backticks']
        ])('a position: %s', (chain, expected) => {
            expect(reason(chain)).toContain(expected)
        })

        it.each([
            ['XCUIElementTypeWindow[``]', 'the predicate is empty: it is written as [`name == "Login"`]'],
            ['XCUIElementTypeWindow[$$]', 'the predicate is empty: it is written as [$name == "Login"$]'],
            ['XCUIElementTypeWindow[`visible = 1]', 'the predicate that starts at position 22 has no end: it is written as [`...`]'],
            ['XCUIElementTypeWindow[$visible = 1]', 'has no end: it is written as [$...$], and a "$" in it is written twice'],
            ['XCUIElementTypeWindow[`visible = 1][`name = "bla"`]', 'the predicate ends with `]'],
            ['XCUIElementTypeWindow[`name = "bla```bla"`]', 'the predicate ends with `], and a "`" in the predicate is written twice'],
            ['XCUIElementTypeWindow[$name = "bla$$$bla"$]', 'the predicate ends with $], and a "$" in the predicate is written twice'],
            ['XCUIElementTypeWindow[ `visible = 1`]', 'a chain has no spaces between its parts'],
            ['XCUIElementTypeButton[`name == "x"` AND `label == "y"`]', 'the predicate ends with `]']
        ])('a predicate: %s', (chain, expected) => {
            expect(reason(chain)).toContain(expected)
        })

        it('says what is wrong with a predicate, with the place of the predicate in the chain', () => {
            expect(failure('**/XCUIElementTypeButton[`name ==`]')).toMatch(
                /^The class chain "\*\*\/XCUIElementTypeButton\[`name ==`\]" is not valid at position 25 \("\[`name ==`\]"\): its predicate can not be used\. The predicate string "name ==" is not valid at the end: /
            )
            expect(reason('**/XCUIElementTypeButton[$foo == "x"$]')).toContain('"foo" is not an attribute of an element')
            expect(reason('**/XCUIElementTypeButton[`name == $x`]')).toContain('a variable ("$name") is not supported')
            expect(reason('**/*[`elementType == 48`]')).toContain('Did you mean "type"?')
        })

        it('has the attributes of a predicate string, and says which ones are not supported', () => {
            expect(reason('**/XCUIElementTypeTextField[`hittable == 1`]')).toContain('the attribute "hittable" is not supported: XCUITest asks the device for it')
            expect(reason('**/XCUIElementTypeOther[$hittable == 1$][1]')).toContain('the attribute "hittable" is not supported')
            expect(reason('**/XCUIElementTypeTextField[`accessible == 1`]')).toContain('the attribute "accessible" is not supported yet: mobilecli does not return it')
            expect(reason('**/XCUIElementTypeTextField[`traits CONTAINS "x"`]')).toContain('the attribute "traits" is not supported yet')
        })

        it.each([
            ['**/XCUIElementTypeTextField/.', 'the parent is written with two dots: ".."'],
            ['**/XCUIElementTypeTextField/..[1]', 'the parent ("..") is one element and takes no position, only predicates'],
            ['**/XCUIElementTypeTextField/..XCUIElementTypeOther', 'the parent ("..") has no type'],
            ['**/XCUIElementTypeTextField/...', 'the parent ("..") has no type'],
            ['**/..', '".." (the parent) can not follow "**/"'],
            ['**/^*', '"^" (the ancestors) can not follow "**/"'],
            ['**/*/**/>*', '">" (the siblings after) can not follow "**/"'],
            ['**/<*', '"<" (the siblings before) can not follow "**/"'],
            ['**/~*', '"~" (the siblings) can not follow "**/"'],
            ['**/*/^', 'a step is missing'],
            ['**/*/^^*', 'a step is a type ("XCUIElementTypeButton") or "*"']
        ])('an axis: %s', (chain, expected) => {
            expect(reason(chain)).toContain(expected)
        })

        it.each([
            ['**/button', '"button" is not a type of an element. Did you mean "XCUIElementTypeButton"?'],
            ['**/Button', '"Button" is not a type of an element. Did you mean "XCUIElementTypeButton"?'],
            ['**/xcuielementtypebutton', '"xcuielementtypebutton" is not a type of an element. Did you mean "XCUIElementTypeButton"?'],
            ['XCUIElementTypeWindow/blabla', '"blabla" is not a type of an element. A type is written as in the page source, such as "XCUIElementTypeButton", and "*" is any type'],
            ['**/XCUIElementTypeCell/^XCUIElementTypeFoo', ' at position 25 ("XCUIElementT"...): "XCUIElementTypeFoo" is not a type of an element']
        ])('a type: %s', (chain, expected) => {
            expect(reason(chain)).toContain(expected)
        })

        it('does not take a type that WebDriverAgent does not know for "XCUIElementTypeOther", as Appium does without an error', () => {
            // measured: 39 elements for each of them with Appium, all of the type "XCUIElementTypeOther"
            expect(reason('**/XCUIElementTypeFoo')).toContain('"XCUIElementTypeFoo" is not a type of an element')
            expect(reason('**/XCUIElementTypebutton')).toContain('Did you mean "XCUIElementTypeButton"?')
            expect(reason('**/XCUIElementTypeany')).toContain('Did you mean "XCUIElementTypeAny"?')
        })
    })
})
