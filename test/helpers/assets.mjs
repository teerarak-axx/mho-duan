// ASSETS จำลอง (Workers Static Assets binding): คืน Response ที่ "แก้ header ไม่ได้" เหมือนของจริง
// - fetch() ของ Node (undici) คืน Response ที่ headers เป็น immutable ตามสเปก; ใช้ data: URL ไม่ต้องใช้เครือข่าย
// - Response.redirect() ก็ immutable เช่นกัน
// ทั้งสองชนิดคือสิ่งที่ทำให้ applyCachePolicy เดิมโยน "TypeError: Can't modify immutable headers" (N1)

const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

export const immutableFetchResponse = () => fetch(`data:image/png;base64,${PNG_1X1}`)
export const immutableRedirect = (location = 'https://assets.test/x', status = 302) => Response.redirect(location, status)

export async function assertImmutable(res, assert) {
  assert.throws(() => res.headers.set('X-Test', '1'), TypeError, 'ตัวอย่างนี้ต้องแก้ header ไม่ได้จริง ไม่เช่นนั้นเทสต์ไม่พิสูจน์อะไร')
}

// routes: { '/path': () => Response }  ; path ที่ไม่มี = 404
export function fakeAssets(routes) {
  const calls = []
  return {
    calls,
    async fetch(request) {
      const url = new URL(request.url)
      calls.push(`${request.method} ${url.pathname}`)
      const make = routes[url.pathname]
      return make ? make() : new Response('Not Found', { status: 404 })
    },
  }
}
