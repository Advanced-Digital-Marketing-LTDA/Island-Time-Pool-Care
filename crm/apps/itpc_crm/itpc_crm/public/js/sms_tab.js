/*
 * Texts tab on Frappe CRM lead and deal pages.
 *
 * Added the way rtCamp's Frappe CRM XT adds its Events tab: a button in the page's tab bar and a panel
 * drawn over the active tab's content, without changes to Frappe CRM's core. The "Text" button in the
 * page header (a CRM Form Script) opens the tab with the message box focused.
 */
;(() => {
  const API = '/api/method/itpc_crm.sms.api.'
  const ROUTE = /^\/crm\/(leads|deals)\/([^/?#]+)/

  let tabButton = null
  let panel = null
  let current = null // { doctype, name }
  let subscribed = null

  function record() {
    const match = ROUTE.exec(window.location.pathname)
    if (!match || match[2] === 'view') return null
    return {
      doctype: match[1] === 'leads' ? 'CRM Lead' : 'CRM Deal',
      name: decodeURIComponent(match[2]),
    }
  }

  function csrfToken() {
    return window.csrf_token || window.boot?.csrf_token || ''
  }

  async function api(method, args, httpMethod = 'POST') {
    const options = {
      method: httpMethod,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'X-Frappe-CSRF-Token': csrfToken() },
    }
    let url = API + method
    if (httpMethod === 'GET') {
      url += '?' + new URLSearchParams(args)
    } else {
      options.headers['Content-Type'] = 'application/json'
      options.body = JSON.stringify(args)
    }
    const response = await fetch(url, options)
    const data = await response.json()
    if (!response.ok) throw new Error(serverMessage(data))
    return data.message
  }

  function serverMessage(data) {
    try {
      const messages = JSON.parse(data._server_messages || '[]')
      if (messages.length) return new DOMParser().parseFromString(JSON.parse(messages[0]).message, 'text/html').body.textContent
    } catch {
      // the response holds no readable server message
    }
    return data.exception || 'The request failed'
  }

  async function uploadPicture(file, rec) {
    const form = new FormData()
    form.append('file', file, file.name)
    form.append('is_private', '0')
    form.append('doctype', rec.doctype)
    form.append('docname', rec.name)
    const response = await fetch('/api/method/upload_file', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'X-Frappe-CSRF-Token': csrfToken() },
      body: form,
    })
    const data = await response.json()
    if (!response.ok) throw new Error(serverMessage(data))
    return data.message.file_url
  }

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag)
    for (const [key, value] of Object.entries(attrs)) {
      if (key === 'text') node.textContent = value
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
      else if (value !== null && value !== undefined && value !== false) node.setAttribute(key, value)
    }
    for (const child of children) if (child) node.append(child)
    return node
  }

  function formatPhone(number) {
    const match = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(number || '')
    return match ? `(${match[1]}) ${match[2]}-${match[3]}` : number || ''
  }

  function formatTime(value) {
    const date = new Date(String(value).replace(' ', 'T'))
    return date.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  }

  // ── The tab button ───────────────────────────────────────────────────────

  function injectTab() {
    const rec = record()
    if (!rec) {
      closePanel()
      current = null
      return
    }
    if (current?.doctype !== rec.doctype || current?.name !== rec.name) {
      closePanel()
      current = rec
      subscribe(rec)
    }
    const tablist = document.querySelector('[role="tablist"]')
    if (!tablist || tablist.querySelector('[data-itpc-sms-tab]')) return
    const nativeTab = tablist.querySelector('[role="tab"]')
    if (!nativeTab) return

    // No role="tab": Reka would treat it as its own tab and collapse the panel the overlay sits on.
    tabButton = el('button', { type: 'button', 'data-itpc-sms-tab': '', class: nativeTab.className }, [
      el('span', { class: 'itpc-sms-tab-label', text: 'Texts' }),
    ])
    tabButton.addEventListener('click', () => void openPanel(false))
    tablist.appendChild(tabButton)
    tablist.addEventListener(
      'click',
      (event) => {
        if (event.target.closest('[role="tab"]')) closePanel()
      },
      true,
    )
  }

  // ── The panel ────────────────────────────────────────────────────────────

  function visibleTabPanel() {
    const panels = Array.from(document.querySelectorAll('[role="tabpanel"]'))
    return panels.find((p) => !p.hasAttribute('hidden') && p.offsetHeight > 0)
  }

  function closePanel() {
    if (panel) panel.remove()
    panel = null
    if (tabButton) tabButton.classList.remove('itpc-sms-tab-active')
  }

  async function openPanel(focusComposer) {
    const rec = record()
    if (!rec) return
    if (!panel) {
      const host = visibleTabPanel()
      if (!host) return
      host.style.position = 'relative'
      panel = el('div', { class: 'itpc-sms-panel' })
      host.appendChild(panel)
      if (tabButton) tabButton.classList.add('itpc-sms-tab-active')
    }
    await render(rec, focusComposer)
  }

  async function render(rec, focusComposer = false) {
    const target = panel
    // A reply that comes back after the user has moved to another record belongs to no panel on screen.
    const stillShown = () => {
      const now = record()
      return target && panel === target && now?.doctype === rec.doctype && now?.name === rec.name
    }
    let thread
    try {
      thread = await api('get_thread', { reference_doctype: rec.doctype, reference_name: rec.name }, 'GET')
    } catch (error) {
      if (stillShown()) panel.replaceChildren(el('div', { class: 'itpc-sms-error', text: error.message }))
      return
    }
    if (!stillShown()) return
    const list = messageList(thread)
    // The composer stays mounted while nothing it shows has changed, so a refresh from an incoming
    // text or a status update leaves the draft, the chosen picture and a send in progress alone.
    const key = JSON.stringify([rec.doctype, rec.name, thread.enabled, thread.from_number, thread.to_number, thread.opted_out, thread.saved_replies])
    const current = panel.querySelector('.itpc-sms-composer')
    if (current?.dataset.key === key) {
      panel.querySelector('.itpc-sms-messages').replaceWith(list)
    } else {
      const draft = panel.querySelector('textarea')?.value || ''
      const pictureInput = current?.querySelector('input[type="file"]')
      const box = composer(rec, thread, draft, pictureInput)
      box.dataset.key = key
      panel.replaceChildren(list, box)
    }
    list.scrollTop = list.scrollHeight
    if (focusComposer) panel.querySelector('textarea')?.focus()
  }

  function messageList(thread) {
    const list = el('div', { class: 'itpc-sms-messages' })
    if (!thread.messages.length) list.append(el('div', { class: 'itpc-sms-empty', text: 'No texts yet' }))
    for (const message of thread.messages) {
      const outgoing = message.direction === 'Outgoing'
      const who = outgoing ? message.sent_by_name || 'CRM' : formatPhone(message.from_number)
      const media = message.media.map((file) =>
        /\.(jpe?g|png|gif|webp|heic)$/i.test(file.file_url)
          ? el('a', { href: file.file_url, target: '_blank' }, [el('img', { src: file.file_url, alt: file.file_name })])
          : el('a', { href: file.file_url, target: '_blank', text: file.file_name }),
      )
      const meta = [who, formatTime(message.sent_on), message.status].filter(Boolean).join(' · ')
      list.append(
        el('div', { class: 'itpc-sms-row ' + (outgoing ? 'itpc-sms-out' : 'itpc-sms-in') }, [
          el('div', { class: 'itpc-sms-bubble' + (message.status === 'Failed' || message.status === 'Undelivered' ? ' itpc-sms-failed' : '') }, [
            message.body ? el('div', { class: 'itpc-sms-body', text: message.body }) : null,
            media.length ? el('div', { class: 'itpc-sms-media' }, media) : null,
          ]),
          el('div', { class: 'itpc-sms-meta', text: meta }),
          message.error_message || message.error_code
            ? el('div', { class: 'itpc-sms-meta itpc-sms-error', text: message.error_message || `Twilio error ${message.error_code}` })
            : null,
        ]),
      )
    }
    return list
  }

  function composer(rec, thread, draft, pictureInput) {
    const box = el('div', { class: 'itpc-sms-composer' })
    if (!thread.enabled) {
      box.append(el('div', { class: 'itpc-sms-note', text: 'Texting is turned off in ITPC Phone Settings.' }))
      return box
    }
    if (!thread.to_number) {
      box.append(el('div', { class: 'itpc-sms-note', text: 'Add a mobile number to text this record.' }))
      return box
    }
    if (thread.opted_out) {
      box.append(el('div', { class: 'itpc-sms-note', text: `${formatPhone(thread.to_number)} replied STOP. They can text START to opt back in.` }))
      return box
    }

    const textarea = el('textarea', { rows: '3', placeholder: 'Write a text…' })
    textarea.value = draft
    const picture = pictureInput || el('input', { type: 'file', accept: 'image/*' })
    const send = el('button', { type: 'button', class: 'itpc-sms-send', text: 'Send' })
    const status = el('span', { class: 'itpc-sms-status' })

    const replies = el('select', { 'aria-label': 'Saved replies' }, [el('option', { value: '', text: 'Saved replies' })])
    for (const reply of thread.saved_replies) replies.append(el('option', { value: reply.body, text: reply.title }))
    replies.addEventListener('change', () => {
      if (replies.value) textarea.value = textarea.value ? `${textarea.value}\n${replies.value}` : replies.value
      replies.value = ''
      textarea.focus()
    })

    send.addEventListener('click', async () => {
      send.disabled = true
      status.textContent = 'Sending…'
      try {
        const file = picture.files[0]
        const fileUrl = file ? await uploadPicture(file, rec) : null
        await api('send', {
          reference_doctype: rec.doctype,
          reference_name: rec.name,
          body: textarea.value,
          file_url: fileUrl,
        })
        textarea.value = ''
        picture.value = ''
        status.textContent = ''
        await render(rec)
      } catch (error) {
        status.textContent = error.message
      } finally {
        send.disabled = false
      }
    })
    textarea.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) send.click()
    })

    box.append(
      el('div', { class: 'itpc-sms-note', text: `From ${formatPhone(thread.from_number)} to ${formatPhone(thread.to_number)}` }),
      textarea,
      el('div', { class: 'itpc-sms-actions' }, [replies, picture, status, send]),
    )
    return box
  }

  // ── Live updates ─────────────────────────────────────────────────────────

  function socket() {
    return document.querySelector('#app')?.__vue_app__?.config?.globalProperties?.$socket
  }

  function subscribe(rec) {
    const io = socket()
    if (!io) return
    if (subscribed) io.emit('doc_unsubscribe', subscribed.doctype, subscribed.name)
    io.emit('doc_subscribe', rec.doctype, rec.name)
    subscribed = rec
  }

  function listen() {
    const io = socket()
    if (!io) return false
    // Events come only for the record this page subscribed to.
    io.on('itpc_sms', () => {
      const rec = record()
      // render shows its own errors in the panel
      if (panel && rec) void render(rec)
    })
    return true
  }

  // ── Start ────────────────────────────────────────────────────────────────

  window.addEventListener('itpc-sms:open', () => void openPanel(true))
  new MutationObserver(injectTab).observe(document.body, { childList: true, subtree: true })
  const waitForSocket = setInterval(() => {
    if (listen()) {
      clearInterval(waitForSocket)
      if (current) subscribe(current)
    }
  }, 500)
  injectTab()
})()
