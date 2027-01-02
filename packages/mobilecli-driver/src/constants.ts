export const PACKAGE_NAME = '@wdio/mobilecli-driver'

/**
 * where `mobilecli server start` listens by default
 */
export const DEFAULT_PROTOCOL = 'http'
export const DEFAULT_HOSTNAME = 'localhost'
export const DEFAULT_PORT = 12000

/**
 * the server has one JSON-RPC endpoint
 */
export const RPC_ENDPOINT = 'rpc'

/**
 * How long one call to the server may take. The first call to a device can
 * be slow: the server installs and starts its agent on the device.
 */
export const DEFAULT_REQUEST_TIMEOUT = 120000

/**
 * how often a call is sent again after the server closed the connection
 * without an answer
 */
export const CLOSED_CONNECTION_RETRIES = 2

/**
 * The driver always is in the native app: it has no web views yet. They are
 * for a later slice, with `page.ts` of Mobilewright as the reference.
 */
export const NATIVE_CONTEXT = 'NATIVE_APP'

/**
 * the platform names of mobilecli and how WebdriverIO capabilities spell them
 */
export const PLATFORM_NAMES: Record<string, string> = {
    ios: 'iOS',
    android: 'Android'
}

/**
 * the platforms of a device, as mobilecli names them
 */
export const ANDROID = 'android'
export const IOS = 'ios'
export type Platform = typeof ANDROID | typeof IOS

/**
 * The selector strategies that the driver can match in the UI tree of
 * mobilecli. mobilecli has no element search of its own. `xpath` is matched
 * in the full tree, see `fullTree.ts`.
 */
export const ACCESSIBILITY_ID = 'accessibility id'
export const ID = 'id'
export const CLASS_NAME = 'class name'
export const XPATH = 'xpath'
export const ANDROID_UIAUTOMATOR = '-android uiautomator'
export const IOS_PREDICATE_STRING = '-ios predicate string'
export const IOS_CLASS_CHAIN = '-ios class chain'
export const SUPPORTED_STRATEGIES = [ACCESSIBILITY_ID, ID, CLASS_NAME, XPATH, ANDROID_UIAUTOMATOR, IOS_PREDICATE_STRING, IOS_CLASS_CHAIN] as const

/**
 * the strategies of one platform: on the other one the driver does not
 * support them, as Appium
 */
export const PLATFORM_STRATEGIES: Record<string, Platform> = {
    [ANDROID_UIAUTOMATOR]: ANDROID,
    [IOS_PREDICATE_STRING]: IOS,
    [IOS_CLASS_CHAIN]: IOS
}

/**
 * the strategy that WebdriverIO sends a class with that it does not know
 * the start of, see `toTreeSelector`
 */
export const CSS_SELECTOR = 'css selector'

/**
 * the strategies that are matched in the full tree (`fullTree.ts`), and
 * not element by element in the UI tree of mobilecli
 */
export const FULL_TREE_STRATEGIES = [XPATH, ANDROID_UIAUTOMATOR, IOS_PREDICATE_STRING, IOS_CLASS_CHAIN] as const

/**
 * whether a strategy is matched in the full tree, see `FULL_TREE_STRATEGIES`
 */
export const isFullTreeStrategy = (using: string | undefined): using is typeof FULL_TREE_STRATEGIES[number] => (
    (FULL_TREE_STRATEGIES as readonly (string | undefined)[]).includes(using)
)

/**
 * What a user can change with the capability `mobilecli:options`, and what
 * it is without it. `MobilecliOptions` in `capabilities.ts` says what every
 * setting does. `actionTimeout` and `pollInterval` are not here: without
 * them the driver uses `waitforTimeout` and `waitforInterval` of
 * WebdriverIO, see `getWaitOptions`. Neither is `typingFrequency`: without
 * it mobilecli picks the speed, see `textParams`. `stillScreenshots` and
 * `scrollIntoViewScreenshots` are a switch, not a time.
 */
export const DEFAULT_SETTINGS = {
    /**
     * the time between two looks at the screen that have to show an element
     * at the same place, as in Mobilewright
     */
    stabilityDelay: 50,
    /**
     * how long a look at the screen counts as the first of these two
     */
    stabilityWindow: 1000,
    /**
     * How long a look at the screen is as good as a new one. WebdriverIO
     * finds an element and sends the command for it a few ms later: the
     * command then uses what the find saw.
     */
    screenFreshTime: 100,
    /**
     * How often a find may search the same selector in one look at the
     * screen. WebdriverIO searches a second time right after its wait found
     * the element. More often is a wait, which needs a new look every time.
     */
    maxSearchesPerScreen: 2,
    /**
     * how long the driver waits for a tapped element to get the focus
     * before it types with `device.io.text`
     */
    focusTimeout: 3000,
    /**
     * How long `device.io.keyboard.hide` may take: the first one in an app
     * can be slow, and the server gives the method 60 seconds.
     */
    keyboardTimeout: 60000,
    /**
     * How long the install of an app may take. The server gives up after 3
     * minutes, so that its error is the one the user sees.
     */
    installTimeout: 190000,
    /**
     * How long the driver waits until the app of `mobilecli:app` is in the
     * foreground after it was started, as in Mobilewright
     */
    appLaunchTimeout: 20000,
    /**
     * Whether a screenshot waits until the screen holds still, see
     * `waitForStillScreenIfNeeded`. Off, as with Appium: a screenshot
     * shows the screen as it is.
     */
    stillScreenshots: false,
    /**
     * Whether the screenshot of an element scrolls it fully into view first,
     * see `takeElementScreenshot`. On, as the WebDriver spec says, where
     * XCUITest and UiAutomator2 do not scroll.
     */
    scrollIntoViewScreenshots: true
}

/**
 * How long a command waits for its element and how long it waits between
 * two looks at the screen, if neither `mobilecli:options` nor WebdriverIO
 * (`waitforTimeout`, `waitforInterval`) says so. Both have these defaults
 * in WebdriverIO and in Mobilewright.
 */
export const DEFAULT_WAIT_TIMEOUT = 5000
export const DEFAULT_WAIT_INTERVAL = 100

/**
 * what to do when the mobilecli server can not be reached
 */
export const SERVER_HINT = 'Add "mobilecli" to the services in your config to start the server for the test run, or start it yourself with "mobilecli server start".'

/**
 * the host names of a mobilecli server on this machine, the only server
 * for which the driver can check that mobilecli is installed
 */
export const LOCAL_HOSTNAMES = ['localhost', '127.0.0.1', '::1', '[::1]']
