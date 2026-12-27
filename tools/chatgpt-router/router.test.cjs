const { test } = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const path = require('node:path')
const { classify, identify, choose } = require('./policy.js')
const read = file => fs.readFileSync(path.join(__dirname, file), 'utf8')
for (const [prompt, expected] of [
  ['  ', undefined], ['Привіт!', 'simple'], ['Переклади лист', 'simple'],
  ['Please summarize this', 'simple'], ['Привіт, напиши код', 'regular'],
  ['Тести для редактора', 'regular'], ['Переклади ' + 'x'.repeat(700), 'regular'],
  ['Привіт, зроби аудит безпеки', 'complex'], ['deep research', 'complex'],
  ['x'.repeat(5100), 'complex']
]) test(prompt.slice(0,35), () => {
  const result = classify(prompt)
  assert.equal(result?.level, expected)
  assert.ok(!result?.models.includes('Astra'))
})
test('exact labels and duplicates', () => {
  assert.equal(identify('GPT-6.2 Sol'), 'Sol')
  for (const label of ['Upgrade to Sol','Sol $10','Sol Pro','Astra','Terra\nBuy']) {
    assert.equal(choose(classify('hi'), [{innerText:label}]), null)
  }
  assert.equal(choose(classify('hi'), [{innerText:'Luna'},{innerText:'Luna'}]), null)
})

// Run the actual content script against a local picker with controlled timers.
async function simulate(config = {}) {
  const listeners = {}, clicks = [], timers = []
  const listen = (key, fn) => { listeners[key] = fn }
  const chip = {}, host = {style:{},attachShadow:()=>({querySelector:()=>chip})}
  const base = {getClientRects:()=>[{}], closest:()=>null, getAttribute:()=>null}
  const field = {...base,innerText:'Переклади фразу',closest:s=>s==='form'?null:field}
  let open = false
  const button = {...base,innerText:config.from || 'GPT-6.3 Astra',
    getAttribute:key=>key==='aria-expanded'?String(open):'models',
    click(){open=!open; clicks.push('menu')}}
  const items = (config.labels || ['Upgrade','Terra','Sol']).map(label=>({
    ...base,innerText:label, matches:()=>false,querySelector:()=>null,
    closest:()=>label===config.disabled?{}:null,
    click(){ clicks.push(label);open=false;if(!config.ignore)button.innerText=label }
  }))
  const popup = {...base,querySelectorAll:()=>items,contains:()=>false}
  const document = {
    addEventListener:listen,createElement:()=>host,body:{append(){}},
    activeElement:field,hasFocus:()=>true,getElementById:()=>config.unlinked?null:popup,
    querySelectorAll:s=>s.startsWith('#')?[field]:s.startsWith('button')?[button]:open?[popup]:[]
  }
  const context = vm.createContext({
    window:{getSelection:()=>null,addEventListener:listen},document,location:{href:'local'},
    getComputedStyle:()=>({visibility:'visible'}),
    setTimeout(fn,ms){ if(ms===750) timers.push(fn); else {
      if(config.edit) field.innerText='Інший текст'
      if(config.navigate) context.location.href='another'
      fn()
    } },clearTimeout(){}
  })
  for (const file of ['policy.js','content.js']) vm.runInContext(read(file),context)
  if(config.manual) listeners.click({isTrusted:true,target:{closest:()=>button}})
  if(config.ime) listeners.compositionstart()
  listeners.input({target:field,isTrusted:true})
  timers.forEach(fn=>fn())
  await new Promise(resolve=>setImmediate(resolve))
  return {clicks, status:chip.textContent, open}
}
test('verified model switch',async()=>{
  const result=await simulate()
  assert.deepEqual(result.clicks,['menu','Terra'])
  assert.match(result.status,/✓ Terra/)
})
test('disabled option skipped',async()=>assert.deepEqual((await simulate({disabled:'Terra'})).clicks,['menu','Sol']))
test('manual and IME take priority',async()=>{
  for(const config of [{manual:true},{ime:true},{from:'Unknown'}]) assert.deepEqual((await simulate(config)).clicks,[])
})
test('no false confirmation',async()=>assert.match((await simulate({ignore:true})).status,/Перевір/))
test('reject unrelated menu and paid choices',async()=>{
  for(const config of [{unlinked:true},{labels:['Astra','Buy Terra']}]) {
    const result=await simulate(config)
    assert.deepEqual(result.clicks,['menu','menu'])
    assert.equal(result.open,false)
  }
})
test('navigation cancels selection',async()=>assert.deepEqual((await simulate({navigate:true})).clicks,['menu']))
test('stale draft cancels selection',async()=>assert.deepEqual((await simulate({edit:true})).clicks,['menu','menu']))
test('restricted scope',()=>{
  const manifest=JSON.parse(read('manifest.json'))
  assert.deepEqual(manifest.content_scripts[0].matches,['https://chatgpt.com/*'])
  assert.equal(manifest.permissions,undefined)
  for(const file of manifest.content_scripts[0].js) assert.doesNotMatch(read(file),/fetch\(|XMLHttpRequest|localStorage|\.submit\(|sendBeacon|WebSocket/)
})
