import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const load = name => import('data:text/javascript;base64,' + readFileSync('functions/'+name+'.js').toString('base64'))
const middleware=await load('_middleware')
const health=await load('api/health')
for (const [method,expected] of [['GET',200],['HEAD',200],['OPTIONS',204],['POST',405]]) {
  let calls=0
  const request=new Request('https://globallcloud.com/api/health',{method,headers:{origin:'https://fixture.invalid'}})
  const response=await middleware.onRequest({request,env:{},next(){calls++;return health.onRequest({request})}})
  assert.equal(calls,1)
  assert.equal(response.status,expected)
  assert.match(response.headers.get('cache-control'),/no-store/)
  assert.equal(response.headers.get('access-control-allow-origin'),null)
  assert.equal(response.headers.get('x-content-type-options'),'nosniff')
  if (method==='GET'){
    const body=await response.json()
    assert.equal(body.ok,true)
    assert.equal(body.service,'globall-cloud')
    assert.equal(body.edge,'ok')
    assert.equal(body.request_id,response.headers.get('x-request-id'))
    assert.ok(body.latency_ms>=0)
    assert.deepEqual(Object.keys(body).sort(),['edge','latency_ms','ok','request_id','service','timestamp'])
  } else assert.equal(await response.text(),'')
}
const quick=await middleware.onRequest({request:new Request('https://globallcloud.com/health'),env:{},
  next(){throw Error('Lightweight liveness must be independent of the API route')}})
assert.equal((await quick.json()).ok,true)
console.log('✓ Edge liveness and the Pages health route are independent and return only public status.')
