/**
 * An element of `device.dump.ui`, see `ScreenElement` in
 * `mobilecli/types/screen.go`. mobilecli leaves a field out if it has no
 * value, and a state if it has its default (`enabled` is only there when
 * `false`, `checked`, `selected` and `clickable` only when `true`).
 */
export interface TreeNode {
    /**
     * `@eN`, the position in the dump. Only valid for that dump.
     */
    ref?: string
    /**
     * iOS: the element type without `XCUIElementType`, e.g. `Button`.
     * Android: the class, e.g. `android.widget.Button`.
     */
    type: string
    /**
     * iOS: accessibility label. Android: `content-desc`.
     */
    label?: string
    text?: string
    /**
     * iOS: the accessibility identifier, or the label if there is none
     */
    name?: string
    value?: string
    /**
     * Android: the position of a slider or progress bar
     */
    range?: { current: number }
    placeholder?: string
    /**
     * iOS: accessibility identifier. Android: `resource-id`.
     */
    identifier?: string
    key?: string
    rect: {
        x: number
        y: number
        width: number
        height: number
    }
    /**
     * only there if mobilecli knows it
     */
    visible?: boolean
    focused?: boolean
    enabled?: boolean
    checked?: boolean
    selected?: boolean
    clickable?: boolean
    /**
     * Android only, from mobilecli 1.0.30: only there when true, `visible`
     * only when false
     */
    checkable?: boolean
    focusable?: boolean
    longClickable?: boolean
    password?: boolean
    scrollable?: boolean
    /**
     * Android only, from mobilecli 1.0.30: the package of the app the
     * element belongs to
     */
    package?: string
    children?: TreeNode[]
}

/**
 * the result of `device.dump.ui`, without `elements` if the screen is empty
 */
export interface DumpResult {
    elements?: TreeNode[]
}

/**
 * An element is visible if mobilecli says so, or else if it has a size. It
 * is `isVisible` of Mobilewright (`elementToViewNode` in its
 * `driver-mobilecli`).
 */
export function isNodeVisible (node: TreeNode) {
    return typeof node.visible === 'boolean' ? node.visible : node.rect.width > 0 && node.rect.height > 0
}

/**
 * Whether a part of an element is on a screen of this size. The UI tree of
 * iOS also has the elements that are scrolled away.
 */
export function isNodeOnScreen ({ rect }: TreeNode, screen: { width: number, height: number }) {
    return rect.x < screen.width && rect.y < screen.height && rect.x + rect.width > 0 && rect.y + rect.height > 0
}

/**
 * mobilecli only sends `enabled` for an element that is not
 */
export function isNodeEnabled (node: TreeNode) {
    return node.enabled !== false
}

/**
 * The text of an iOS element: its text, else its label, else its value. It is
 * `locator.getText()` of Mobilewright. Android has its own rule in `getElementText`.
 */
export function getNodeText (node: TreeNode) {
    return [node.text, node.label, node.value].find((candidate) => typeof candidate === 'string' && candidate !== '') || ''
}

/**
 * The value of an element, an empty string if it has none. It is
 * `locator.getValue()` of Mobilewright, the same on iOS and Android.
 */
export function getNodeValue (node: TreeNode): string {
    return typeof node.value === 'string' ? node.value : ''
}
