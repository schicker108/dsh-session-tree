import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { before, beforeEach, describe, it } from 'node:test'
import vm from 'node:vm'

/**
 * A tiny headless renderer: elements become plain { type, props } objects, function components are called
 * directly, and hooks are reduced to what a single render needs. Enough to see WHAT the sidebar would show
 * for a given workspace / session state - e.g. on a brand-new DSH - without a browser.
 */
const Component = class {}
const React = {
  Component,
  createElement: (type, props, ...children) => ({ type, props: { ...(props || {}), children: children.flat(Infinity) } }),
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useMemo: (fn) => fn(),
  useCallback: (fn) => fn,
  useRef: (initial = null) => ({ current: initial }),
  useEffect: () => {},
  useSyncExternalStore: (subscribe, getSnapshot) => getSnapshot(),
}
const ReactDOM = { createPortal: (child) => child }

const render = (node) => {
  if (node === null || node === undefined || typeof node === 'boolean') return null
  if (Array.isArray(node)) return node.map(render)
  if (typeof node !== 'object') return node
  if (typeof node.type === 'function') return render(node.type(node.props))
  return { tag: node.type, props: node.props, kids: (node.props.children || []).map(render) }
}
const flatten = (rendered) => (Array.isArray(rendered) ? rendered.flatMap(flatten) : rendered === null ? [] : [rendered])
const walk = (rendered, visit) => {
  for (const item of flatten(rendered)) {
    if (typeof item !== 'object') continue
    visit(item)
    walk(item.kids, visit)
  }
}
const text = (rendered) => flatten(rendered).map((item) => (typeof item === 'object' ? text(item.kids) : String(item))).join(' ').replace(/\s+/g, ' ').trim()
const find = (rendered, predicate) => { const hits = []; walk(rendered, (n) => { if (predicate(n)) hits.push(n) }); return hits }

const store = (value) => ({ getSnapshot: () => value, subscribe: () => () => {} })
const workspace = (id, title, sessionIds) => ({ workspaceId: id, title, path: `/p/${title}`, sessionIds })
const row = (id, extra = {}) => ({ id, displayTitle: id, running: false, blank: false, updatedAt: 0, retainedBy: { mainView: 0 }, ...extra })

let SidebarBrowser
let host
let shippedMenuItems
let flashStore
let linkStore
let workspacer
let modeStore
let WorkspaceDialog
let WorkspaceFlyout
let doneStore
let bundleDef

before(async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  let definition
  const storage = new Map()
  vm.runInNewContext(source, {
    window: {
      __ModuleLoader__: { load: (def) => { definition = def } },
      localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    },
    document: { createElement: () => ({}), head: { appendChild() {} } },
    navigator: {},
    // flashStore schedules a toast timeout; a no-op timer keeps the sandbox honest and the test process free.
    setTimeout: () => 0,
    clearTimeout: () => {},
  })
  const mod = definition.factory((name) => (name === 'react' ? React : name === 'react-dom' ? ReactDOM : {}))
  SidebarBrowser = mod.__test.SidebarBrowser
  host = mod.__test.host
  shippedMenuItems = mod.__test.shippedMenuItems
  flashStore = mod.__test.flashStore
  linkStore = mod.__test.linkStore
  workspacer = mod.__test.workspacer
  modeStore = mod.__test.modeStore
  WorkspaceDialog = mod.__test.WorkspaceDialog
  WorkspaceFlyout = mod.__test.WorkspaceFlyout
  doneStore = mod.__test.doneStore
  bundleDef = mod // { inject, apply, __test } — the bundle definition the factory returned
})

const pins = [] // host.workspaces.pin/unpinSession calls, recorded for the star tests
const show = ({ workspaces, sessions, waiting = {}, wide = true }) => {
  // The client's session-status store, as an iterable of [id, { pendingInteraction }] pairs.
  host.status = {
    getSnapshot: () => Object.entries(waiting).map(([id, kind]) => [id, { pendingInteraction: { kind } }]),
    subscribe: () => () => {},
  }
  host.workspaces = {
    list: store({ items: workspaces.items, archivedSessionIds: workspaces.archivedSessionIds ?? [], pinnedSessionIds: workspaces.pinnedSessionIds ?? [], phase: workspaces.phase ?? 'ready', state: 'idle', error: null }),
    archiveSession: async () => {},
    pinSession: async (id) => { pins.push(['pin', id]) },
    unpinSession: async (id) => { pins.push(['unpin', id]) },
  }
  host.sessions = { list: store({ ids: Object.keys(sessions.byId ?? {}), byId: sessions.byId ?? {}, phase: sessions.phase ?? 'ready', projectionsBySession: {} }) }
  return render(SidebarBrowser({ wide, expandSidebar: () => {} }))
}

/** The flyout reads the same host state show() just seeded; call show() first. */
const flyCtx = { compact: true, allOpen: true, open: () => {}, remove: () => {}, pin: (node) => { pins.push(['flystar', node.id]) }, time: () => 'now' }
const showFly = (wsId, title, extra = {}) => render(WorkspaceFlyout({
  wsId, title, x: 0, y: 0, menuId: null, ctx: flyCtx,
  onMenu: () => {}, onNew: () => {}, onClose: () => {}, onEnter: () => {}, onLeave: () => {}, ...extra,
}))

describe('the sidebar on a brand-new DSH', () => {
  it('with no workspace yet: says so and offers the Classic list, where a workspace is added', () => {
    const out = show({ workspaces: { items: [] }, sessions: { byId: {} } })
    assert.match(text(out), /state\.noWorkspaces/)
    const buttons = find(out, (n) => n.tag === 'button' && /state\.openClassic/.test(text(n.kids)))
    assert.equal(buttons.length, 1, 'one button that leads to the classic list')
    assert.equal(typeof buttons[0].props.onClick, 'function')
    assert.equal(find(out, (n) => n.tag === 'button' && n.props.className === 'st-wshead').length, 0, 'no workspace rows')
  })

  it('while the host is still loading: shows the loading note, not "no workspaces"', () => {
    const out = show({ workspaces: { items: [], phase: 'pending' }, sessions: { byId: {}, phase: 'pending' } })
    assert.match(text(out), /state\.loading/)
    assert.doesNotMatch(text(out), /state\.noWorkspaces/)
  })

  it('a workspace with no session yet shows its row; the empty note waits in the flyout', () => {
    const out = show({ workspaces: { items: [workspace('w1', 'first', [])] }, sessions: { byId: {} } })
    assert.equal(find(out, (n) => n.props.className === 'st-wshead').length, 1)
    assert.match(text(showFly('w1', 'first')), /state\.noSessions/)
  })

  it('the sidebar lists workspaces only - the sessions live in the hover flyout', () => {
    const one = show({ workspaces: { items: [workspace('w1', 'first', ['session-a'])] }, sessions: { byId: { 'session-a': row('session-a') } } })
    assert.equal(find(one, (n) => n.props.className === 'st-row').length, 0, 'no session rows in the sidebar itself')
    assert.equal(find(one, (n) => n.props.className === 'st-wshead').length, 1)
    const fly = showFly('w1', 'first')
    assert.equal(find(fly, (n) => n.props.className === 'st-row').length, 1, 'one row in the flyout')
    const two = show({
      workspaces: { items: [workspace('w1', 'first', ['session-a']), workspace('w2', 'second', ['session-b'])] },
      sessions: { byId: { 'session-a': row('session-a'), 'session-b': row('session-b') } },
    })
    assert.equal(find(two, (n) => n.props.className === 'st-wshead').length, 2)
    assert.equal(find(showFly('w2', 'second'), (n) => n.props.className === 'st-row').length, 1, 'a workspace added later appears with no code change')
  })

  it('quiet sessions stay hidden, but working, finished and open ones surface on the sidebar itself', () => {
    const out = show({
      workspaces: { items: [workspace('w1', 'first', ['act-1', 'act-2', 'act-quiet'])] },
      sessions: {
        byId: {
          'act-1': row('act-1', { running: true }),
          'act-2': row('act-2', { retainedBy: { mainView: 1 } }),
          'act-quiet': row('act-quiet'),
        },
      },
    })
    assert.match(text(out), /now\.heading/)
    const rows = find(out, (n) => n.props.className === 'st-row')
    assert.equal(rows.length, 2, 'the working one and the open one; the quiet one stays in its flyout')
    assert.equal(find(rows[0], (n) => n.props.className === 'st-spin').length, 1, 'spinner on the working row')
    assert.equal(rows[1].props['data-selected'], 'true', 'the session open in the main view is highlighted')
    assert.equal(find(rows[1], (n) => n.props.className === 'st-wstag').length, 1, 'and the row says which workspace it lives in')
  })

  it('a starred session gets its own pinned block on the sidebar, separate from the now list', () => {
    pins.length = 0
    const out = show({
      workspaces: { items: [workspace('w1', 'first', ['pin-1', 'act-1'])], pinnedSessionIds: ['pin-1'] },
      sessions: { byId: { 'pin-1': row('pin-1'), 'act-1': row('act-1', { running: true }) } },
    })
    assert.match(text(out), /pinned\.heading/)
    assert.match(text(out), /now\.heading/)
    const rows = find(out, (n) => n.props.className === 'st-row')
    assert.equal(rows.length, 2, 'one pinned row and one now row')
    const stars = find(out, (n) => n.props.className === 'st-star')
    assert.equal(find(rows[0], (n) => n.props.className === 'st-star')[0].props['data-pinned'], 'true', 'the pinned row shows a filled star')
    stars[0].props.onClick({ stopPropagation: () => {} })
    assert.deepEqual(pins, [['unpin', 'pin-1']], 'the star unpins through the host')
  })

  it('the star on a plain row pins it - no menu detour', () => {
    pins.length = 0
    show({ workspaces: { items: [workspace('w1', 'first', ['session-a'])] }, sessions: { byId: { 'session-a': row('session-a') } } })
    const fly = showFly('w1', 'first')
    const star = find(fly, (n) => n.props.className === 'st-star')[0]
    assert.equal(star.props['aria-label'], 'menu.pin')
    star.props.onClick({ stopPropagation: () => {} })
    assert.deepEqual(pins, [['flystar', 'session-a']], 'clicking the row star pins the session')
  })

  it('sessions that need you glow amber - in the now list, on the workspace and inside the flyout', () => {
    const out = show({
      workspaces: { items: [workspace('w1', 'first', ['wait-1', 'wait-2'])] },
      sessions: { byId: { 'wait-1': row('wait-1'), 'wait-2': row('wait-2', { running: true }) } },
      waiting: { 'wait-1': 'approval', 'wait-2': 'question' },
    })
    const cls = (c) => (c && c.props ? c.props.className : '')
    const waits = find(out, (n) => n.props.className === 'st-wait')
    assert.equal(waits.length, 3, 'two flat rows plus the workspace row')
    assert.deepEqual(waits.map((n) => n.props.title), ['row.waitApproval', 'row.waitQuestion', 'row.waiting'])
    assert.deepEqual(waits.map((n) => n.props.children[1]), ['!', '!', '!'], 'every marker spells a big !')
    assert.ok(waits.every((n) => n.props.children[0].props.className === 'st-wait-arrow'), 'led by an arrowhead pointing back at the name')
    assert.equal(find(out, (n) => n.props.className === 'st-spin').length, 2, 'the running session and its folder still spin on the left while the shout rides on the right')
    const rows = find(out, (n) => (n.props.children || []).some((c) => cls(c) === 'st-wait'))
    assert.equal(rows.length, 3)
    for (const r of rows) {
      const kids = r.props.children
      const name = kids.findIndex((c) => cls(c) === 'st-rowname' || cls(c) === 'st-wsname')
      assert.ok(kids.findIndex((c) => cls(c) === 'st-wait') > name, 'the marker sits right of the name it points at')
    }
    const fly = showFly('w1', 'first')
    assert.equal(find(fly, (n) => n.props.className === 'st-wait').length, 2, 'glowing rows in the flyout too')
  })

  it('the flyout opens the whole nesting and marks busy work; the sidebar row mirrors the status', () => {
    show({
      workspaces: { items: [workspace('w1', 'first', ['session-a', 'session-b'])] },
      sessions: {
        byId: {
          'session-a': row('session-a', { running: true }),
          'session-b': row('session-b'),
          'kid-1': row('kid-1', { parentId: 'session-b', running: true, origin: 'subagent' }),
        },
      },
    })
    const fly = showFly('w1', 'first')
    const rows = find(fly, (n) => n.props.className === 'st-row')
    assert.equal(rows.length, 3, 'the nesting is open: parent, child and sub-agent all clickable')
    const spinner = (r) => find(r, (n) => n.props.className === 'st-spin').length
    assert.equal(spinner(rows[0]), 1, 'session-a is working')
    assert.equal(spinner(rows[2]), 1, 'the working sub-agent shows it on its own row')
    assert.equal(spinner(rows[1]), 0, 'session-b itself is idle')
    // The sidebar row for the same workspace shows the status without opening anything.
    const head = find(find(show({
      workspaces: { items: [workspace('w1', 'first', ['session-a'])] },
      sessions: { byId: { 'session-a': row('session-a', { running: true }) } },
    }), (n) => n.props.className === 'st-wshead')[0], (n) => n.props.className === 'st-spin')
    assert.equal(head.length, 1, 'spinner on the workspace row while work runs inside')
  })

  it('in the collapsed (rail) sidebar it renders one expand icon and nothing else', () => {
    const out = show({ workspaces: { items: [workspace('w1', 'first', [])] }, sessions: { byId: {} }, wide: false })
    assert.equal(find(out, (n) => n.props.className === 'st-rail').length, 1)
    assert.equal(find(out, (n) => n.props.className === 'st-wshead').length, 0)
  })
})

/**
 * The same components the plugin injects into the SHIPPED session menu (slot
 * sidebar.workspaces.session.menu.item), so the classic list keeps the tree's own actions.
 * The sandbox's t() echoes keys, which proves which label was chosen.
 */
const menuHook = () => [false, () => {}]
const renderItem = (Item, { sessionId = 'session-a', links = {}, items = [workspace('w1', 'first', ['session-a'])], archived = [], sessions = { 'session-a': row('session-a') } } = {}) => {
  host.workspaces = { list: store({ items, archivedSessionIds: archived, pinnedSessionIds: [] }) }
  host.sessions = { list: store({ ids: Object.keys(sessions), byId: sessions }) }
  linkStore.set(links)
  return render(Item({ sessionId, displayTitle: 'A', useMenuOpenState: menuHook }))
}
const shipButton = (out) => {
  const buttons = find(out, (n) => n.props.className === 'st-shipitem-plain')
  assert.equal(buttons.length, 1, 'one plain menu entry')
  assert.equal(buttons[0].props.role, 'menuitem')
  assert.equal(typeof buttons[0].props.onClick, 'function', 'the entry acts on click')
  return text(buttons[0].kids)
}

describe('the shipped session menu gets the tree actions (classic list)', () => {
  const item = (name) => shippedMenuItems[name] // bound in before(); read it per test

  it('a live workspace session gets add sub-session, summary and move under', () => {
    assert.equal(shipButton(renderItem(item('SubSessionMenuItem'))), 'menu.subsession')
    assert.equal(shipButton(renderItem(item('SubSessionSummaryMenuItem'))), 'menu.subsessionSummary')
    assert.equal(shipButton(renderItem(item('MoveUnderMenuItem'))), 'menu.moveUnder')
  })

  it('archived rows and sub-agent rows get none of them', () => {
    assert.equal(renderItem(item('SubSessionMenuItem'), { archived: ['session-a'] }), null)
    assert.equal(renderItem(item('SubSessionSummaryMenuItem'), { archived: ['session-a'] }), null)
    assert.equal(renderItem(item('MoveUnderMenuItem'), { archived: ['session-a'] }), null)
    // A sub-agent: the host parents it and no workspace lists it.
    const subagent = { 'kid-1': row('kid-1', { parentId: 'session-a', origin: 'subagent' }) }
    assert.equal(renderItem(item('SubSessionMenuItem'), { items: [], sessions: subagent, sessionId: 'kid-1' }), null)
    assert.equal(renderItem(item('MoveUnderMenuItem'), { items: [], sessions: subagent, sessionId: 'kid-1' }), null)
  })

  it('remove from sub-sessions appears only on a linked row', () => {
    assert.equal(renderItem(item('DetachMenuItem')), null, 'not linked: no entry')
    assert.equal(shipButton(renderItem(item('DetachMenuItem'), { links: { 'session-a': 'parent-x' } })), 'menu.detach')
  })

  it('a failure from any of them surfaces as a toast, since the classic list has no notice bar', () => {
    assert.equal(render(item('FlashToast')()), null, 'quiet when there is nothing to say')
    flashStore.show('the link was refused')
    assert.match(text(render(item('FlashToast')())), /the link was refused/)
  })

  it('while the classic list is up, the session menu also offers the tree again - and not while the tree is up', () => {
    assert.equal(renderItem(item('ToTreeMenuItem')), null, 'the tree is already showing')
    modeStore.set('classic')
    assert.equal(shipButton(renderItem(item('ToTreeMenuItem'))), 'menu.showTree')
    modeStore.set('tree')
  })
})

/**
 * Workspace management moved into the plugin (host.workspaces create/rename/delete), so the
 * classic list is no longer required for it. The controller is plain state + promises; the
 * sandbox host records the calls.
 */
describe('the tree manages workspaces too', () => {
  const calls = []
  const stub = () => {
    host.workspaces = {
      list: store({ items: [], archivedSessionIds: [], pinnedSessionIds: [] }),
      create: async (input) => { calls.push(['create', input]); return { workspaceId: 'w-new' } },
      rename: async (id, title) => { calls.push(['rename', id, title]); return { workspaceId: id } },
      delete: async (id) => { calls.push(['delete', id]) },
    }
  }

  it('add registers the trimmed folder path with the host and closes', async () => {
    calls.length = 0
    stub()
    workspacer.openAdd()
    workspacer.setDraft('  D:/projects/my-game  ')
    await workspacer.confirm()
    assert.equal(calls.length, 1)
    assert.equal(calls[0][0], 'create')
    assert.equal(calls[0][1].path, 'D:/projects/my-game') // field by field: the payload object is made inside the vm realm
    assert.equal(workspacer.getState().open, false, 'the dialog closed')
  })

  it('rename sends the trimmed title; a refused name keeps the dialog open with the error', async () => {
    calls.length = 0
    stub()
    workspacer.openRename('w1', 'first')
    workspacer.setDraft('  renamed  ')
    await workspacer.confirm()
    assert.deepEqual(calls, [['rename', 'w1', 'renamed']])
    assert.equal(workspacer.getState().open, false)
    host.workspaces.rename = async () => { throw new Error('name taken') }
    workspacer.openRename('w1', 'first')
    workspacer.setDraft('renamed')
    await workspacer.confirm()
    assert.equal(workspacer.getState().open, true, 'the name can be fixed in place')
    assert.match(workspacer.getState().error, /name taken/)
    workspacer.close()
  })

  it('remove asks first (prompt with the title) and deregisters only on confirm', async () => {
    calls.length = 0
    stub()
    workspacer.openDelete('w1', 'first')
    assert.match(text(render(WorkspaceDialog())), /ws\.delete\.prompt/)
    assert.deepEqual(calls, [], 'opening the prompt alone removes nothing')
    await workspacer.confirm()
    assert.deepEqual(calls, [['delete', 'w1']])
    assert.equal(workspacer.getState().open, false)
  })

  it('the empty sidebar offers adding a workspace by path, with classic still one click away', () => {
    const out = show({ workspaces: { items: [] }, sessions: { byId: {} } })
    const add = find(out, (n) => n.tag === 'button' && /side\.addWorkspace/.test(text(n.kids)))
    assert.equal(add.length, 1, 'one add-workspace button in the empty state')
    assert.equal(typeof add[0].props.onClick, 'function')
    assert.equal(find(out, (n) => n.tag === 'button' && /state\.openClassic/.test(text(n.kids))).length, 1)
  })

  it('the dialog shows a path field to add and closes again when told to', () => {
    assert.equal(render(WorkspaceDialog()), null, 'quiet while closed')
    workspacer.openAdd()
    const out = render(WorkspaceDialog())
    assert.match(text(out), /ws\.add\.title/)
    assert.equal(find(out, (n) => n.tag === 'input').length, 1)
    workspacer.close()
    assert.equal(render(WorkspaceDialog()), null)
  })
})

/** Last, because the done-store remembers the running→idle edge in the shared sandbox storage. */
describe('the hover flyout', () => {
  it('opens a session and steps out of the way, and carries a search field', () => {
    show({ workspaces: { items: [workspace('w1', 'first', ['session-a'])] }, sessions: { byId: { 'session-a': row('session-a') } } })
    let closed = 0
    const fly = showFly('w1', 'first', { onClose: () => { closed += 1 } })
    assert.equal(fly.tag, 'div')
    assert.equal(find(fly, (n) => n.props.className === 'st-side st-fly').length, 1, 'the fixed flyout panel')
    assert.equal(find(fly, (n) => n.tag === 'input').length, 1, 'searchable')
    const rows = find(fly, (n) => n.props.className === 'st-row')
    rows[0].props.onClick()
    assert.equal(closed, 1, 'clicking through closes the flyout')
  })

  it('the workspace row turns to a green dot when the answer finished while nobody watched', () => {
    const sessions = (running) => ({ ids: ['session-a'], byId: { 'session-a': row('session-a', { running }) } })
    doneStore.sync(sessions(true)) // the answer starts
    doneStore.sync(sessions(false)) // and finishes unseen
    const out = show({ workspaces: { items: [workspace('w1', 'first', ['session-a'])] }, sessions: { byId: { 'session-a': row('session-a') } } })
    const head = find(out, (n) => n.props.className === 'st-wshead')[0]
    const dots = find(head, (n) => typeof n.props.className === 'string' && n.props.className.includes('st-dot-done'))
    assert.equal(dots.length, 1, 'finished work reported on the workspace row')
    assert.equal(find(head, (n) => n.props.className === 'st-spin').length, 0)
  })
})

describe('the bundle registration (apply)', () => {
  const baseCtx = () => ({
    effect: () => {}, // run no effects: style tags and the links fetch are not this test's concern
    locale: { register: () => {}, bind: () => (key) => key },
    sessions: { list: store({ ids: [], byId: {}, phase: 'ready', projectionsBySession: {} }) },
    workspaces: { list: store({ items: [], archivedSessionIds: [], pinnedSessionIds: [], phase: 'ready', state: 'idle', error: null }) },
    uiWorkspace: { openSession: () => {}, openWorkspace: () => {} },
    slots: { inject: () => {}, register: () => () => {} },
  })

  it('declares uiSession in inject — reading a service the context was not told to provide THROWS (v0.11.0 took the whole sidebar down this way)', () => {
    assert.ok(bundleDef.inject.includes('uiSession'))
  })

  it('a context that cannot serve uiSession still gets a working tree, just without the glow', () => {
    const ctx = baseCtx()
    Object.defineProperty(ctx, 'uiSession', { get() { throw new Error('cannot get property "uiSession" without inject') } })
    assert.doesNotThrow(() => bundleDef.apply(ctx))
    assert.equal(host.status, null)
  })

  it('a served uiSession becomes the status store the rows glow from', () => {
    const ctx = baseCtx()
    const status = { getSnapshot: () => new Map(), subscribe: () => () => {} }
    ctx.uiSession = { sessionStatus: status }
    bundleDef.apply(ctx)
    assert.equal(host.status, status)
    host.status = null // leave the stubbed stores of the render tests alone again
  })
})
