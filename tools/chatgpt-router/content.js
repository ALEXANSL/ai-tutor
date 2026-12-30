/* global MiaPolicy */
;(() => {
  const editor = '#prompt-textarea[contenteditable="true"], textarea#prompt-textarea, textarea[data-testid="prompt-textarea"]'
  const picker = 'button[data-testid="model-switcher-dropdown-button"], button[aria-haspopup="menu"][aria-label*="model selector" i]'
  const menu = '[role="menu"], [role="listbox"]'
  const visible = el => el.getClientRects().length && getComputedStyle(el).visibility === 'visible'
  const list = (root, selector) => [...root.querySelectorAll(selector)].filter(visible)
  const one = selector => {
    const elements = list(document, selector)
    return elements.length === 1 ? elements[0] : null
  }
  const enabled = el => !el.closest('[disabled],[aria-disabled="true"],[inert],a,[hidden],[aria-hidden="true"]')
  const draft = el => (el.value ?? el.innerText).trim()
  const hasAttachment = field => !!field.closest('form')?.querySelector('[data-testid*="attachment"],input[type=file]:valid:required')
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;bottom:8px;left:8px;z-index:9999'
  const root = host.attachShadow({mode:'closed'})
  root.innerHTML = '<style>div{display:flex;flex-wrap:wrap;gap:4px;max-width:min(420px,80vw);align-items:center;background:#112c32;color:#eeffff;border:1px solid #42877e;border-radius:16px;padding:6px 10px;font:13px system-ui}button{background:#112c32;color:#eeffff;border:1px solid #42877e;border-radius:12px;padding:4px 8px;font:inherit;cursor:pointer}button:focus-visible{outline:3px solid #22cba9}button[hidden]{display:none}</style><div><span aria-live="polite" role="status"></span><button id="choose" type="button" hidden>До кнопки моделей</button><button id="pause" type="button">Пауза</button></div>'
  const chip = root.querySelector('span')
  const choose = root.querySelector('#choose')
  const toggle = root.querySelector('#pause')
  document.body.append(host)
  let paused = false, timer, composing = false, advice = null, revision = 0
  function status(text, tip = '') {
    chip.textContent = 'Мія · ' + text
    chip.title = tip
    choose.hidden = !advice
    toggle.textContent = paused ? 'Відновити' : 'Пауза'
    toggle.title = paused ? 'Відновити рекомендації. Після оновлення сторінки вони знову ввімкнені.' : 'Призупинити рекомендації у цій вкладці'
  }
  function cancel() {
    clearTimeout(timer)
    revision++
    advice = null
    choose.hidden = true
  }
  function pause() {
    cancel()
    paused = true
    status('Пауза')
  }
  toggle.onclick = () => {
    if (!paused) return pause()
    paused = false
    schedule()
  }
  // A recommendation never opens a menu or changes focus while someone is typing.
  // The explicit button only focuses a still-current native picker, never sends
  // synthetic click/keyboard events or selects an option on the person's behalf.
  choose.onclick = () => {
    const previous = advice
    const button = one(picker)
    const valid = previous && !paused && !composing && !document.hidden && document.hasFocus() && previous.url === location.href &&
      one(editor) === previous.field && draft(previous.field) === previous.text && !hasAttachment(previous.field) &&
      button === previous.button && enabled(button) && button.getAttribute('aria-expanded') === 'false' &&
      !list(document, menu).length && MiaPolicy.identify(button.innerText) === previous.current
    pause()
    if (valid) {
      button.focus({preventScroll:true})
      status('Обери ' + previous.target + ' у меню, якщо доступна', 'Enter або пробіл відкриває меню. Мія не змінює модель сама.')
    } else {
      status('Модель обери вручну', 'Інтерфейс або чернетка змінилися.')
    }
  }
  // Manual access always pauses advice, including Radix pointerdown and keyboard
  // opening. No event is prevented and the native menu owns its own focus.
  function manual(e) {
    if (!e.isTrusted || !e.target.closest?.(picker)) return
    if (e.type !== 'keydown' || ['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) pause()
  }
  for (const type of ['pointerdown', 'keydown', 'click']) document.addEventListener(type, manual, true)
  for (const type of ['pagehide', 'popstate']) {
    window.addEventListener(type, () => { cancel(); status(paused ? 'Пауза' : 'Рекомендації') }, true)
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { cancel(); status(paused ? 'Пауза' : 'Рекомендації') }
  })
  document.addEventListener('compositionstart', () => { composing = true; cancel(); status(paused ? 'Пауза' : 'Рекомендації') }, true)
  document.addEventListener('compositionend', () => { composing = false; schedule() }, true)
  document.addEventListener('input', e => {
    if (e.isTrusted && e.target.closest?.(editor)) schedule()
  }, true)
  document.addEventListener('focusin', e => {
    if (!paused && !composing && e.target.closest?.(editor)) schedule()
  }, true)
  function schedule() {
    cancel()
    if (paused || composing) return
    const field = one(editor)
    if (!field || !draft(field)) return status('Рекомендації')
    status('Оцінюю…')
    const url = location.href, token = revision
    timer = setTimeout(() => {
      if (token !== revision || paused || composing || url !== location.href || document.hidden ||
          !document.hasFocus() || one(editor) !== field || document.activeElement !== field) {
        if (token === revision) status('Рекомендації')
        return
      }
      recommend(field)
    }, 750)
  }
  function recommend(field) {
    const text = draft(field)
    if (hasAttachment(field)) return status('Вкладення · модель вручну')
    const plan = MiaPolicy.classify(text)
    if (!plan) return status('Рекомендації')
    const target = plan.models[0]
    const button = one(picker)
    const current = button && MiaPolicy.identify(button.innerText)
    if (!button || !current || !enabled(button) || list(document, menu).length ||
        button.getAttribute('aria-expanded') !== 'false') return status('Вручну · ' + target, 'Рекомендація, якщо модель доступна.')
    if (current === target || (plan.level === 'simple' && ['Luna','Instant'].includes(current))) {
      return status('✓ ' + current, plan.reason)
    }
    advice = { field, text, button, current, target, url: location.href }
    status('Раджу ' + target, plan.reason + ' · якщо доступна. Вибір за тобою.')
  }
  status('Рекомендації')
})()
