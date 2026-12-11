import { Worker } from 'worker_threads'

const originalWorker = Object.getOwnPropertyDescriptor(window, 'Worker')

export const workerAudit = {
  originalType: typeof window.Worker,
  bridgeInstalled: typeof window.Worker === 'undefined',
  constructorCalls: 0,
}

// JSDOM has no Web Worker. This uncalled Node constructor only lets the SDK
// initialize its Worker proxy; these tests do not exercise Worker behavior.
if (workerAudit.bridgeInstalled) {
  Object.defineProperty(window, 'Worker', {
    configurable: true,
    writable: true,
    value: new Proxy(Worker, {
      construct () {
        workerAudit.constructorCalls++
        throw new Error('Classic script tests must not construct a Worker')
      },
    }),
  })
}

export function restoreWorker (): void {
  if (originalWorker) Object.defineProperty(window, 'Worker', originalWorker)
  else Reflect.deleteProperty(window, 'Worker')
}
