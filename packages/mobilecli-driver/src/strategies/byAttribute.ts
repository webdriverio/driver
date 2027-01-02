import { ACCESSIBILITY_ID, ANDROID, CLASS_NAME, ID, IOS, type FULL_TREE_STRATEGIES, type Platform } from '../constants.js'
import type { TreeNode } from '../tree.js'
import type { Strategy } from './index.js'

/**
 * `accessibility id`, `id` and `class name`: the strategies that match one
 * element at a time, by its own fields, in the UI tree of mobilecli.
 */

/**
 * a strategy that matches one element at a time, by its own fields
 */
export type TreeStrategy = Exclude<Strategy, typeof FULL_TREE_STRATEGIES[number]>

type Matcher = (node: TreeNode, value: string) => boolean

/**
 * what Appium calls the `name` of an iOS element: the accessibility
 * identifier, or the label of an element without one
 */
const matchesIOSName: Matcher = (node, value) => (
    node.name === value ||
    node.identifier === value ||
    (node.name === undefined && node.identifier === undefined && node.label === value)
)

/**
 * How a selector strategy matches an element, per platform. The strategies
 * mean what they mean in Appium, so that a selector finds the same element
 * with both.
 */
const MATCHERS: Record<Platform, Record<TreeStrategy, Matcher>> = {
    ios: {
        [ACCESSIBILITY_ID]: matchesIOSName,
        [ID]: matchesIOSName,
        /**
         * `XCUIElementTypeButton` and `Button`
         */
        [CLASS_NAME]: (node, value) => node.type === value || `XCUIElementType${node.type}` === value
    },
    android: {
        [ACCESSIBILITY_ID]: (node, value) => node.label === value,
        /**
         * the whole resource id (`com.example:id/login`) or only its name
         * (`login`)
         */
        [ID]: (node, value) => node.identifier === value || Boolean(node.identifier?.endsWith(`:id/${value}`)),
        [CLASS_NAME]: (node, value) => node.type === value
    }
}

/**
 * Find the elements that a selector matches, in the order of the dump
 * (depth first, a parent before its children).
 * @param nodes     where to search: these elements and everything below them
 * @param platform  the platform of the device, as mobilecli names it
 * @param using     selector strategy
 * @param value     selector
 */
export function findNodes (nodes: TreeNode[], platform: string, using: TreeStrategy, value: string): TreeNode[] {
    const matches = MATCHERS[platform === ANDROID ? ANDROID : IOS][using]
    const found: TreeNode[] = []
    const visit = (node: TreeNode) => {
        if (matches(node, value)) {
            found.push(node)
        }
        node.children?.forEach(visit)
    }
    nodes.forEach(visit)
    return found
}
