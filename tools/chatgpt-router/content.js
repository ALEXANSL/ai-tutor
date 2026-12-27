/* global MiaPolicy */
;(() => {
  const editor = '#prompt-textarea[contenteditable="true"], textarea#prompt-textarea, textarea[data-testid="prompt-textarea"]'
  const picker = 'button[data-testid="model-switcher-dropdown-button"], button[aria-haspopup="menu"][aria-label*="model selector" i]'
  const menu = '[role="menu"], [role="listbox"]'
  const option = '[role="menuitemradio"], [role="menuitem"], [role="option"], button[data-testid^="model-switcher-"]'
  const visible = el => el.getClientRects().length && getComputedStyle(el).visibility === 'visible'
  const list = (root, selector) => [...root.querySelectorAll(selector)].filter(visible)
  const one = selector => {
    const elements = list(document, selector)
    return elements.length === 1 ? elements[0] : null
  }
  const enabled = el => !el.closest('[disabled],[aria-disabled="true"],[inert],a,[hidden],[aria-hidden="true"]')
  const draft = el => (el.value ?? el.innerText).trim()
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;bottom:8px;left:8px;z-index:9999'
  const root = host.attachShadow({mode:'closed'})
  root.innerHTML = '<style>button{background:#112c32;color:#eeffff;border:1px solid #42877e;border-radius:16px;padding:6px 10px;font:13px system-ui;cursor:pointer;max-width:min(285px,80vw)}button:focus-visible{outline:3px solid #22cba9}</style><button type="button" aria-live="polite"></button>'
  const chip = root.querySelector('button')
  document.body.append(host)
  let paused = false, revision = 0, timer, composing = false
  function status(text, tip = '') {
    chip.textContent = 'Мія · ' + text
    chip.title = [tip, paused ? 'Натисни, щоб увімкнути' : 'Натисни для паузи'].filter(Boolean).join(' · ')
  }
  function cancel() {
    clearTimeout(timer)
    revision++
  }
  function pause() {
    cancel()
    paused = true
    status('Пауза · увімкнути')
  }
  chip.onclick = () => {
    if (!paused) return pause()
    paused = false
    const field = one(editor)
    field?.focus()
    schedule()
  }
  // Manual model choices take precedence until the user resumes.
  document.addEventListener('click', e => {
    if (e.isTrusted && e.target.closest?.(picker)) pause()
  }, true)
  for (const type of ['pointerdown', 'keydown', 'pagehide', 'popstate']) {
    window.addEventListener(type, () => {
      if (paused) return
      cancel()
      status('Авто')
    }, true)
  }
  document.addEventListener('compositionstart', () => { composing = true; cancel() }, true)
  document.addEventListener('compositionend', () => { composing = false; schedule() }, true)
  document.addEventListener('input', e => {
    if (e.isTrusted && e.target.closest?.(editor)) schedule()
  }, true)
  function schedule() {
    cancel()
    if (paused || composing) return
    const field = one(editor)
    if (!field || !draft(field)) return status('Авто')
    status('Оцінюю…')
    const token = revision, url = location.href
    timer = setTimeout(() => {
      const valid = () => token === revision && url === location.href && !document.hidden &&
        document.hasFocus() && one(editor) === field
      if (!valid() || document.activeElement !== field) return
      route(field, valid).catch(() => { if (valid()) status('Перевір модель вручну') })
    }, 750)
  }
  async function route(field, valid) {
    const text = draft(field)
    const plan = MiaPolicy.classify(text)
    if (!plan) return status('Авто')
    const fallback = () => status('Вручну → ' + plan.models[0], plan.reason)
    const button = one(picker)
    if (!button || !enabled(button) || list(document, menu).length ||
        button.getAttribute('aria-expanded') !== 'false' ||
        field.closest('form')?.querySelector('[data-testid*="attachment"],input[type=file]:valid:required')) return fallback()
    const current = MiaPolicy.identify(button.innerText)
    if (!current) return fallback()
    const show = model => status('✓ ' + model, plan.reason)
    if (current === plan.models[0] || (plan.level === 'simple' && ['Luna','Instant'].includes(current))) return show(current)
    const unchanged = () => valid() && draft(field) === text
    const selection = window.getSelection()
    const range = selection?.rangeCount && field.contains(selection.anchorNode) ? selection.getRangeAt(0).cloneRange() : null
    const controls = () => document.getElementById(button.getAttribute('aria-controls') || '')
    let popup, target, clicked = false
    try {
      button.click()
      for (let i = 0; i < 6; i++) {
        await delay(i ? 35 : 0)
        if (!unchanged()) return
        popup = controls()
        if (popup && popup === one(menu) && list(popup, option).length) break
      }
      if (!popup || popup !== one(menu) || one(picker) !== button ||
          button.getAttribute('aria-expanded') !== 'true' || MiaPolicy.identify(button.innerText) !== current) return fallback()
      const choices = list(popup, option).filter(el => enabled(el) &&
        !el.matches('[aria-haspopup],[form],button:not([type="button"])') &&
        !el.querySelector('a,button,input') && !el.closest('form'))
      const item = MiaPolicy.choose(plan, choices)
      if (!item) return fallback()
      target = MiaPolicy.identify(item.innerText)
      if (target === current) return show(current)
      if (!unchanged()) return
      clicked = true
      item.click()
      for (let i = 0; i < 10; i++) {
        await delay(i ? 50 : 0)
        if (!unchanged()) return
        const next = one(picker)
        if (next && next.getAttribute('aria-expanded') === 'false' && MiaPolicy.identify(next.innerText) === target) return show(target)
      }
      status('Перевір вибір · ' + target)
    } finally {
      if (!clicked && valid() && one(picker) === button && button.getAttribute('aria-expanded') === 'true') button.click()
      if (unchanged()) {
        if (document.activeElement === button || document.activeElement === document.body || popup?.contains(document.activeElement)) {
          field.focus({preventScroll:true})
          if (range && field.contains(range.startContainer) && field.contains(range.endContainer)) {
            selection.removeAllRanges()
            selection.addRange(range)
          }
        }
      }
    }
  }
  status('Авто')
})()
