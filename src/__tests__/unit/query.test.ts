import {
  createURL,
  formatAppName,
  parseQuery,
  stringifyQuery,
} from '../../libs/utils'

const prototypeNames = ['constructor', 'toString', 'hasOwnProperty', '__proto__']

describe('query entries with Object prototype names', () => {
  test.each(prototypeNames)('parses a first %s entry as an own query value', (key) => {
    const url = createURL(`http://localhost/?${key}=%2Fdashboard`)
    const query = parseQuery(url.search.slice(1))

    expect(formatAppName(key)).toBe(key)
    expect(query[key]).toBe('%2Fdashboard')
    expect(Object.keys(query)).toEqual([key])
    expect(Object.getPrototypeOf(query)).toBe(Object.prototype)
    expect(Object.getOwnPropertyDescriptor(query, key)).toEqual({
      value: '%2Fdashboard',
      writable: true,
      enumerable: true,
      configurable: true,
    })
    expect(stringifyQuery(query)).toBe(`${key}=%2Fdashboard`)
  })

  test.each(prototypeNames)('preserves repeated %s query values and their order', (key) => {
    const search = `${key}=first&${key}=second&${key}`
    const query = parseQuery(search)

    expect(query[key]).toEqual(['first', 'second', null])
    expect(Object.keys(query)).toEqual([key])
    expect(Object.getPrototypeOf(query)).toBe(Object.prototype)
    expect(stringifyQuery(query)).toBe(search)
  })

  test.each(prototypeNames)('preserves a raw URL path for the valid app name %s', (name) => {
    const appName = formatAppName(name)
    const location = createURL(`http://localhost/?${appName}=%2Fdashboard`)
    const query = parseQuery(location.search.slice(1))

    expect(query[appName]).toBe('%2Fdashboard')
  })

  test('preserves ordinary duplicates, bare values and empty strings', () => {
    const search = 'item=first&item=second&bare&empty=&encoded=%2Fdashboard%3Fx%3D1'
    const query = parseQuery(search)

    expect(query).toEqual({
      item: ['first', 'second'],
      bare: null,
      empty: '',
      encoded: '%2Fdashboard%3Fx%3D1',
    })
    expect(stringifyQuery(query)).toBe(search)
  })

  test('preserves an empty query key and raw equals signs', () => {
    const search = '=empty&value=a=b&'
    const query = parseQuery(search)

    expect(query['']).toEqual(['empty', null])
    expect(query.value).toBe('a=b')
    expect(stringifyQuery(query)).toBe('=empty&&value=a=b')
  })

  test('retains the ordinary app URL read path', () => {
    const name = 'query-control'
    const location = createURL(`http://localhost/?${name}=%2Fdashboard%3Fx%3D1`)
    const query = parseQuery(location.search.slice(1))

    expect(query[name]).toBe('%2Fdashboard%3Fx%3D1')
  })
})
