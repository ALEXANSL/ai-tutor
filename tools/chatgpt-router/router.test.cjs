const { test } = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const path = require('node:path')
const { classify, identify } = require('./policy.js')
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
test('only exact model labels are recognized', () => {
  assert.equal(identify('GPT-6.2 Sol'), 'Sol')
  assert.equal(identify('Astra'), 'Astra')
  for (const label of ['Upgrade to Sol','Sol $10','Sol Pro','Terra\nBuy','Unknown']) assert.equal(identify(label), null)
})

// Run the real content script against a focus-taking native picker. Event
// capture order matches the browser: pointerdown/keydown before the menu opens.
function simulate(config = {}) {
  const listeners = {}, timers = new Map(), clicks = [], focus = []
  const listen = (type, fn) => (listeners[type] ??= []).push(fn)
  const dispatch = (type, target, extra = {}) =>
    (listeners[type] ?? []).forEach(fn=>fn({ type, target, isTrusted:true, ...extra }))
  let id = 0, open = false, attached = !!config.attachment, replaced = false
  const chip = {}, chooseButton = {}, toggle = {}
  const host = {style:{},attachShadow:()=>({querySelector:s=>s==='span'?chip:s==='#choose'?chooseButton:toggle})}
  const base = {getClientRects:()=>[{}], closest:()=>null, getAttribute:()=>null}
  const form = {querySelector:()=>attached ? {} : null}
  const field = {...base,innerText:config.text ?? 'Переклади фразу',closest:s=>s==='form'?form:s.startsWith('#')?field:null,
    focus(){focus.push('editor');document.activeElement=field;dispatch('focusin',field)}}
  const button = {...base,innerText:config.from || 'GPT-6.3 Astra',
    getAttribute:key=>key==='aria-expanded'?String(open):null,
    closest:s=>s.startsWith('button')?button:config.disabled?{}:null,
    click(){clicks.push('synthetic menu click');open=true;document.activeElement=popup},
    focus(){focus.push('picker');document.activeElement=button;dispatch('focusin',button)}}
  const popup = {...base,querySelectorAll:()=>[],contains:()=>false}
  const document = {
    addEventListener:listen,createElement:()=>host,body:{append(){}},
    activeElement:field,hasFocus:()=>true,hidden:false,
    querySelectorAll:s=>s.startsWith('#')?(replaced?[]:[field]):s.startsWith('button')?(config.ambiguous?[button,button]:[button]):open?[popup]:[],
  }
  const context = vm.createContext({
    window:{addEventListener:listen},document,location:{href:'local'},
    getComputedStyle:()=>({visibility:'visible'}),
    setTimeout(fn){timers.set(++id,fn);return id},clearTimeout(n){timers.delete(n)}
  })
  for (const file of ['policy.js','content.js']) vm.runInContext(read(file),context)
  const tick = () => { for(const [n,fn] of [...timers]) {timers.delete(n);fn()} }
  const input = text => {field.innerText=text;dispatch('input',field)}
  const manual = type => {
    dispatch(type,button,type==='keydown'?{key:'ArrowDown'}:{})
    open=true;document.activeElement=popup
  }
  return {chip,chooseButton,toggle,clicks,focus,document,field,button,dispatch,input,tick,manual,
    navigate(){context.location.href='another'},
    replace(){replaced=true},
    attach(){attached=true},
    get open(){return open}}
}
function evaluate(config) {
  const s = simulate(config)
  s.input(s.field.innerText)
  s.tick()
  return s
}
test('advice only: never changes the model or focus during a pause in typing',()=>{
  const s=evaluate()
  assert.match(s.chip.textContent,/Раджу Terra/)
  assert.equal(s.document.activeElement,s.field)
  assert.equal(s.chooseButton.hidden,false)
  assert.deepEqual(s.clicks,[])
  assert.deepEqual(s.focus,[])
  assert.equal(s.open,false)
  assert.equal(s.button.innerText,'GPT-6.3 Astra')
  s.input('Переклади фразу і надішли')
  assert.equal(s.chooseButton.hidden,true)
  s.tick()
  assert.equal(s.field.innerText,'Переклади фразу і надішли')
  assert.equal(s.document.activeElement,s.field)
  assert.equal(s.open,false)
})
test('explicit gesture only focuses picker; no synthetic opening or selection',()=>{
  const s=evaluate()
  s.chooseButton.onclick()
  assert.equal(s.document.activeElement,s.button)
  assert.deepEqual(s.focus,['picker'])
  assert.deepEqual(s.clicks,[])
  assert.equal(s.open,false)
  assert.match(s.chip.textContent,/Обери Terra/)
  assert.equal(s.toggle.textContent,'Відновити')
  assert.equal(s.chooseButton.hidden,true)
})
test('manual pointerdown, keyboard and accessible click all take precedence',()=>{
  for (const type of ['pointerdown','keydown','click']) {
    const s=simulate()
    s.input('Переклади фразу')
    s.manual(type)
    s.tick()
    assert.match(s.chip.textContent,/Пауза/)
    assert.equal(s.chooseButton.hidden,true)
    s.field.focus()
    s.input('Розкажи більше')
    s.tick()
    assert.match(s.chip.textContent,/Пауза/)
    assert.deepEqual(s.clicks,[])
  }
})
test('manual selection while advice visible pauses; native delayed focus is undisturbed',()=>{
  const s=evaluate()
  s.manual('pointerdown')
  s.dispatch('click',s.button)
  s.button.focus() // as when the native menu closes later
  s.tick()
  assert.equal(s.document.activeElement,s.button)
  assert.equal(s.chooseButton.hidden,true)
  assert.deepEqual(s.focus,['picker'])
  assert.deepEqual(s.clicks,[])
})
test('resume does not move focus, returning to editor recalculates',()=>{
  const s=evaluate()
  s.chooseButton.onclick()
  s.toggle.onclick()
  assert.equal(s.document.activeElement,s.button)
  s.field.focus()
  s.tick()
  assert.match(s.chip.textContent,/Раджу Terra/)
  assert.equal(s.document.activeElement,s.field)
  assert.deepEqual(s.clicks,[])
})
test('unknown, disabled, ambiguous or attachment state never exposes picker action',()=>{
  for(const config of [{from:'Unknown'},{disabled:true},{ambiguous:true},{attachment:true}]) {
    const s=evaluate(config)
    assert.equal(s.chooseButton.hidden,true)
    assert.deepEqual(s.clicks,[])
    assert.deepEqual(s.focus,[])
  }
})
test('unknown recommendation availability is not a verified switch',()=>{
  const s=evaluate()
  assert.match(s.chip.textContent,/Раджу Terra/)
  assert.match(s.chip.title,/якщо доступна/)
  assert.doesNotMatch(s.chip.textContent,/✓/)
  for(const from of ['Terra','Luna','Instant']) {
    const ok=evaluate({from})
    assert.match(ok.chip.textContent,/✓/)
    assert.equal(ok.chooseButton.hidden,true)
  }
})
test('changed text, location, picker or attachments invalidate explicit action',()=>{
  for(const change of [s=>{s.field.innerText='Інший текст'},s=>s.navigate(),s=>s.replace(),
                       s=>{s.button.innerText='Sol'},s=>s.attach(),s=>s.manual('pointerdown')]) {
    const s=evaluate()
    change(s)
    s.chooseButton.onclick()
    assert.deepEqual(s.clicks,[])
    assert.deepEqual(s.focus,[])
    assert.match(s.chip.textContent,/вручну/)
  }
})
test('IME and navigation cancel pending advice',()=>{
  const s=simulate()
  s.input('Переклади фразу')
  s.dispatch('compositionstart',s.field)
  s.tick()
  assert.equal(s.chooseButton.hidden,true)
  s.dispatch('compositionend',s.field)
  s.tick()
  assert.match(s.chip.textContent,/Раджу Terra/)
  s.dispatch('popstate',s.field)
  assert.equal(s.chooseButton.hidden,true)
  s.input('Привіт')
  s.navigate()
  s.tick()
  assert.equal(s.chooseButton.hidden,true)
})
test('tab hide and stale timer cancel advice',()=>{
  const s=evaluate()
  s.document.hidden=true
  s.dispatch('visibilitychange',s.field)
  assert.equal(s.chooseButton.hidden,true)
  s.input('Привіт')
  s.tick()
  assert.equal(s.chooseButton.hidden,true)
})
test('focus change during debounce does not open or modify native menu',()=>{
  const s=simulate()
  s.input('Привіт')
  s.button.focus()
  s.tick()
  assert.equal(s.chooseButton.hidden,true)
  assert.deepEqual(s.clicks,[])
  assert.equal(s.document.activeElement,s.button)
})
test('restricted scope: no network, storage, synthetic menu events or editor modifications',()=>{
  const manifest=JSON.parse(read('manifest.json'))
  assert.deepEqual(manifest.content_scripts[0].matches,['https://chatgpt.com/*'])
  assert.equal(manifest.permissions,undefined)
  for(const file of manifest.content_scripts[0].js) assert.doesNotMatch(read(file),/fetch\(|XMLHttpRequest|localStorage|\.submit\(|sendBeacon|WebSocket|\.click\(|dispatchEvent\(|preventDefault\(|\.value\s*=/)
})
