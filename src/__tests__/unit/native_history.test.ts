import {
  workerAudit,
  restoreWorker,
} from './native_history_platform'
import {
  rewriteConsole,
  releaseConsole,
  jestConsoleError,
} from '../common/initial'
import microApp from '../..'

const initialPath = '/#/sub/pageC'
const targetPath = '/?host=1#/sub/pageB'
const childHTML = `
  <!doctype html>
  <html>
    <head></head>
    <body>
      <span data-route-view></span>
      <span data-popstate-count>0</span>
      <span data-hashchange-count>0</span>
      <span data-popstate-state></span>
      <script>
        document.querySelector('[data-route-view]').textContent =
          location.pathname + location.search + location.hash;
        window.addEventListener('popstate', function (event) {
          document.querySelector('[data-route-view]').textContent =
            location.pathname + location.search + location.hash;
          var count = document.querySelector('[data-popstate-count]');
          count.textContent = String(Number(count.textContent) + 1);
          document.querySelector('[data-popstate-state]').textContent =
            JSON.stringify(event.state);
        });
        window.addEventListener('hashchange', function () {
          var count = document.querySelector('[data-hashchange-count]');
          count.textContent = String(Number(count.textContent) + 1);
        });
      </script>
    </body>
  </html>
`

interface MountedChild {
  view: Element
  popstateCount: Element
  hashchangeCount: Element
  state: Element
}

describe('native router browser history', () => {
  let sequence = 0
  let appName = ''
  let container: HTMLDivElement | null = null
  const originalPath = location.pathname + location.search + location.hash

  beforeAll(() => {
    rewriteConsole()
    microApp.start({ fetch: async () => childHTML })
  })

  beforeEach(() => {
    // Browser entries can predate the framework's history-method patch.
    History.prototype.replaceState.call(window.history, null, '', initialPath)
  })

  afterEach(async () => {
    jest.useRealTimers()
    if (appName) await microApp.unmountApp(appName, { destroy: true })
    container?.remove()
    container = null
    appName = ''
  })

  afterAll(() => {
    History.prototype.replaceState.call(window.history, null, '', originalPath)
    expect(workerAudit.constructorCalls).toBe(0)
    restoreWorker()
    releaseConsole()
  })

  async function mountChild (attributes: Record<string, string>): Promise<MountedChild> {
    appName = `native-history-${++sequence}`
    container = document.createElement('div')
    document.body.appendChild(container)
    expect(await microApp.renderApp({
      name: appName,
      url: `https://child.example/${appName}/`,
      container,
      ...attributes,
    })).toBe(true)
    expect(microApp.getActiveApps()).toContain(appName)
    expect(jestConsoleError).not.toHaveBeenCalled()

    const child = {
      view: container.querySelector('[data-route-view]')!,
      popstateCount: container.querySelector('[data-popstate-count]')!,
      hashchangeCount: container.querySelector('[data-hashchange-count]')!,
      state: container.querySelector('[data-popstate-state]')!,
    }
    expect(child.view.textContent).toBe(initialPath)
    expect(child.popstateCount.textContent).toBe('0')
    return child
  }

  function restoreBrowserEntry (state: unknown, onlyForBrowser = false): void {
    History.prototype.replaceState.call(window.history, state, '', targetPath)
    const event = new PopStateEvent('popstate', { state }) as PopStateEvent & {
      onlyForBrowser?: boolean
    }
    if (onlyForBrowser) event.onlyForBrowser = true
    window.dispatchEvent(event)
  }

  async function waitForRoute (): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 25))
  }

  function expectRestored (child: MountedChild, state: unknown): void {
    expect(child.view.textContent).toBe(targetPath)
    expect(child.popstateCount.textContent).toBe('1')
    expect(child.hashchangeCount.textContent).toBe('1')
    expect(child.state.textContent).toBe(JSON.stringify(state))
  }

  const nativeAttributes: Array<Record<string, string>> = [
    { 'router-mode': 'native' },
    { 'disable-memory-router': 'true' },
  ]

  describe.each(nativeAttributes)('with %o', (attributes) => {
    test.each(['empty', 'host-key', 'other-app'])('restores a %s browser state without this app metadata', async (kind) => {
      const child = await mountChild(attributes)
      const state = kind === 'empty'
        ? {}
        : kind === 'host-key'
          ? { key: 'host-route-entry' }
          : { __MICRO_APP_STATE__: { other: { fullPath: '/other', state: null, mode: 'native' } } }

      restoreBrowserEntry(state)
      await waitForRoute()
      // Child state is scoped; base-router state remains on the raw history.
      expectRestored(child, null)
      expect(window.history.state).toEqual(state)
      expect(window.history.state.__MICRO_APP_STATE__?.[appName]).toBeUndefined()
      expect(location.pathname + location.search + location.hash).toBe(targetPath)
    })

    test('preserves an entry with null state', async () => {
      const child = await mountChild(attributes)
      restoreBrowserEntry(null)
      await waitForRoute()
      expectRestored(child, null)
    })

    test('preserves an entry owned by this app', async () => {
      const child = await mountChild(attributes)
      const childState = { child: 'route-entry' }
      const state = {
        __MICRO_APP_STATE__: { [appName]: { fullPath: targetPath, state: childState, mode: 'native' } },
      }
      restoreBrowserEntry(state)
      await waitForRoute()
      expectRestored(child, childState)
      expect(window.history.state).toEqual(state)
    })
  })

  test('preserves an owned native-scope entry', async () => {
    const child = await mountChild({ 'router-mode': 'native-scope' })
    const childState = { child: 'scoped-entry' }
    restoreBrowserEntry({
      __MICRO_APP_STATE__: { [appName]: { fullPath: targetPath, state: childState, mode: 'native-scope' } },
    })
    await waitForRoute()
    expectRestored(child, childState)
  })

  test('does not forward browser-only events', async () => {
    const child = await mountChild({ 'router-mode': 'native' })
    restoreBrowserEntry({ key: 'host-route-entry' }, true)
    await waitForRoute()
    expect(child.view.textContent).toBe(initialPath)
    expect(child.popstateCount.textContent).toBe('0')
    expect(child.hashchangeCount.textContent).toBe('0')
  })

  test('releases the history listener when the app is destroyed', async () => {
    const child = await mountChild({ 'router-mode': 'native' })
    await microApp.unmountApp(appName, { destroy: true })
    expect(microApp.getActiveApps()).not.toContain(appName)
    appName = ''
    restoreBrowserEntry({ key: 'host-route-entry' })
    await waitForRoute()
    expect(child.popstateCount.textContent).toBe('0')
  })

  test('honors router-event-delay for a host-owned native entry', async () => {
    const child = await mountChild({ 'router-mode': 'native', 'router-event-delay': '10' })
    const state = { key: 'delayed-host-entry' }
    jest.useFakeTimers()
    try {
      restoreBrowserEntry(state)
      jest.advanceTimersByTime(9)
      expect(child.popstateCount.textContent).toBe('0')
      jest.advanceTimersByTime(1)
      expectRestored(child, null)
    } finally {
      jest.useRealTimers()
    }
  })
})
