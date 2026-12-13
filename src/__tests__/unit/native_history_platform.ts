import { Worker } from 'worker_threads'

const originalWorker = Object.getOwnPropertyDescriptor(window, 'Worker')

export const workerAudit = {
  originalType: typeof window.Worker,
  bridgeInstalled: typeof window.Worker === 'undefined',
  constructorCalls: 0,
}

// JSDOM lacks Web Worker. The real Node constructor only lets the SDK initialize
// its Worker proxy; any unexpected thread construction must fail these tests.
if (workerAudit.bridgeInstalled) {
  Object.defineProperty(window, 'Worker', {
    configurable: true,
    writable: true,
    value: new Proxy(Worker, {
      construct () {
        workerAudit.constructorCalls++
        throw new Error('Native history tests must not construct a Worker')
      },
    }),
  })
}

export function restoreWorker (): void {
  if (originalWorker) Object.defineProperty(window, 'Worker', originalWorker)
  else Reflect.deleteProperty(window, 'Worker')
}
