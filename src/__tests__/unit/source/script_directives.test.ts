import { workerAudit, restoreWorker } from './script_directives_platform'
import type { AppInterface, ScriptSourceInfo } from '@micro-app/types'
import CreateApp, { appInstanceMap } from '../../../create_app'
import globalEnv, { initGlobalEnv } from '../../../libs/global_env'
import WithSandbox from '../../../sandbox/with'
import { runScript } from '../../../source/scripts'

declare global {
  interface Window {
    __DIRECTIVE_RESULT__?: boolean
    __DIRECTIVE_RUNS__?: number
  }
}

type Scene = {
  app: AppInterface
  sandbox: WithSandbox
  container: HTMLElement
}

let sequence = 0
let current: Scene | undefined
const address = 'http://localhost/classic-directive-probe.js'
const resultCode = 'window.__DIRECTIVE_RESULT__ = (function () { return this === undefined; })();'

async function createScene (): Promise<Scene> {
  const name = `classic-directive-${++sequence}`
  const url = 'http://localhost/child/'
  const container = document.createElement('div')
  container.innerHTML = '<micro-app-head></micro-app-head><micro-app-body></micro-app-body>'
  document.body.appendChild(container)
  const app = Object.assign(Object.create(CreateApp.prototype), {
    name,
    url,
    container,
    useSandbox: true,
    iframe: false,
    inline: false,
    fiber: false,
    isPrefetch: false,
    isPrerender: false,
    routerMode: 'pure',
    source: { scripts: new Set(), links: new Set(), html: '' },
  }) as AppInterface
  appInstanceMap.set(name, app as CreateApp)
  const sandbox = new WithSandbox(name, url)
  app.sandBox = sandbox
  await sandbox.sandboxReady
  sandbox.start({
    umdMode: false,
    baseroute: '',
    defaultPage: '/',
    disablePatchRequest: true,
  })
  sandbox.actionsBeforeExecScripts(container, () => {
    throw new Error('Unexpected UMD hook in a classic script fixture')
  })
  current = { app, sandbox, container }
  return current
}

function scriptInfo (app: AppInterface, code: string): ScriptSourceInfo {
  return {
    code,
    isExternal: true,
    appSpace: {
      [app.name]: {
        attrs: new Map(),
        module: false,
        inline: false,
        defer: false,
        async: false,
      },
    },
  } as ScriptSourceInfo
}

beforeAll(() => {
  initGlobalEnv()
})

afterAll(() => {
  restoreWorker()
  expect(workerAudit.constructorCalls).toBe(0)
})

afterEach(async () => {
  if (current) {
    const scene = current
    current = undefined
    try {
      scene.sandbox.stop({
        umdMode: false,
        keepRouteState: false,
        destroy: true,
        clearData: true,
      })
    } finally {
      appInstanceMap.delete(scene.app.name)
      scene.container.remove()
    }
  }
  await new Promise(resolve => setTimeout(resolve, 0))
  delete globalEnv.rawWindow.__MICRO_APP_PROXY_WINDOW__
})

describe('with classic script directives', () => {
  test.each([
    ['double quotes', '"use strict";\n'],
    ['single quotes', "'use strict';\n"],
    ['leading comment', '/* original child comment */\n"use strict";\n'],
    ['another directive', '"custom directive";\n"use strict";\n'],
    ['leading BOM', '\uFEFF"use strict";\n'],
  ])('preserves strict mode with %s', async (_name, prefix) => {
    const scene = await createScene()
    runScript(address, scene.app, scriptInfo(scene.app, prefix + resultCode))
    expect(scene.sandbox.proxyWindow.__DIRECTIVE_RESULT__).toBe(true)
  })

  test('keeps a script without a directive in sloppy mode', async () => {
    const scene = await createScene()
    runScript(address, scene.app, scriptInfo(scene.app, resultCode))
    expect(scene.sandbox.proxyWindow.__DIRECTIVE_RESULT__).toBe(false)
  })

  test('does not promote a later string expression to a directive', async () => {
    const scene = await createScene()
    const code = 'void 0;\n"use strict";\n' + resultCode
    runScript(address, scene.app, scriptInfo(scene.app, code))
    expect(scene.sandbox.proxyWindow.__DIRECTIVE_RESULT__).toBe(false)
  })

  test('keeps an escaped strict-looking string non-strict', async () => {
    const scene = await createScene()
    const code = '"use\\x20strict";\n' + resultCode
    runScript(address, scene.app, scriptInfo(scene.app, code))
    expect(scene.sandbox.proxyWindow.__DIRECTIVE_RESULT__).toBe(false)
  })

  test('preserves strict mode when the parsed function is reused', async () => {
    const scene = await createScene()
    const info = scriptInfo(scene.app, '"use strict";\n' + resultCode + '\nwindow.__DIRECTIVE_RUNS__ = (window.__DIRECTIVE_RUNS__ || 0) + 1;')
    runScript(address, scene.app, info)
    const parsed = info.appSpace[scene.app.name].parsedFunction
    runScript(address, scene.app, info)
    expect(info.appSpace[scene.app.name].parsedFunction).toBe(parsed)
    expect(scene.sandbox.proxyWindow.__DIRECTIVE_RESULT__).toBe(true)
    expect(scene.sandbox.proxyWindow.__DIRECTIVE_RUNS__).toBe(2)
  })

  test('keeps cached non-strict scripts non-strict', async () => {
    const scene = await createScene()
    const info = scriptInfo(scene.app, resultCode + '\nwindow.__DIRECTIVE_RUNS__ = (window.__DIRECTIVE_RUNS__ || 0) + 1;')
    runScript(address, scene.app, info)
    const parsed = info.appSpace[scene.app.name].parsedFunction
    runScript(address, scene.app, info)
    expect(info.appSpace[scene.app.name].parsedFunction).toBe(parsed)
    expect(scene.sandbox.proxyWindow.__DIRECTIVE_RESULT__).toBe(false)
    expect(scene.sandbox.proxyWindow.__DIRECTIVE_RUNS__).toBe(2)
  })

  test('keeps the script address on a strict child error', async () => {
    const scene = await createScene()
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const code = '"use strict";\n' + resultCode + '\nthrow new Error("classic source marker");'
    try {
      let error: Error | undefined
      try {
        runScript(address, scene.app, scriptInfo(scene.app, code))
      } catch (caught) {
        error = caught as Error
      }
      expect(error?.message).toBe('classic source marker')
      expect(error?.stack).toContain(address)
      expect(scene.sandbox.proxyWindow.__DIRECTIVE_RESULT__).toBe(true)
    } finally {
      warn.mockRestore()
    }
  })
})
