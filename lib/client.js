// @dsh-chat-index-rail — 对话右侧"输入目录"（静态正式版，浏览器半）
// 客户端插件束：window.__ModuleLoader__.load 格式
// v0.1.0：对应动态版 pkg-6 逻辑。两级预览（15/40 字）、点击定位、滚动高亮、
//         tip 索引越界崩溃修复（列表收缩/清空时剪除悬停提示）。
window.__ModuleLoader__.load({
  id: "dsh-chat-index-rail",
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    const React = require("react")

    // two-stage preview: collapsed (hovering the bar) and expanded (mouse over the tooltip)
    const PREVIEW_LEN = 15
    const EXPANDED_LEN = 40
    const HIDE_GRACE_MS = 180

    exports.inject = ['slots']

    exports.apply = function apply(ctx) {
      const slots = ctx.get('slots')
      if (slots === undefined) return

      // ---- shared extracted-scalar index state (owned by this apply closure) ----
      let entries = []
      const listeners = new Set()
      const publish = function (next) {
        entries = next
        listeners.forEach(function (fn) { fn() })
      }
      const subscribe = function (fn) {
        listeners.add(fn)
        return function () { listeners.delete(fn) }
      }
      const getEntries = function () { return entries }

      // ---- preview text from content blocks (leaf fields only) ----
      const previewOf = function (content) {
        if (!Array.isArray(content)) return ''
        let text = ''
        for (let i = 0; i < content.length; i++) {
          const block = content[i]
          if (block === null || typeof block !== 'object') continue
          if (block.type === 'text' || block.type === 'reasoning') {
            if (typeof block.text === 'string') text += block.text
          } else if (block.type === 'image') {
            text += ' [图片]'
          } else {
            text += ' [附件]'
          }
        }
        return text.replace(/\s+/g, ' ').trim()
      }

      // first `len` chars, ellipsis when truncated; shorter content shown fully
      const clipPreview = function (text, len) {
        const t = text || ''
        return t.length > len ? t.slice(0, len) + '…' : t
      }

      // ---- data source: session-scoped, renders nothing ----
      function IndexSource(props) {
        const nodes = props.useSession(function (s) { return s.chat.nodes })
        const order = props.useSession(function (s) { return s.chat.order })
        const lastSig = React.useRef('')
        React.useEffect(function () {
          const list = []
          for (let i = 0; i < order.length; i++) {
            const key = order[i]
            const node = nodes.get(key)
            if (node === undefined) continue
            if (node.kind !== 'user' && node.kind !== 'steering') continue
            if (node.visibility === 'hidden') continue
            const data = node.data
            const preview = previewOf(data !== null && typeof data === 'object' ? data.content : undefined)
            list.push({ key: key, seq: node.anchorSeq, preview: preview })
          }
          const sig = list.map(function (e) { return e.key + ':' + e.seq + ':' + e.preview }).join('|')
          if (sig !== lastSig.current) {
            lastSig.current = sig
            publish(list)
          }
        }, [nodes, order])
        // Clear stale entries when the session scope unmounts (hero / session switch).
        React.useEffect(function () { return function () { publish([]) } }, [])
        return null
      }

      // ---- floating rail: root-scoped overlay ----
      // The tooltip is a SIBLING of the scrollable bar list (not a child), so the
      // rail's overflow-y:auto can never clip it. It is interactive (pointer-events
      // auto) and a short grace period bridges the bar<->tip mouse travel so the
      // preview never flickers closed between the two regions.
      function IndexRail() {
        const [items, setItems] = React.useState([])
        const [activeKey, setActiveKey] = React.useState(null)
        const [tip, setTip] = React.useState(null) // { key, index, top, expanded }
        const wrapRef = React.useRef(null)
        const tipBarRef = React.useRef(null)
        const hideTimerRef = React.useRef(null)

        const clearHideTimer = function () {
          if (hideTimerRef.current !== null) {
            clearTimeout(hideTimerRef.current)
            hideTimerRef.current = null
          }
        }
        const scheduleHide = function () {
          clearHideTimer()
          hideTimerRef.current = setTimeout(function () {
            hideTimerRef.current = null
            setTip(null)
          }, HIDE_GRACE_MS)
        }

        const updateActive = function () {
          const scrollport = document.querySelector('[data-conversation-scroll]')
          if (scrollport === null) return
          const viewport = scrollport.getBoundingClientRect()
          const keys = new Set()
          const current = getEntries()
          for (let i = 0; i < current.length; i++) keys.add(current[i].key)
          let found = null
          const rows = scrollport.querySelectorAll('[data-chat-anchor-key]')
          for (let i = 0; i < rows.length; i++) {
            const row = rows[i]
            const kind = row.dataset.chatFlowKind
            if (kind !== 'user' && kind !== 'steering') continue
            const key = row.dataset.chatAnchorKey
            if (key === undefined || !keys.has(key)) continue
            if (row.getBoundingClientRect().bottom > viewport.top + 4) { found = key; break }
          }
          setActiveKey(function (prev) { return prev === found ? prev : found })
        }

        // Re-anchor the tooltip to the hovered bar after the rail scrolled internally.
        const positionTip = function () {
          const wrap = wrapRef.current
          const bar = tipBarRef.current
          if (wrap === null || bar === null) return
          const wrapRect = wrap.getBoundingClientRect()
          const barRect = bar.getBoundingClientRect()
          const top = barRect.top - wrapRect.top + barRect.height / 2
          setTip(function (prev) { return prev === null || prev.top === top ? prev : { ...prev, top: top } })
        }

        React.useEffect(function () {
          setItems(getEntries())
          const off = subscribe(function () {
            const next = getEntries()
            setItems(next)
            // Prune a tooltip whose bar no longer exists (list shrank/cleared).
            setTip(function (prev) {
              if (prev === null) return prev
              const item = next[prev.index]
              return item !== undefined && item.key === prev.key ? prev : null
            })
          })
          updateActive()
          return off
        }, [])

        React.useEffect(function () {
          const onScroll = function () { updateActive() }
          document.addEventListener('scroll', onScroll, { capture: true, passive: true })
          return function () { document.removeEventListener('scroll', onScroll, { capture: true }) }
        }, [])

        // Grace timers must not outlive the component.
        React.useEffect(function () { return function () { clearHideTimer() } }, [])

        const jumpTo = function (key) {
          const scrollport = document.querySelector('[data-conversation-scroll]')
          if (scrollport === null) return
          const rows = scrollport.querySelectorAll('[data-chat-anchor-key]')
          for (let i = 0; i < rows.length; i++) {
            const row = rows[i]
            if (row.dataset.chatAnchorKey !== key) continue
            const top = row.getBoundingClientRect().top - scrollport.getBoundingClientRect().top + scrollport.scrollTop
            scrollport.scrollTo({ top: Math.max(0, top - 14), behavior: 'smooth' })
            return
          }
        }

        if (items.length === 0) return null

        // Guarded lookup: a stale tip index (list shrank/cleared) must never crash render.
        let tipItem = undefined
        if (tip !== null) {
          const candidate = items[tip.index]
          if (candidate !== undefined && candidate.key === tip.key) tipItem = candidate
        }

        return React.createElement('div', { className: 'dyn-idx-wrap', ref: wrapRef },
          React.createElement('div', { className: 'dyn-idx-rail', onScroll: positionTip },
            items.map(function (item, i) {
              const active = item.key === activeKey
              const preview = clipPreview(item.preview || '(无文字内容)', PREVIEW_LEN)
              return React.createElement('button', {
                key: item.key,
                type: 'button',
                className: 'dyn-idx-bar' + (active ? ' is-active' : ''),
                onMouseEnter: function (e) {
                  clearHideTimer()
                  tipBarRef.current = e.currentTarget
                  const wrap = wrapRef.current
                  const bar = e.currentTarget
                  if (wrap !== null) {
                    const wrapRect = wrap.getBoundingClientRect()
                    const barRect = bar.getBoundingClientRect()
                    setTip({ key: item.key, index: i, top: barRect.top - wrapRect.top + barRect.height / 2, expanded: false })
                  }
                },
                onMouseLeave: function () { scheduleHide() },
                onClick: function () { clearHideTimer(); setTip(null); jumpTo(item.key) },
                'aria-label': '第 ' + (i + 1) + ' 条输入：' + preview,
              })
            }),
          ),
          tipItem !== undefined
            ? React.createElement('div', {
                className: 'dyn-idx-tip' + (tip.expanded ? ' is-expanded' : ''),
                style: { top: tip.top + 'px' },
                onMouseEnter: function () {
                  clearHideTimer()
                  setTip(function (prev) { return prev === null ? prev : { ...prev, expanded: true } })
                },
                onMouseLeave: function () { scheduleHide() },
              },
              React.createElement('span', { className: 'dyn-idx-tip-seq' },
                '#' + tipItem.seq + ' · 第 ' + (tip.index + 1) + ' 条'),
              React.createElement('span', { className: 'dyn-idx-tip-text' },
                clipPreview(tipItem.preview || '(无文字内容)', tip.expanded ? EXPANDED_LEN : PREVIEW_LEN)),
            )
            : null,
        )
      }

      // ---- registrations ----
      slots.inject('shell.overlay', function () {
        return slots.register(
          { name: 'shell.overlay', id: 'dyn-chat-index-rail', order: 60 },
          IndexRail,
        )
      })
      slots.inject('conversation.session.header.utilities', function () {
        return slots.register(
          { name: 'conversation.session.header.utilities', id: 'dyn-chat-index-source', order: 60 },
          IndexSource,
        )
      })

      // ---- package styles (removed with the plugin fiber) ----
      ctx.effect(function () {
        if (typeof document === 'undefined' || typeof document.createElement !== 'function') return function () {}
        const tag = document.createElement('style')
        tag.textContent =
          '.dyn-idx-wrap{position:fixed;right:14px;top:50%;transform:translateY(-50%);pointer-events:none;z-index:50}' +
          '.dyn-idx-rail{display:flex;flex-direction:column;align-items:center;gap:6px;padding:10px 7px;border-radius:12px;background:var(--dsw-alias-bg-overlay,rgba(24,24,28,.88));border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.35));box-shadow:0 4px 18px rgba(0,0,0,.18);pointer-events:auto;max-height:72vh;overflow-y:auto;scrollbar-width:none}' +
          '.dyn-idx-rail::-webkit-scrollbar{display:none}' +
          '.dyn-idx-bar{position:relative;display:block;width:22px;height:5px;flex:none;margin:0;padding:0;border:none;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-label-secondary,#888) 34%,transparent);cursor:pointer;appearance:none}' +
          '.dyn-idx-bar:hover{background:var(--dsw-alias-label-primary,#ddd)}' +
          '.dyn-idx-bar.is-active{background:var(--dsw-alias-brand-primary,#4f8cff)}' +
          '.dyn-idx-tip{position:absolute;right:calc(100% + 10px);transform:translateY(-50%);min-width:140px;max-width:340px;max-height:60vh;overflow-y:auto;padding:8px 12px;border-radius:10px;background:var(--dsw-alias-bg-overlay,#222);border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.4));box-shadow:0 4px 16px rgba(0,0,0,.22);color:var(--dsw-alias-label-primary,#eee);font-size:14px;line-height:1.6;text-align:left;pointer-events:auto;word-break:break-word;white-space:normal;cursor:default}' +
          '.dyn-idx-tip.is-expanded{max-width:460px}' +
          '.dyn-idx-tip-seq{display:block;font-size:12px;opacity:.62;margin-bottom:4px;font-variant-numeric:tabular-nums}'
        document.head.append(tag)
        return function () { tag.remove() }
      })
    }

    return module.exports
  },
})
