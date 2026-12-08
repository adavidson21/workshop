#!/usr/bin/env python3
"""Docket on its own, in headless Chrome: this repo served as a static site, the way docket.alexisdavidson.org
serves it, with no Workshop agent. Checks that the page loads with no errors, picks browser storage, moves an
old localStorage board in once, saves and reloads, makes backups, and registers its own service worker.

  pip install playwright && python -m playwright install chromium
  python apps/tasks/test/e2e.py

Tasks inside Workshop (the shell, the agent, two windows in sync) is checked by Workshop's tests/e2e.py,
which runs against a checkout of this repo. Exit 1 if any check fails."""
import functools, http.server, json, os, sys, tempfile, threading
from playwright.sync_api import sync_playwright

# Tasks is apps/tasks/ in Workshop: its files are in APP_DIR, and the static site is Workshop's root (Tasks'
# page loads Workshop's shared files).
APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(os.path.dirname(APP_DIR))
FIX = os.path.join(APP_DIR, 'test', 'fixtures')
PORT = 8812
SITE = f'http://127.0.0.1:{PORT}'
APP = SITE + '/apps/tasks/'


class Static(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


failed = []
def check(name, ok):
    print(('PASS  ' if ok else 'FAIL  ') + name)
    if not ok: failed.append(name)


# Globals the page defines beyond a blank page, minus the shared classic scripts. Tasks is ES modules, so only
# its test hook should remain.
GLOBALS = """() => {
  const f = document.createElement('iframe'); document.body.appendChild(f);
  const blank = new Set(Object.getOwnPropertyNames(f.contentWindow)); f.remove();
  const shared = new Set(['WorkshopTheme', 'WorkshopSw', 'XLSX', 'cptable', 'make_xlsx_lib', 'DO_NOT_EXPORT_CODEPAGE']);
  return Object.getOwnPropertyNames(window).filter(n => !blank.has(n) && !shared.has(n)).sort();
}"""


def ado_on(pg):
    """Tasks on its own page has no Azure DevOps (shared/ado.js), so checks of its ADO parts turn it on by hand."""
    pg.evaluate("() => import('/shared/ado.js').then(m => { m.setAdo(true); window.__tasks.render(); })"); pg.wait_for_timeout(150)


def main():
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(Static, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    with open(os.path.join(FIX, 'today-localstorage.json')) as f: legacy = json.load(f)
    want = sorted(t['title'] for t in legacy['tasks'])
    titles = "() => window.__tasks.state.tasks.map(t => t.title).sort()"

    with sync_playwright() as p:
        b = p.chromium.launch(channel='chrome') if os.path.exists('/usr/bin/google-chrome') and not os.environ.get('CI') else p.chromium.launch()
        ctx = b.new_context(viewport={'width': 1280, 'height': 800}, accept_downloads=True)
        pg = ctx.new_page()
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        # The SDK probes /api/health for a Workshop agent on this site; its 404 is expected here.
        pg.on('console', lambda m: m.type == 'error' and not m.text.startswith('Failed to load resource') and errors.append(m.text))

        # A board saved by the localStorage versions moves into browser storage once.
        pg.goto(SITE + '/manifest.webmanifest')
        pg.evaluate("raw => localStorage.setItem('prioritizer.v1', raw)", json.dumps(legacy))
        pg.goto(APP)
        pg.wait_for_function('window.__tasks && document.querySelector("#syncBtn")', timeout=15000)
        pg.wait_for_timeout(1200)
        check('Tasks opens on its own at the site root', pg.title() == 'Tasks')
        check('a board that already has tasks never opens the tour', pg.locator('.sheet.tour').count() == 0)
        check('it has the standalone top bar', pg.locator('.ws-bar .here').text_content() == 'Tasks')
        check('only its test hook is left on window', pg.evaluate(GLOBALS) == ['__tasks'])
        check('with no Workshop, it uses browser storage', pg.evaluate("""async () => { const {connect} = await import('/shared/workshop-sdk.js');
          const ws = await connect({app: 'tasks'}); return ws.mode + '/' + ws.backend; }""") == 'browser/browser')
        check('the old browser board moves in on first load', pg.evaluate(titles) == want)
        stored = pg.evaluate("""() => new Promise(res => { const r = indexedDB.open('workshop'); r.onsuccess = () => {
          const q = r.result.transaction('data').objectStore('data').get('tasks/tasks'); q.onsuccess = () => res(q.result); }; })""")
        check('the board is saved as a tasks.tasks envelope, the format Workshop reads', stored and stored['schema'] == 'tasks.tasks' and len(stored['items']) == len(want))
        check('the old copy is kept, and marked as moved', pg.evaluate("localStorage.getItem('prioritizer.v1') !== null && localStorage.getItem('prioritizer.v1.moved') !== null"))
        # Names on the old board become contacts in this browser's people directory, and tasks keep their ids.
        pg.wait_for_function("() => !window.__tasks.state.tasks.some(t => t.people)", timeout=10000)
        who = pg.evaluate("""async () => { const {connect} = await import('/shared/workshop-sdk.js'); const ws = await connect({app: 'tasks'});
          const d = await ws.people.get(); const P = window.__tasks;
          return [d.people.map(p => [p.name, p.relation]).sort(), P.state.tasks.filter(t => t.who.length).every(t => t.who.every(id => d.byId.has(id)))]; }""")
        check('names on old tasks become directory contacts, and tasks keep ids', who[0] == [['DevA', 'contact'], ['DevB', 'contact']] and who[1])
        # Quick add: @group assigns the group; a new @name adds a contact.
        pg.evaluate("""async () => { const {connect} = await import('/shared/workshop-sdk.js'); const ws = await connect({app: 'tasks'});
          const d = await ws.people.get(); await ws.people.add({kind: 'group', name: 'Leadership', members: d.people.map(p => p.id)}); }""")
        pg.wait_for_timeout(600)
        added = pg.evaluate("""async () => { const m = await import('/apps/tasks/js/actions.js'); const t1 = m.addTask('Ask about budget @leadership'); const t2 = m.addTask('Call @newperson');
          await new Promise(r => setTimeout(r, 800)); const {getDirectory, namesOf} = await import('/apps/tasks/js/directory-model.js');
          const out = [namesOf(t1.who), namesOf(window.__tasks.state.tasks.find(t => t.id === t2.id).who)];
          const P = window.__tasks; P.state.tasks = P.state.tasks.filter(t => t.id !== t1.id && t.id !== t2.id); P.commit(); await P.saved(); return out; }""")
        check('Quick add: @leadership assigns the group, @newperson adds a contact', added == [['Leadership'], ['Newperson']])

        pg.evaluate("() => { const P = window.__tasks; P.state.tasks = P.state.tasks.filter(t => t.id !== 't7'); P.commit(); return P.saved(); }")
        pg.reload(); pg.wait_for_function('window.__tasks', timeout=15000); pg.wait_for_timeout(1200)
        check('it moves only once: a deleted task stays deleted after reload', pg.evaluate(titles) == [t for t in want if t != 'Untriaged idea'])

        pg.click('#syncBtn'); pg.wait_for_timeout(200)
        menu = pg.inner_text('.menu')
        check('the file menu says the board is saved in this browser', 'Saved in this browser' in menu and 'Download a backup' in menu)
        check('no Connect item off https (pairing needs the real site)', 'Use Workshop on this computer' not in menu)
        items = pg.evaluate("""async () => { const m = await import('/apps/tasks/js/connect.js');
          return [m.connectItems({mode: 'browser', storage: 'indexeddb'}), m.connectItems({mode: 'hosted', storage: 'agent'}), m.connectItems({mode: 'browser', storage: 'device'})]; }""")
        check('paired, the file menu offers to stop using Workshop on this computer', 'Stop using Workshop on this computer' in items[1] and items[2] == '')
        pg.keyboard.press('Escape')
        with pg.expect_download() as dl: pg.evaluate('window.__tasks.downloadBackup()')
        path = os.path.join(tempfile.mkdtemp(), dl.value.suggested_filename); dl.value.save_as(path)
        with open(path) as f: bundle = json.load(f)
        check('a backup is a Workshop bundle with all three collections', bundle['schema'] == 'workshop.bundle'
              and sorted(c['collection'] for c in bundle['collections']) == ['lists', 'settings', 'tasks'])

        # ---------- The Inbox (Tasks 8.0.0): rows sorted with one key; Enter or a click opens the drawer ----------
        P = 'window.__tasks'
        tid = pg.evaluate(f"""() => {{ const P = {P}, t = P.state.tasks.filter(t => !t.done).sort((a, b) => a.rank - b.rank)[0];
          t.value = null; t.effort = null; P.commit(); return t.id; }}""")
        pg.keyboard.press('3'); pg.wait_for_timeout(300)
        check('3 focuses Today\'s Inbox: rows, and no card in the column', pg.evaluate(f'{P}.state.view') == 'today' and pg.locator('.col-inbox.colon .inrows .row').count() >= 1 and pg.locator('.col-inbox .tri-card').count() == 0)
        pg.click(f'.col-inbox .inrows .row[data-id="{tid}"] .title'); pg.wait_for_timeout(300)
        check('clicking an Inbox task opens it in the drawer, like any task, with sort buttons on top',
              pg.evaluate("document.getElementById('app').classList.contains('drawer-open')") and pg.input_value('#drawer .d-title') == pg.evaluate(f"() => {P}.state.tasks.find(t => t.id === '{tid}').title")
              and pg.locator('#drawer .dsort [data-d=sort]').count() == 4 and pg.locator('.col-inbox .tri-card').count() == 0)
        pg.click('#drawer .dsort [data-d=sort][data-v="4"]'); pg.wait_for_timeout(300)
        t = pg.evaluate(f'() => {P}.state.tasks.find(t => t.id === "{tid}")')
        check('a sort button in the drawer sorts it like the 4 key (effort M) and it leaves the Inbox', t['value'] == 4 and t['effort'] == 'M'
              and pg.locator(f'.col-inbox .inrows .row[data-id="{tid}"]').count() == 0 and pg.locator('#drawer .dsort').count() == 0)
        pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
        pg.evaluate(f'() => {{ const t = {P}.state.tasks.find(t => t.id === "{tid}"); t.title = "Write the Q4 guide"; {P}.commit(); }}')
        # One key: 1 to 4 on a selected Inbox row sorts it by value, with effort M when it has none.
        t2, t3 = pg.evaluate(f"""() => {{ const P = {P}, ts = P.state.tasks.filter(t => !t.done && !t.pr && !t.waiting && t.id !== '{tid}').sort((a, b) => a.rank - b.rank);
          ts[0].value = null; ts[0].effort = null; ts[1].value = null; ts[1].effort = null; P.state.view = 'today'; P.commit(); return [ts[0].id, ts[1].id]; }}""")
        pg.wait_for_timeout(200)
        pg.focus(f'.col-inbox .row[data-id="{t2}"]'); pg.keyboard.press('3'); pg.wait_for_timeout(250)
        t = pg.evaluate(f'() => {P}.state.tasks.find(t => t.id === "{t2}")')
        check('3 on an Inbox row sorts it (1 is High): value Low, effort M, out of the Inbox', t['value'] == 2 and t['effort'] == 'M' and pg.locator(f'.col-inbox .row[data-id="{t2}"]').count() == 0)
        check('a toast says what it did, with Undo', 'Sorted: Low, effort M' in pg.inner_text('#toast'))
        pg.hover(f'.col-inbox .row[data-id="{t3}"]'); pg.click(f'.col-inbox .row[data-id="{t3}"] .qv[data-qv="4"]'); pg.wait_for_timeout(250)
        t = pg.evaluate(f'() => {P}.state.tasks.find(t => t.id === "{t3}")')
        check('the value buttons on a hovered Inbox row do the same', t['value'] == 4 and t['effort'] == 'M')
        stale = pg.evaluate(f"""() => {{ const P = {P}, t = P.state.tasks.find(t => t.id === '{t3}'); const d = new Date(); d.setDate(d.getDate() - 40);
          t.ageFrom = d.toLocaleDateString('en-CA'); t.due = null; P.commit(); return P.isStale(t); }}""")
        pg.wait_for_timeout(200)
        check('a stale task stays out of the Inbox (Tasks 7.0.0)', stale and pg.locator(f'.col-inbox .row[data-id="{t3}"]').count() == 0)
        pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
        if pg.locator('.col.colon').count(): pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
        check('Esc leaves the Inbox', pg.locator('.col.colon').count() == 0)

        # ---------- Card sort (Tasks 9.1.0): one task at a time, one key each ----------
        ids = pg.evaluate(f"""() => {{ const P = {P}, L = P.state.lists[0].id, d = new Date().toLocaleDateString('en-CA');
          const ids = ['sr1', 'sr2', 'sr3', 'sr4'];
          ids.forEach((id, i) => P.state.tasks.push({{id, title: 'Sort me ' + (i + 1), listId: L, done: false, value: null, effort: null, who: [], rank: 900 + i, ageFrom: d, createdAt: d}}));
          P.state.view = 'today'; P.commit(); return ids; }}""")
        pg.wait_for_timeout(250)
        check('To sort offers Card sort when there is more than one task', pg.locator('.col-inbox [data-sortrun]').count() == 1)
        pg.click('#main'); pg.keyboard.press('o'); pg.wait_for_timeout(300)
        n_run = pg.evaluate("() => +document.querySelector('.sortrun .sr-count').textContent.match(/of (\\d+)/)[1]")
        check('O opens one task at a time, with how many there are', pg.locator('#modal .sheet.sortrun').count() == 1 and n_run >= 4)
        first = pg.inner_text('.sortrun h3')
        pg.keyboard.press(']'); pg.keyboard.press('2'); pg.wait_for_timeout(200)
        t = pg.evaluate(f"() => {P}.state.tasks.find(t => t.title === {json.dumps(first)})")
        check('] then 2 sorts it Medium, size L, and shows the next one', t['value'] == 3 and t['effort'] == 'L' and pg.inner_text('.sortrun h3') != first)
        second = pg.inner_text('.sortrun h3')
        pg.keyboard.press('t'); pg.wait_for_timeout(200)
        check('T puts it on Today and moves on', pg.evaluate(f"() => {P}.state.tasks.find(t => t.title === {json.dumps(second)}).focusOn") is not None and pg.inner_text('.sortrun h3') != second)
        third = pg.inner_text('.sortrun h3')
        pg.keyboard.press('s'); pg.wait_for_timeout(200)
        check('S skips it, unsorted', pg.evaluate(f"() => {P}.state.tasks.find(t => t.title === {json.dumps(third)}).value") is None)
        pg.keyboard.press('Backspace'); pg.wait_for_timeout(200)
        check('Backspace goes back to the one before', pg.inner_text('.sortrun h3') == third)
        pg.keyboard.press('Escape'); pg.wait_for_timeout(250)
        check('Esc stops; what was sorted stays sorted', pg.locator('#modal .sheet.sortrun').count() == 0 and pg.evaluate(f"() => {P}.state.tasks.find(t => t.title === {json.dumps(first)}).value") == 3)
        pg.evaluate(f"() => {{ const P = {P}; P.state.tasks = P.state.tasks.filter(t => !t.id.startsWith('sr')); P.commit(); }}")
        pg.wait_for_timeout(200)

        # ---------- Today's width (Tasks 9.1.0): drag its left edge; double-click resets ----------
        if pg.viewport_size['width'] >= 1100 and pg.locator('.col-today .t3grip').count():
            w0 = pg.evaluate("document.querySelector('.col-today').getBoundingClientRect().width")
            g = pg.locator('.col-today .t3grip').bounding_box()
            pg.mouse.move(g['x'] + 4, g['y'] + 40); pg.mouse.down(); pg.mouse.move(g['x'] - 96, g['y'] + 40, steps=4); pg.mouse.up(); pg.wait_for_timeout(200)
            w1 = pg.evaluate("document.querySelector('.col-today').getBoundingClientRect().width")
            check('dragging Today\'s left edge makes it wider, and the width is kept', w1 > w0 + 40 and pg.evaluate("document.querySelector('.today3').style.getPropertyValue('--tw')") != '')
            pg.dblclick('.col-today .t3grip'); pg.wait_for_timeout(200)
            check('double-clicking the edge resets it', pg.evaluate("document.querySelector('.today3').style.getPropertyValue('--tw')") == '')

        # ---------- Today: Inbox, Up next and Today; Plan week ----------
        check('Today has the Inbox, Up next and Today columns', pg.evaluate("() => [...document.querySelectorAll('main .col')].map(c => c.dataset.col)") == ['inbox', 'rank', 'today'] and pg.locator('.col-rank.upnext').count() == 1)
        check('no Needs you strip and no Now card', pg.locator('.needs').count() == 0 and pg.locator('.nowcard').count() == 0)
        check('the sidebar: Today, All tasks, People and Done (Tasks 12.5.0), no group headings and no lists',
              pg.evaluate("() => [...document.querySelectorAll('#snav .sitem')].map(b => b.dataset.nav)") == ['today', 'all', 'people', 'archive']
              and pg.locator('#snav .snav-h').count() == 0 and pg.locator('#slists').count() == 0)
        check('Today is named for its day, with the date and the day arrows', pg.inner_text('#phead h1') == pg.evaluate("new Date().toLocaleDateString(undefined, {weekday: 'long'})")
              and pg.locator('#phead .pdate').count() == 1 and pg.locator('#phead [data-dayjump]').count() == 2)
        ids = pg.evaluate(f"""() => {{ const P = {P}, t0 = new Date().toLocaleDateString('en-CA');
          P.state.tasks.filter(t => !t.done).forEach(t => {{ t.value = t.value || 3; t.effort = t.effort || 'S'; t.focusOn = null; t.waiting = false; t.nudgeOn = null; t.who = []; t.ageFrom = t0; delete t.cameBack; }});
          P.commit(); return P.state.tasks.filter(t => !t.done && !t.pr).sort((a, b) => a.rank - b.rank).map(t => t.id); }}""")
        pg.wait_for_timeout(200)
        check('Up next shows the top 5, then Show all', pg.locator('.col-rank.upnext .ranklist > .row').count() == min(5, len(ids)) and (len(ids) <= 5 or pg.locator('.col-rank [data-planweek=on].showall').count() == 1))
        pg.keyboard.press('4'); pg.wait_for_timeout(250)
        check('4 opens Week: the full ranked list with its two lenses, To sort and Today as rails', pg.locator('.today3.planweek').count() == 1 and pg.locator('.col-rank [data-lens]').count() == 2
              and pg.locator('.col-inbox.rail').count() == 1 and pg.locator('.col-today.rail').count() == 1 and pg.locator('.col-rank .ranklist > .row').count() == len(ids))
        pg.keyboard.press('4'); pg.wait_for_timeout(250)
        check('4 again closes it', pg.locator('.today3.planweek').count() == 0 and pg.locator('.col-rank.upnext').count() == 1)
        pg.locator(f'.col-rank .row[data-id="{ids[1]}"]').drag_to(pg.locator('.col-today [data-zone=today]')); pg.wait_for_timeout(300)
        check('dragging a task from Up next to Today picks it', pg.evaluate(f"() => {P}.state.tasks.find(t => t.id === '{ids[1]}').focusOn") == pg.evaluate("new Date().toLocaleDateString('en-CA')"))
        check('a picked task leaves Up next', pg.locator(f'.col-rank .row[data-id="{ids[1]}"]').count() == 0)
        pg.locator(f'.col-today .row[data-id="{ids[1]}"]').drag_to(pg.locator(f'.col-rank .row[data-id="{ids[0]}"]')); pg.wait_for_timeout(300)
        check('dragging it back to Up next takes it off Today', pg.evaluate(f"() => {P}.state.tasks.find(t => t.id === '{ids[1]}').focusOn") is None)
        pg.evaluate(f"() => {{ const P = {P}, t = P.state.tasks.find(t => t.id === '{ids[2]}'); t.value = null; t.effort = null; P.commit(); }}"); pg.wait_for_timeout(200)
        if pg.locator(f'.col-inbox .row[data-id="{ids[2]}"]').count(): pg.locator(f'.col-inbox .row[data-id="{ids[2]}"]').drag_to(pg.locator('.col-rank [data-zone=rank]')); pg.wait_for_timeout(300)
        check('a task dragged from the Inbox to Up next is sorted Medium, effort M', pg.evaluate(f"() => {{ const t = {P}.state.tasks.find(t => t.id === '{ids[2]}'); return [t.value, t.effort]; }}") == [3, 'M'])
        pg.click('.col-rank .colh [data-planweek=on]'); pg.wait_for_timeout(200)
        pg.click('.col-rank [data-lens=eisen]'); pg.wait_for_timeout(200)
        check('Eisenhower in Plan week: four quadrants, Inbox and Today as rails', pg.locator('.col-inbox.rail').count() == 1 and pg.locator('.col-today.rail').count() == 1 and pg.locator('.quad').count() == 4)
        pg.click('.col-today.rail .railbtn'); pg.wait_for_timeout(200)
        check('a rail closes Plan week and goes back to List', pg.evaluate(f'{P}.state.lens') == 'rank' and pg.locator('.col.rail').count() == 0 and not pg.evaluate(f'{P}.ui.planWeek'))
        pg.evaluate(f"() => {{ const P = {P}; P.state.view = 'eisen'; P.render(); }}"); pg.wait_for_timeout(150)
        check('an old view name (eisen) opens Today in Plan week with that lens', pg.evaluate(f'[{P}.state.view, {P}.state.lens, !!{P}.ui.planWeek]') == ['today', 'eisen', True])
        pg.keyboard.press('4'); pg.wait_for_timeout(150)
        pg.evaluate(f"() => {{ const P = {P}, t = P.state.tasks.find(t => t.id === '{ids[3]}'); t.value = null; t.effort = null; P.commit(); }}")
        pg.set_viewport_size({'width': 960, 'height': 800}); pg.wait_for_timeout(250)
        check('a narrower window shows the Inbox as a bar above the columns', pg.is_visible('.inbar') and not pg.is_visible('.col-inbox'))
        pg.click('.inbar'); pg.wait_for_timeout(200)
        check('which opens the Inbox over the page', pg.is_visible('.col-inbox .colbody'))
        pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
        pg.set_viewport_size({'width': 1280, 'height': 800}); pg.wait_for_timeout(200)
        pg.evaluate(f"() => {{ const P = {P}, t = P.state.tasks.find(t => t.id === '{ids[3]}'); t.value = 3; t.effort = 'S'; P.commit(); }}")
        pg.keyboard.press('1'); pg.wait_for_timeout(150)
        added = pg.evaluate("""async () => { window.__tasks.state.view = 'today'; const m = await import('/apps/tasks/js/actions.js'); const t = m.addTask('Fresh idea'); return [t.focusOn, window.__tasks.inboxQueue ? 1 : 1]; }""")
        pg.wait_for_timeout(150)
        check('a new task on Today lands in the Inbox, not on Today', added[0] is None and pg.locator('.col-today .row').filter(has_text='Fresh idea').count() == 0)
        pg.evaluate(f"() => {{ const P = {P}; P.state.tasks = P.state.tasks.filter(t => t.title !== 'Fresh idea'); P.commit(); }}")

        # ---------- Day view (WS12): set the sprint, templates, plan tasks, lose a block, shift, undo, reload ----------
        P = 'window.__tasks'
        pg.keyboard.press('2'); pg.wait_for_timeout(300)
        check('2 opens the Day view, which asks when a sprint starts', pg.evaluate(f'{P}.state.view') == 'day' and pg.locator('#dpSetup').count() == 1)
        pg.click('#dpSetup button.primary'); pg.wait_for_timeout(300)
        check('starting a sprint adds example templates', pg.evaluate(f'{P}.dp.templates.length') == 3 and pg.evaluate(f'{P}.dp.sprint.anchor') is not None)
        # Every day a workday, so today has blocks whatever day the test runs.
        pg.click('[data-dp=settings]'); pg.wait_for_timeout(200)
        for n in range(7):
            box = pg.locator(f'.dsettings [data-wd="{n}"]')
            if not box.is_checked(): box.check()
        # Two templates on the same day number show an error and block saving.
        pg.click('.dsettings [data-addtpl]'); pg.wait_for_timeout(100)
        pg.locator('.dsettings [data-tf=days]').last.fill('1'); pg.locator('.dsettings [data-tf=days]').last.dispatch_event('change')
        check('Settings shows an error when two templates match a day', 'Day 1 is in' in pg.inner_text('.dsettings .derr'))
        pg.click('.dsettings [data-savesettings]'); pg.wait_for_timeout(100)
        check('and does not save it', pg.locator('.dsettings').count() == 1)
        pg.locator('.dsettings [data-deltpl]').last.click(); pg.wait_for_timeout(100)
        pg.click('.dsettings [data-savesettings]'); pg.wait_for_timeout(300)
        check('settings save once the overlap is gone', pg.locator('.dsettings').count() == 0 and pg.evaluate(f'{P}.dp.sprint.workdays.length') == 7)
        secs = pg.evaluate("() => [...document.querySelectorAll('.dsec')].map(s => s.dataset.sec)")
        check('today shows the Planning day template (day 1)', len(secs) == 3 and 'sprint' in pg.inner_text('#phead').lower() and 'day 1 of' in pg.inner_text('#phead').lower())
        check('the tray starts on the Today list (Tasks 7.0.0)', pg.locator('[data-dp=tray-today][aria-selected=true]').count() == 1)
        pg.click('[data-dp=tray-all]'); pg.wait_for_timeout(200)
        open_ids = pg.evaluate(f"() => {P}.state.tasks.filter(t => !t.done).sort((a, b) => a.rank - b.rank).map(t => t.id)")
        # 1) keyboard: select a task, P, then 2 for the second block
        pg.focus(f'.dtray .row[data-id="{open_ids[0]}"]'); pg.keyboard.press('p'); pg.wait_for_timeout(150); pg.keyboard.press('2'); pg.wait_for_timeout(300)
        # 2) drag a task onto the first block
        pg.locator(f'.dtray .row[data-id="{open_ids[1]}"]').drag_to(pg.locator(f'.dsec[data-sec="{secs[0]}"] .rows')); pg.wait_for_timeout(300)
        # 3) the task drawer's Plan for field
        pg.click(f'.dtray .row[data-id="{open_ids[2]}"] .title'); pg.wait_for_timeout(200)
        pg.select_option('#drawer [data-f=plansec]', secs[0]); pg.wait_for_timeout(200); pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
        slots = "() => { const d = window.__tasks.dp.days[new Date().toLocaleDateString('en-CA')]; return d ? Object.fromEntries(d.slots.map(s => [s.taskId, s.sectionId])) : {}; }"
        got = pg.evaluate(slots)
        check('tasks slot by keyboard, by drag and from the drawer', got.get(open_ids[0]) == secs[1] and got.get(open_ids[1]) == secs[0] and got.get(open_ids[2]) == secs[0])
        check('slotted tasks leave the tray', pg.locator(f'.dtray .row[data-id="{open_ids[0]}"]').count() == 0)
        # One today (Tasks 7.0.0): a task in today's block is on the Today list, and Today groups it under its block.
        t0s = pg.evaluate("new Date().toLocaleDateString('en-CA')")
        check('a task planned into a block today is on the Today list', all(pg.evaluate(f"() => {P}.state.tasks.find(t => t.id === '{i}').focusOn") == t0s for i in open_ids[:3]))
        pg.keyboard.press('1'); pg.wait_for_timeout(300)
        check('Today groups its tasks under the day\'s blocks, with Not scheduled last', pg.locator('.col-today .tblk').count() == len(secs) + 1
              and pg.locator(f'.col-today .tblk-rows[data-sec="{secs[1]}"] .row[data-id="{open_ids[0]}"]').count() == 1
              and pg.locator(f'.col-today .tblk-rows[data-sec="{secs[0]}"] .row[data-id="{open_ids[1]}"]').count() == 1
              and pg.locator('.col-today .tblk.loose').count() == 1)
        pg.locator(f'.col-today .row[data-id="{open_ids[2]}"]').drag_to(pg.locator(f'.col-today .tblk-rows[data-sec="{secs[1]}"]')); pg.wait_for_timeout(300)
        check('dragging a task onto another block on Today plans it there', pg.evaluate(slots).get(open_ids[2]) == secs[1])
        pg.focus(f'.col-today .row[data-id="{open_ids[2]}"]'); pg.keyboard.press('t'); pg.wait_for_timeout(300)
        check('taking it off Today takes it out of its block too', pg.evaluate(f"() => {P}.state.tasks.find(t => t.id === '{open_ids[2]}').focusOn") is None and open_ids[2] not in pg.evaluate(slots))
        pg.evaluate(f"() => {{ const P = {P}, t = P.state.tasks.find(t => t.id === '{open_ids[2]}'); t.focusOn = null; P.commit(); }}")
        pg.keyboard.press('2'); pg.wait_for_timeout(300)
        pg.click(f'.dtray .row[data-id="{open_ids[2]}"] .title'); pg.wait_for_timeout(200)
        pg.select_option('#drawer [data-f=plansec]', secs[0]); pg.wait_for_timeout(200); pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
        # Lost this block: the first block's tasks go to the next open block (the default).
        pg.click(f'.dsec[data-sec="{secs[0]}"] [data-dp=secmenu]'); pg.click('.menu [data-sm=lose]'); pg.wait_for_timeout(150)
        pg.click('.modal [data-ok]'); pg.wait_for_timeout(300)
        got = pg.evaluate(slots)
        check('lost this block moves its tasks to the next open block', got.get(open_ids[1]) == secs[1] and got.get(open_ids[2]) == secs[1] and pg.locator(f'.dsec[data-sec="{secs[0]}"].lost').count() == 1)
        times = "() => window.__tasks.dp.days[new Date().toLocaleDateString('en-CA')].sections.map(s => s.around)"
        before = pg.evaluate(times)
        pg.click(f'.dsec[data-sec="{secs[1]}"] [data-dp=secmenu]'); pg.click('.menu [data-sm=shift]'); pg.wait_for_timeout(150)
        pg.click('.modal [data-m="30"]'); pg.wait_for_timeout(300)
        after = pg.evaluate(times)
        check('shift the rest of the day moves later blocks by 30 minutes', after[0] == before[0] and after[1] != before[1])
        pg.keyboard.press('Control+z'); pg.wait_for_timeout(300)
        check('Ctrl+Z undoes the shift', pg.evaluate(times) == before)
        pg.keyboard.press('Control+Shift+z'); pg.wait_for_timeout(200); pg.keyboard.press('Control+z'); pg.wait_for_timeout(200)
        # Escaping: a block named <script> and a task titled <script> render as text.
        pg.evaluate(f"() => {{ const P = {P}; P.state.tasks.find(t => t.id === '{open_ids[1]}').title = '<script>alert(1)</script>'; P.commit(); }}")
        pg.click(f'.dsec[data-sec="{secs[2]}"] [data-dp=secmenu]'); pg.click('.menu [data-sm=edit]'); pg.wait_for_timeout(150)
        pg.fill('.modal [name=name]', '<img src=x onerror=alert(1)>'); pg.click('.modal .btn.primary'); pg.wait_for_timeout(300)
        check('block names and task titles are escaped', pg.locator('main img').count() == 0 and pg.locator('main script').count() == 0
              and '<img src=x' in pg.inner_text(f'.dsec[data-sec="{secs[2]}"] h3') and '<script>' in pg.inner_text('main'))
        # Add meetings (Tasks 10.4.0): typed lines and an .ics file, read in the browser, become meetings blocks.
        nsec = pg.locator('.dsec').count()
        pg.click('main'); pg.keyboard.press('m'); pg.wait_for_timeout(200)
        check('M opens Add meetings', pg.locator('.modal .dmeet').count() == 1)
        pg.fill('.dmeet textarea', '7:00am Early sync 15m\nnot a meeting'); pg.wait_for_timeout(100)
        ics_day = pg.evaluate(f'{P}.state.view') and pg.input_value('#dpDate').replace('-', '')
        pg.set_input_files('.dmeet [name=ics]', files=[{'name': 'cal.ics', 'mimeType': 'text/calendar',
            'buffer': f'BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:From the file\nDTSTART:{ics_day}T200000\nDTEND:{ics_day}T203000\nEND:VEVENT\nEND:VCALENDAR'.encode()}])
        pg.wait_for_timeout(300)
        check('the preview lists both meetings', 'Early sync' in pg.inner_text('#dmPrev') and 'From the file' in pg.inner_text('#dmPrev') and 'Add 2 meetings' in pg.inner_text('.dmeet [data-ok]'))
        pg.click('.dmeet [data-ok]'); pg.wait_for_timeout(300)
        names = pg.locator('.dsec h3').all_inner_texts()
        check('meetings land as blocks in time order', pg.locator('.dsec').count() == nsec + 2 and names[0] == 'Early sync' and 'From the file' in names)
        pg.keyboard.press('Control+z'); pg.wait_for_timeout(200)
        check('undo takes the meetings back out', pg.locator('.dsec').count() == nsec)
        pg.evaluate(f'{P}.saved()'); pg.wait_for_timeout(300)
        pg.reload(); pg.wait_for_function('window.__tasks', timeout=15000); pg.wait_for_timeout(1200)
        ado_on(pg)  # the ADO parts below (paste, PRs, the drawer) need Azure DevOps on
        got = pg.evaluate(slots)
        check('after reload the Day view and its plan are still there', pg.evaluate(f'{P}.state.view') == 'day' and got.get(open_ids[0]) == secs[1] and pg.locator('.dsec.lost').count() == 1)
        cols = pg.evaluate("""() => new Promise(res => { const r = indexedDB.open('workshop'); r.onsuccess = () => {
          const q = r.result.transaction('data').objectStore('data').getAllKeys(); q.onsuccess = () => res(q.result); }; })""")
        y = pg.evaluate("new Date().getFullYear()")
        check('the day plan is saved as dayplan collections next to the board', all(c in cols for c in ['tasks/dayplan/settings', 'tasks/dayplan/templates', f'tasks/dayplan/days/{y}']))
        # Every-sprint tasks: added in settings, made at once on day 1 at Low value, due on their sprint day, once.
        pg.click('[data-dp=settings]'); pg.wait_for_timeout(200)
        pg.click('.dsettings [data-addrec]'); pg.wait_for_timeout(100)
        pg.fill('.dsettings [data-rf=title]', 'Backlog refinement')
        pg.select_option('.dsettings [data-rf=due]', '3')
        pg.select_option('.dsettings [data-rf=planKind]', 'admin')
        pg.click('.dsettings [data-savesettings]'); pg.wait_for_timeout(400)
        rec = pg.evaluate(f"() => {P}.state.tasks.find(t => t.recur)")
        want_due = pg.evaluate("() => { const d = new Date(); d.setDate(d.getDate() + 2); return d.toLocaleDateString('en-CA'); }")
        check('an every-sprint task is made on day 1 at Low value, due on its sprint day', rec is not None and rec['title'] == 'Backlog refinement' and rec['value'] == 2 and rec['due'] == want_due)
        planned = pg.evaluate(f"() => {{ const P = {P}, d = P.dp.days['{want_due}'], t = P.state.tasks.find(t => t.recur); if (!d || !t) return null; const s = d.slots.find(x => x.taskId === t.id); return s && d.sections.find(x => x.id === s.sectionId).kind; }}")
        check('with Plan into, it is planned in that kind of block on its due day', planned == 'admin')
        check('planned into a block on its due day, it is on that day\'s Today list (one today)', pg.evaluate(f"() => {P}.state.tasks.find(t => t.recur).focusOn") == want_due)
        check('it shows the Every sprint symbol', 'aria-label="Every sprint' in pg.evaluate(f"() => {P}.row({P}.state.tasks.find(t => t.recur))"))
        pg.evaluate(f"() => {{ const P = {P}; P.state.tasks = P.state.tasks.filter(t => !t.recur); P.commit(); }}")
        made = pg.evaluate(f"() => {P}.recurTick()")
        check('deleting it does not bring it back this sprint', made == 0 and pg.evaluate(f"() => {P}.state.tasks.filter(t => t.recur).length") == 0)
        # 12-hour clock: block times show AM or PM, and a typed "1:30" in a time field is read as 1:30 PM.
        times = pg.locator('main .dtime').all_inner_texts()
        check('block times show on a 12-hour clock', times and all(('AM' in t or 'PM' in t) and not any(f'{h}:' in t for h in range(13, 24)) for t in times))
        # Repeating tasks: make one from a task's drawer, every workday at a typed time.
        pg.evaluate(f"() => {{ const P = {P}; P.state.view = 'today'; P.commit(); }}"); pg.wait_for_timeout(200)
        pg.keyboard.press('n'); pg.fill('#cmdInput', 'Check logs !2 ~xs'); pg.keyboard.press('Enter'); pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
        tid = pg.evaluate(f"() => {P}.state.tasks.find(t => t.title === 'Check logs').id")
        pg.evaluate(f"id => {P}.openDrawer(id)", tid); pg.wait_for_timeout(200)
        if pg.locator('#drawer .dmore').count() == 0: pg.click('#drawer [data-d=more]'); pg.wait_for_timeout(200)
        pg.select_option('#dRepeat', 'daily'); pg.wait_for_timeout(300)
        pg.fill('.drawer [data-f=repeatAt]', '930a'); pg.keyboard.press('Tab'); pg.wait_for_timeout(300)
        item = pg.evaluate(f"id => {{ const P = {P}, t = P.state.tasks.find(x => x.id === id); return t.recur && P.dp.recurring.find(r => r.id === t.recur.id); }}", tid)
        check('a task can be made to repeat every day at a time from its drawer', item is not None and item['repeat'] == 'daily' and item['at'] == '09:30')
        check('the typed time is tidied to 9:30 AM', pg.input_value('.drawer [data-f=repeatAt]') == '9:30 AM')
        check('the task row shows its repeat time', '9:30 AM' in pg.inner_text(f'main .row[data-id="{tid}"] .sig.recur'))
        check('it does not make a second task for today', pg.evaluate(f"() => {P}.recurTick()") == 0)
        # Tomorrow's task replaces an unfinished one from today, which is closed as skipped.
        nxt = pg.evaluate(f"""id => {{ const P = {P}, t = P.state.tasks.find(x => x.id === id), r = P.dp.recurring.find(x => x.id === t.recur.id);
          const d = new Date(); d.setDate(d.getDate() + 1); const tom = d.toLocaleDateString('en-CA'); const due = P.dayModel.recurDue(P.dp, tom); return due.map(x => x.id); }}""", tid)
        check('the next day makes a fresh one', len(nxt) == 1 and nxt[0].startswith('r_'))
        pg.select_option('#dRepeat', ''); pg.wait_for_timeout(300)
        check("Doesn't repeat stops it and keeps the task", pg.evaluate(f"id => !{P}.state.tasks.find(x => x.id === id).recur && !{P}.dp.recurring.some(r => r.title === 'Check logs')", tid))
        pg.keyboard.press('Escape')
        # Pasting ADO's Copy to clipboard (text plus an HTML link) into the add box keeps the link (Azure DevOps on).
        pg.keyboard.press('n'); pg.wait_for_timeout(100)
        pg.evaluate("""() => { const el = document.querySelector('#cmdInput'); el.focus(); const dt = new DataTransfer();
          dt.setData('text/plain', 'Issue 12345: Fix login');
          dt.setData('text/html', '<a href="https://dev.azure.com/acme/Platform/_workitems/edit/12345">Issue 12345</a>: Fix login');
          el.dispatchEvent(new ClipboardEvent('paste', {clipboardData: dt, bubbles: true, cancelable: true})); }""")
        check('the pasted text goes in the box', pg.input_value('#cmdInput') == 'Issue 12345: Fix login')
        pg.keyboard.press('Enter'); pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
        # A new task lands in the Inbox; give it an estimate so it is a row in Ranked.
        pg.evaluate(f"() => {{ const P = {P}, t = P.state.tasks.find(t => t.title === 'Issue 12345: Fix login'); t.value = 2; t.effort = 'S'; P.commit(); }}"); pg.wait_for_timeout(150)
        t = pg.evaluate(f"() => {P}.state.tasks.find(t => t.title === 'Issue 12345: Fix login')")
        check('the task keeps the ADO link', t and t.get('item', {}).get('url') == 'https://dev.azure.com/acme/Platform/_workitems/edit/12345' and t['item']['type'] == 'Issue' and t['item']['pasted'] is True and t['item']['system'] == 'ado')
        check('its row has a link that opens the item in ADO', pg.locator(f'main .row[data-id="{t["id"]}"] a.sig.ado[href*="_workitems/edit/12345"][target=_blank]').count() == 1)
        pg.evaluate(f"() => import('/shared/ado.js').then(m => {{ m.setAdo(false); {P}.render(); }})"); pg.wait_for_timeout(150)
        check('with Azure DevOps off its row shows no ADO link', pg.locator(f'main .row[data-id="{t["id"]}"] a.sig.ado').count() == 0)
        ado_on(pg)
        # The Quick add cheat sheet: hidden by default, opens with its button or Ctrl+/, clicking a tag inserts it,
        # and it stays open next time (per window).
        pg.keyboard.press('n'); pg.wait_for_timeout(100)
        check('the cheat sheet starts hidden', pg.locator('#cmdCheat').is_hidden())
        pg.click('#cmdCheatBtn'); pg.wait_for_timeout(100)
        check('its button opens it', pg.locator('#cmdCheat').is_visible() and pg.get_attribute('#cmdCheatBtn', 'aria-expanded') == 'true')
        pg.fill('#cmdInput', 'Plan offsite'); pg.click('#cmdCheat [data-ins="!!"]'); pg.wait_for_timeout(100)
        check('clicking a tag adds it to the box', pg.input_value('#cmdInput') == 'Plan offsite !!' and 'Urgent' in pg.inner_text('#cmdParsed'))
        pg.fill('#cmdInput', ''); pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
        pg.keyboard.press('n'); pg.wait_for_timeout(100)
        check('it stays open the next time', pg.locator('#cmdCheat').is_visible())
        check('it lists the main routes and keys', pg.locator('#cmdCheat [data-go]').count() == 6 and pg.locator('#cmdCheat [data-allkeys]').count() == 1)
        pg.keyboard.press('Control+/'); pg.wait_for_timeout(100)
        check('Ctrl+/ hides it', pg.locator('#cmdCheat').is_hidden())
        pg.keyboard.press('Control+/'); pg.click('#cmdCheat [data-go="2"]'); pg.wait_for_timeout(200)
        check('a Go to route closes the box and opens that view', pg.evaluate(f"() => {P}.state.view") == 'day' and not pg.evaluate("() => document.getElementById('cmd').classList.contains('open')"))
        pg.keyboard.press('1'); pg.wait_for_timeout(200)
        pg.keyboard.press('n'); pg.keyboard.press('Control+/'); pg.wait_for_timeout(100)
        pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
        # +product: Settings' products (settings.products) name a task's product in Quick add and its details.
        pg.evaluate("""async () => { const {connect} = await import('/shared/workshop-sdk.js'); const ws = await connect({app: 'settings'});
          await ws.data.put('products', {schema: 'settings.products', version: 1, rev: 0, deleted: {}, items: [
            {id: 'p_wiki', slug: 'wiki', name: 'Wiki'}, {id: 'p_lighthouse', slug: 'lighthouse', name: 'Lighthouse', alsoCalled: ['Beacon']}]}); }""")
        pg.wait_for_timeout(1200)
        pg.keyboard.press('n'); pg.wait_for_timeout(100)
        pg.fill('#cmdInput', 'Fix nav +beac'); pg.wait_for_timeout(100)
        check('+product shows in the preview', 'Product Lighthouse' in pg.inner_text('#cmdParsed'))
        pg.click('#cmdCheatBtn'); pg.wait_for_timeout(100)
        check('the cheat sheet lists your products', pg.locator('#cmdCheat [data-ins="+wiki"]').count() == 1)
        pg.click('#cmdCheatBtn'); pg.keyboard.press('Enter'); pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
        t = pg.evaluate(f"() => {P}.state.tasks.find(t => t.title === 'Fix nav')")
        check('+product sets the task product and leaves the title clean', t and t.get('product') == 'p_lighthouse')
        pg.evaluate(f"id => {P}.openDrawer(id)", t['id']); pg.wait_for_timeout(200)
        check('its details show a Product pill', 'Lighthouse' in pg.inner_text('#drawer [data-pill=product]'))
        pg.click('#drawer [data-pill=product]'); pg.wait_for_timeout(200)
        check('the pill opens the Product field', pg.input_value('#dProduct') == 'p_lighthouse')
        pg.select_option('#dProduct', 'p_wiki'); pg.wait_for_timeout(200)
        check('changing it in details saves', pg.evaluate(f"id => {P}.state.tasks.find(t => t.id === id).product", t['id']) == 'p_wiki')
        pg.select_option('#dProduct', ''); pg.wait_for_timeout(200)
        check('None clears it', pg.evaluate(f"id => !('product' in {P}.state.tasks.find(t => t.id === id))", t['id']))
        pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
        check('a sync never closes a pasted item it does not list', pg.evaluate(f"""() => {{ const P = {P}; P.trackerApply({{items: [], gone: [{{id: 12345, reason: 'reassigned'}}]}}); return !P.state.tasks.find(t => t.item && t.item.id === 12345).done; }}"""))
        # ---------- Tandem's first-pass PR reviews (js/pr-ai.js, js/pr-ai-model.js) ----------
        pr = lambda i, tier, c: "{key: 'c|P|%d', id: %d, title: 'Change %d', repo: 'api', project: 'P', url: 'https://ado.example.test/c/P/_git/api/pullrequest/%d', author: 'Dev One', tier: '%s', via: [], commit: '%s'}" % (i, i, i, i, tier, c)
        r = pg.evaluate(f"""() => {{ const P = {P}; const n = P.trackerApply({{items: [], prs: {{items: [{pr(701, 'blocking', 'aaaaaaa1')}, {pr(702, 'pool', 'bbbbbbb2')}, {pr(704, 'asked', 'ddddddd4')}]}}}}, {{ai: true}});
          P.state.scope = 'all'; P.state.view = 'today'; P.ui.planWeek = false; P.state.lens = 'rank'; P.commit();
          return [n.prAdded, n.prHeld, P.state.tracker.prHeld.map(h => h.item.id), P.state.tasks.filter(t => t.pr && t.pr.id > 700).map(t => [t.pr.id, t.pr.ai && t.pr.ai.state])]; }}""")
        check('with Tandem on, a blocking PR lands at once as being reviewed; asked and team PRs are held', r == [1, 2, [702, 704], [[701, 'pending']]])
        pg.wait_for_timeout(300)
        id701 = pg.evaluate(f"() => {P}.state.tasks.find(t => t.pr && t.pr.id === 701).id")
        check('its row shows the reviewing chip and is dimmed', pg.locator(f'main .row.aipend[data-id="{id701}"] .chip.ai').count() == 1 and 'AI reviewing' in pg.locator(f'main .row[data-id="{id701}"] .chip.ai').text_content())
        r = pg.evaluate(f"""() => {{ const P = {P}, M = P.prAiModel;
          const st = new Map([['701', {{id: '701', state: 'done', recommendation: 'Request changes', risk: 'high', counts: {{blocking: 1, shouldFix: 0, optional: 0}}}}],
            ['702', {{id: '702', state: 'done', recommendation: 'Approve', risk: 'low', counts: {{blocking: 0, shouldFix: 0, optional: 1}}}}], ['704', {{id: '704', state: 'running'}}]]);
          const out = M.applyStatuses({{tasks: P.state.tasks, held: P.state.tracker.prHeld, statuses: st, now: new Date(), holdMs: 3600000}});
          P.state.tracker.prHeld = out.held; P.prRelease(out.release); P.commit();
          const t = P.state.tasks.find(x => x.pr && x.pr.id === 702);
          return [P.state.tracker.prHeld.map(h => h.item.id), t && t.title, t && t.pr.ai.state, t && t.pr.ai.rec, t && t.value]; }}""")
        check('a held PR lands once its review is done, already reviewed, with its tier value', r == [[704], 'Review: Change 702', 'done', 'Approve', 2])
        pg.wait_for_timeout(300)
        chip = pg.locator(f'main .row[data-id="{id701}"] .chip.ai')
        check('a reviewed PR shows the recommendation, in the warning look for high risk', chip.count() == 1 and chip.text_content() == 'AI: Changes' and 'warn' in chip.get_attribute('class') and pg.locator(f'main .row.aipend[data-id="{id701}"]').count() == 0)
        pg.evaluate(f"id => {P}.openDrawer(id)", id701); pg.wait_for_timeout(200)
        check('the drawer says what Tandem found and opens it in Builds', 'Request changes, high risk. 1 blocking draft comments.' in pg.inner_text('.deng.prai') and pg.locator('.deng.prai [data-d=prai-open]').count() == 1)
        pg.keyboard.press('Escape')
        r = pg.evaluate(f"""() => {{ const P = {P}; P.trackerApply({{items: [], prs: {{items: [{pr(701, 'blocking', 'eeeeeee5')}, {pr(702, 'pool', 'bbbbbbb2')}, {pr(704, 'asked', 'ddddddd4')}]}}}}, {{ai: true}});
          const s = id => P.state.tasks.find(t => t.pr && t.pr.id === id).pr.ai.state; return [s(701), s(702)]; }}""")
        check('a new commit starts the review over; an unchanged PR keeps its result', r == ['pending', 'done'])
        r = pg.evaluate(f"""() => {{ const P = {P}; P.trackerApply({{items: [], prs: {{items: [{pr(701, 'blocking', 'eeeeeee5')}, {pr(702, 'pool', 'bbbbbbb2')}, {pr(704, 'asked', 'ddddddd4')}, {pr(705, 'pool', 'fffffff6')}]}}}}, {{ai: false}});
          const t = id => P.state.tasks.find(x => x.pr && x.pr.id === id); return [P.state.tracker.prHeld.length, !!t(704), !!t(705), !!(t(705) && t(705).pr.ai), !!t(701).pr.ai]; }}""")
        check('with Tandem off, held and new PRs land as before and reviewing chips go away', r == [0, True, True, False, False])
        r = pg.evaluate(f"""() => {{ const P = {P}; P.trackerApply({{items: [], prs: {{items: [{pr(706, 'pool', 'abcdef77')}]}}}}, {{ai: true}});
          const held = P.state.tracker.prHeld.length; P.trackerApply({{items: [], prs: {{items: []}}}}, {{ai: true}}); return [held, P.state.tracker.prHeld.length, P.state.tasks.some(t => t.pr && t.pr.id === 706)]; }}""")
        check('a held PR that drops off ADO never becomes a task', r == [1, 0, False])
        pg.evaluate(f"() => {{ const P = {P}; P.state.tasks = P.state.tasks.filter(t => !(t.pr && t.pr.id > 700)); P.state.tracker.prHeld = []; P.commit(); }}")
        # ---------- PR filter: per window, in the scope menu; Team PRs hide with "Only ones that need me" ----------
        # ---------- PR groups planned into Day plan blocks by kind (Blocking: reviews, Pending: admin) ----------
        r = pg.evaluate(f"""() => {{ const P = {P}, dp = P.dp;
          dp.templates = [{{id: 'tpr', name: 'PR day', weekdays: [0, 1, 2, 3, 4, 5, 6], days: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
            sections: [{{id: 'rvw', name: 'Reviews', kind: 'reviews', color: 'sage', around: null, minutes: null, capacity: null}},
                       {{id: 'adm', name: 'Admin', kind: 'admin', color: 'sky', around: null, minutes: null, capacity: null}}]}}];
          const keep = dp.days; dp.days = {{}};
          P.trackerApply({{prs: {{items: [{{key: 'c|p|r|811', id: 811, repo: 'web', title: 'Req', tier: 'blocking', created: '2026-01-01'}},
            {{key: 'c|p|r|812', id: 812, repo: 'web', title: 'Opt', tier: 'asked', created: '2026-01-01'}}]}}}});
          const where = id => {{ const t = P.state.tasks.find(x => x.pr && x.pr.id === id);
            for (const [d, rec] of Object.entries(dp.days)) {{ const s = rec.slots.find(x => x.taskId === t.id); if (s) return s.sectionId; }} return null; }};
          const out = [where(811), where(812), P.state.tracker.prSlots.blocking, P.state.tracker.prSlots.pending];
          P.trackerApply({{prs: {{items: [], gone: [{{key: 'c|p|r|812', reason: 'notneeded'}}]}}}});
          const t = P.state.tasks.find(x => x.pr && x.pr.id === 812); out.push(t.done, t.wontDo, t.pr.gone);
          P.state.tasks = P.state.tasks.filter(x => !(x.pr && x.pr.id > 810)); dp.days = keep; dp.templates = []; P.commit();
          return out; }}""")
        check('Blocking PRs go into the reviews block and Pending ones into admin', r[:4] == ['rvw', 'adm', 'reviews', 'admin'])
        check('a PR that stops needing you is marked won\'t do', r[4:] == [True, True, 'notneeded'])
        pg.evaluate("() => import('./js/tracker.js').then(m => { m.trackerSetup(); })"); pg.wait_for_selector('.sheet [data-slot=pending]')
        r = pg.evaluate("() => [...document.querySelectorAll('.sheet [data-slot]')].map(e => e.dataset.slot + '=' + e.value)")
        pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
        check('ADO Settings has the Day plan kind for each PR group', r == ['blocking=reviews', 'pending=admin'])
        pg.evaluate(f"() => {{ const P = {P}; P.state.tracker.prSlots = {{blocking: '', pending: ''}}; }}")
        pg.evaluate(f"""() => {{ const P = {P}; P.state.scope = 'all'; P.state.view = 'today'; P.ui.planWeek = false; P.trackerApply({{prs: {{items: [
          {{key: 'c|p|r|801', id: 801, repo: 'web', title: 'Mine', tier: 'blocking', created: '2026-01-01'}},
          {{key: 'c|p|r|802', id: 802, repo: 'web', title: 'Team one', tier: 'pool', via: ['Team'], created: '2026-01-01'}}]}}}}); P.commit(); }}""")
        pg.wait_for_timeout(200)
        # PR reviews (Tasks 7.0.0): blocking ones pinned on Today, the rest in Up next's Reviews line.
        titles_shown = "() => [...document.querySelectorAll('main .col-today .treviews .row .title, main .col-rank .revline .row .title')].map(e => e.textContent)"
        shown_now = pg.evaluate(titles_shown)
        check('PR rows drop the "Review: " prefix (the PR chip says it)', 'Mine' in shown_now and 'Team one' in shown_now and not any(x.startswith('Review:') for x in shown_now))
        check('an old PR never goes stale or back to Triage', pg.evaluate(f"() => {P}.triageQueue().every(t => !t.pr)"))
        pg.click('.phead [data-scopemenu]'); pg.wait_for_timeout(150)
        check('the scope menu has the PR filter', pg.locator('.menu [data-prs]').count() == 3)
        pg.click('.menu [data-prs="mine"]'); pg.wait_for_timeout(200)
        shown_now = pg.evaluate(titles_shown)
        check('Only ones that need me hides Team PRs and keeps yours', 'Mine' in shown_now and 'Team one' not in shown_now)
        check('the header says what the filter hides', '1 team pr hidden' in pg.inner_text('.phead .scopebtn').lower())
        check('the filter is per window, kept with the UI state', pg.evaluate("JSON.parse(localStorage.getItem('tasks.ui')).prs") == 'mine')
        pg.evaluate(f"() => {{ const P = {P}; P.state.prs = 'none'; P.state.scope = P.state.tracker.prListId; P.commit(); }}"); pg.wait_for_timeout(200)
        check('None still shows PRs when you pick the Pull requests list', len(pg.evaluate(titles_shown)) == 2)
        pg.evaluate(f"() => {{ const P = {P}; P.state.scope = 'all'; P.commit(); }}"); pg.wait_for_timeout(200)
        check('None hides every PR elsewhere', not any(x in ('Mine', 'Team one') for x in pg.evaluate(titles_shown)))
        pg.evaluate(f"() => {{ const P = {P}; P.state.prs = 'all'; P.state.tasks = P.state.tasks.filter(t => !t.pr); P.commit(); }}")
        pg.evaluate(f"() => {{ const P = {P}; P.state.tasks = P.state.tasks.filter(t => !(t.item && t.item.id === 12345)); P.state.view = 'day'; P.commit(); }}")
        # ---------- ADO goes only through Workshop's connector; a board synced by the retired helper keeps its tasks ----------
        r = pg.evaluate(f"""() => {{ const P = {P}; const choose = P.state.tracker.choose; P.state.tracker.choose = false; P.trackerApply({{items: [{{id: 9101, title: 'Old bug', type: 'Bug', state: 'Active', url: 'https://tfs.example.test/tfs/Main%20Collection/Platform/_workitems/edit/9101', project: 'Platform', priority: 2}}],
            prs: {{items: [{{key: 'https://TFS.example.test/tfs/Main%20Collection/|Platform|901', id: 901, repo: 'api', project: 'Platform', title: 'Old PR', tier: 'asked', created: '2026-01-01'}}]}}}});
          const w = P.state.tasks.find(t => t.item && t.item.id === 9101), pr = P.state.tasks.find(t => t.pr && t.pr.id === 901);
          w.notes = 'mine'; w.value = 1; pr.notes = 'mine too'; P.commit();
          const before = P.state.tasks.length;
          const n = P.trackerApply({{items: [{{id: 9101, title: 'Old bug, renamed', type: 'Bug', state: 'Active', url: 'https://tfs.example.test/tfs/Main Collection/Platform/_workitems/edit/9101', project: 'Platform', priority: 2}}],
            prs: {{items: [{{key: 'https://tfs.example.test/tfs/Main Collection|Platform|901', id: 901, repo: 'api', project: 'Platform', title: 'Old PR', tier: 'blocking', created: '2026-01-01'}}]}}}});
          const n2 = P.trackerApply({{items: [], gone: [{{id: 9101, reason: 'closed', state: 'Closed'}}], prs: {{items: [], gone: [{{key: 'https://tfs.example.test/tfs/Main Collection|Platform|901', reason: 'merged'}}]}}}});
          const out = [n.added, n.prAdded, P.state.tasks.length - before, w.title, w.notes, w.value, pr.notes.split('\\n')[0], pr.pr.key, pr.pr.tier, w.done, pr.done];
          P.state.tracker.choose = choose; P.state.tasks = P.state.tasks.filter(t => t !== w && t !== pr); P.commit(); return out; }}""")
        check('a board synced by the helper keeps working through the connector: same tasks, no duplicates, your fields kept',
              r == [0, 0, 0, 'Old bug, renamed', 'mine', 1, 'mine too', 'https://tfs.example.test/tfs/Main Collection|Platform|901', 'blocking', True, True])
        # ---------- GitHub next to ADO: each tracker's sync touches only its own tasks, pending items and PRs ----------
        r = pg.evaluate(f"""() => {{ const P = {P}; const choose = P.state.tracker.choose; P.state.tracker.choose = false;
          P.trackerApply({{items: [{{id: 9201, title: 'ADO bug', type: 'Bug', state: 'Active', url: 'https://tfs.example.test/c/p/_workitems/edit/9201', project: 'p', priority: 1}}],
            prs: {{items: [{{key: 'https://tfs.example.test/c|p|951', id: 951, repo: 'api', project: 'p', title: 'ADO PR', tier: 'asked', created: '2026-01-01'}}]}}}}, {{system: 'ado'}});
          P.trackerApply({{items: [{{id: 'acme/web#12', title: 'GitHub issue', type: 'Story', state: 'Open', url: 'https://github.com/acme/web/issues/12', project: 'acme/web', priority: 2}}],
            prs: {{items: [{{key: 'https://github.com|acme/web|40', id: 40, repo: 'web', project: 'acme/web', title: 'GitHub PR', tier: 'blocking', created: '2026-01-01'}}]}}}}, {{system: 'github'}});
          const gh = P.state.tasks.find(t => t.item && t.item.id === 'acme/web#12'), ado = P.state.tasks.find(t => t.item && t.item.id === 9201);
          const ghPr = P.state.tasks.find(t => t.pr && t.pr.key === 'https://github.com|acme/web|40');
          // A GitHub sync with nothing for you closes only GitHub's item; ADO's stays open.
          P.trackerApply({{items: [], gone: [{{id: 'acme/web#12', reason: 'closed', state: 'Closed'}}], prs: {{items: [], gone: [{{key: 'https://github.com|acme/web|40', reason: 'merged'}}]}}}}, {{system: 'github'}});
          P.state.tracker.choose = true;
          P.trackerApply({{items: [{{id: 'me/tools#3', title: 'Pick me', type: 'Issue', state: 'Open', url: 'https://github.com/me/tools/issues/3', project: 'me/tools'}}]}}, {{system: 'github'}});
          P.trackerApply({{items: [{{id: 9202, title: 'ADO pick', type: 'Issue', state: 'Active', url: 'https://tfs.example.test/c/p/_workitems/edit/9202', project: 'p'}}]}}, {{system: 'ado'}});
          const pend = P.state.tracker.pending.map(p => p.system + ':' + p.id).sort();
          const added = P.trackerPick(['github:me/tools#3'], [9202]);
          const picked = P.state.tasks.find(t => t.item && t.item.id === 'me/tools#3');
          const rowText = (() => {{ const div = document.createElement('div'); div.innerHTML = P.row(picked, {{hidden: []}}); const el = div.querySelector('.sig.ado'); return el ? el.textContent : ''; }})();
          const out = [gh.item.system, gh.done, ado.done, ghPr.done, ghPr.pr.system, pend.join(','), added, picked.item.system, P.state.tracker.skip.includes('ado:9202'), P.state.tracker.pending.length, rowText];
          P.state.tracker.choose = choose; P.state.tracker.skip = P.state.tracker.skip.filter(k => k !== 'ado:9202');
          P.state.tasks = P.state.tasks.filter(t => ![gh, ado, ghPr, picked].includes(t) && !(t.pr && t.pr.key === 'https://tfs.example.test/c|p|951')); P.commit(); return out; }}""")
        check('GitHub and ADO sync side by side: closing in one leaves the other, pending and skips are per tracker, rows show #12',
              r == ['github', True, False, True, 'github', 'ado:9202,github:me/tools#3', 1, 'github', True, 0, '#3'])
        pg.wait_for_timeout(200)
        pg.click('#adoBtn'); pg.wait_for_timeout(400)
        sheet = pg.locator('.sheet[aria-label="Connect work items"]')
        text = sheet.inner_text() if sheet.count() else ''
        check('ADO Settings with no Workshop says what to do: install or start Workshop, pair this site, turn on the connector',
              'Install or start Workshop' in text and 'pair this site' in text and 'turn on a work item connector in Workshop Settings' in text)
        check('ADO Settings has no helper download, steps or port', sheet.locator('a[href*="ado_helper"], #adoPort, ol.steps').count() == 0 and 'ado_helper' not in text and 'helper' not in text.lower())
        sheet.locator('[data-ado-go]').click(); pg.wait_for_timeout(400)
        check('Connect without Workshop keeps sync off and repeats the message', 'pair this site' in pg.inner_text('#adoMsg') and pg.evaluate(f"() => !{P}.ui.tracker.on"))
        pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
        r = pg.evaluate(f"""async () => {{ const P = {P}; P.ui.tracker.on = true; P.ui.tracker.last = 0; await P.trackerSync(true);
          const b = document.querySelector('#adoBtn'); const out = [b.dataset.ado, b.dataset.tip, P.ui.tracker.error]; P.ui.tracker.on = false; P.ui.tracker.error = ''; return out; }}""")
        check('sync turned on before (the helper) but no Workshop: the ADO button is red and its tip says what to do', r[0] == 'error' and 'pair this site' in r[1] and 'pair this site' in r[2])
        pg.wait_for_timeout(300)
        r = pg.evaluate("async () => (await fetch('/ado-helper/ado_helper.py', {cache: 'no-store'})).status")
        check('the helper is no longer served', r == 404)
        # ---------- every-sprint offers from another app (Workshop docs/handoffs.md): inside Workshop only ----------
        # A sender (app id example-app) writes an offer to its own handoffs collection, in this browser's storage.
        offer_put = """async ([id, dueDay]) => { const {connect} = await import('/shared/workshop-sdk.js'); const ws = await connect({app: 'example-app'});
          const before = (await ws.data.get('handoffs')) || {schema: 'example-app.handoffs', version: 1, rev: 0, items: [], deleted: {}};
          const after = structuredClone(before);
          after.items = after.items.filter(h => h.id !== id).concat([{id, to: 'tasks', date: '2026-11-03', createdAt: '2026-11-03T13:40:00.000Z',
            text: 'Refinement <b>x</b>', payload: {kind: 'every-sprint', title: id === 'h_cer_ref' ? 'Refinement <b>x</b>' : 'Demo', dueDay, planKind: 'admin', value: 3, effort: 'M',
            notes: 'Role: Facilitator.'}, source: {app: 'example-app', id: id.slice(2)}}]);
          ws.data.stamp(before, after); return (await ws.data.put('handoffs', after)).rev; }"""
        pg.evaluate(offer_put, ['h_cer_ref', 2])
        pg.keyboard.press('2'); pg.wait_for_timeout(300)
        check('on its own site, Tasks shows no offers from other apps', pg.evaluate(f'{P}.offers().length') == 0 and pg.locator('[data-dp=settings].has-dot').count() == 0)
        pg.keyboard.press('1'); pg.wait_for_timeout(200)
        # Inside a same-origin frame (as in Workshop's shell), with the same data.
        host = ctx.new_page()
        host.on('pageerror', lambda e: errors.append('host: ' + str(e)))
        host.goto(SITE + '/manifest.webmanifest')
        host.evaluate("() => { document.body.innerHTML = ''; const f = document.createElement('iframe'); f.src = '/apps/tasks/'; f.style.cssText = 'width:1240px;height:760px;border:0'; document.body.appendChild(f); }")
        host.wait_for_timeout(500)
        fr = next(f for f in host.frames if f.url.rstrip('/') == APP.rstrip('/'))
        for _ in range(80):
            if fr.evaluate('() => !!(window.__tasks && window.__tasks.dp && window.__tasks.dp.sprint.anchor)'): break
            host.wait_for_timeout(250)
        host.wait_for_timeout(1500)
        # No Workshop app sends these today, so the test adds its sender the way a SENDERS entry would.
        fr.evaluate(f"() => {P}.watchSender('example-app')"); host.wait_for_timeout(300)
        check('inside Workshop, Tasks sees the every-sprint offer', fr.evaluate(f'{P}.offers().length') == 1)
        fr.click('main'); host.keyboard.press('2'); host.wait_for_timeout(300)
        check('the Day view gear shows that offers are waiting', fr.locator('[data-dp=settings].has-dot').count() == 1)
        fr.click('[data-dp=settings]'); host.wait_for_timeout(200)
        sheet = fr.text_content('.dsettings')
        check('settings show it as Offered by example-app, escaped', 'Offered by example-app' in sheet and 'Refinement <b>x</b>' in sheet and fr.locator('.doffers b b').count() == 0)
        fr.click('.dsettings [data-offer-accept]'); host.wait_for_timeout(300)
        rec = fr.evaluate(f"() => {P}.dp.recurring.filter(r => r.from && r.from.app === 'example-app')")
        check('Accept adds an every-sprint task marked with where it came from', len(rec) == 1 and rec[0]['from'] == {'app': 'example-app', 'id': 'cer_ref'} and rec[0]['dueDay'] == 2 and rec[0]['value'] == 3 and rec[0]['effort'] == 'M')
        check('it shows in the open settings, with From example-app, and the offer is gone', fr.locator('.dsettings .dfrom', has_text='From example-app').count() == 1 and fr.locator('.dsettings .doffers').count() == 0)
        fr.click('.dsettings [data-savesettings]'); host.wait_for_timeout(300)
        fr.evaluate(f'{P}.saved()'); host.wait_for_timeout(300)
        meta = fr.evaluate("""() => new Promise(res => { const r = indexedDB.open('workshop'); r.onsuccess = () => {
          const q = r.result.transaction('data').objectStore('data').get('tasks/dayplan/settings'); q.onsuccess = () => res(q.result && q.result.meta); }; })""")
        check('what was handled is kept in Tasks\' own dayplan/settings', meta is not None and len(meta.get('handled', [])) == 1 and meta['handled'][0].startswith('example-app:h_cer_ref:'))
        # The sender changes the offer: it shows again, and accepting updates the same task.
        rev = host.evaluate(offer_put, ['h_cer_ref', 5]); host.wait_for_timeout(1200)
        check('a changed offer from the same source shows again, as an update', fr.evaluate(f'{P}.offers().length') == 1)
        fr.click('[data-dp=settings]'); host.wait_for_timeout(200)
        check('its button says Update', fr.locator('.dsettings [data-offer-accept]').inner_text() == 'Update')
        fr.click('.dsettings [data-offer-accept]'); host.wait_for_timeout(300)
        rec = fr.evaluate(f"() => {P}.dp.recurring.filter(r => r.from && r.from.app === 'example-app')")
        check('accepting it updates that task instead of adding another', len(rec) == 1 and rec[0]['dueDay'] == 5)
        fr.click('.dsettings [data-close]'); host.wait_for_timeout(200)
        # Dismiss: gone, nothing added. Tasks never writes the sender's collection.
        rev = host.evaluate(offer_put, ['h_cer_demo', 3]); host.wait_for_timeout(1200)
        fr.click('[data-dp=settings]'); host.wait_for_timeout(200)
        fr.click('.dsettings [data-offer-dismiss]'); host.wait_for_timeout(300)
        fr.click('.dsettings [data-close]'); host.wait_for_timeout(200)
        fr.evaluate(f'{P}.saved()'); host.wait_for_timeout(300)
        check('Dismiss hides it and adds nothing', fr.evaluate(f'{P}.offers().length') == 0 and fr.evaluate(f"() => {P}.dp.recurring.filter(r => r.from).length") == 1)
        sender = fr.evaluate("""() => new Promise(res => { const r = indexedDB.open('workshop'); r.onsuccess = () => {
          const q = r.result.transaction('data').objectStore('data').get('example-app/handoffs'); q.onsuccess = () => res(q.result && q.result.rev); }; })""")
        check('Tasks never writes the sender\'s collection', sender == rev)
        # An accepted capture from Builds' hub (Dispatch until Builds 4.0.0) (Workshop docs/handoffs.md, rule 4) is added as a task with no click.
        host.evaluate("""async () => { const {connect} = await import('/shared/workshop-sdk.js'); const ws = await connect({app: 'builds'});
          const before = (await ws.data.get('handoffs')) || {schema: 'builds.handoffs', version: 1, rev: 0, items: [], deleted: {}};
          const after = structuredClone(before);
          after.items.push({id: 'c_hub1', to: 'tasks', date: '2026-11-03', createdAt: '2026-11-03T22:00:00.000Z', text: 'Keys <b>x</b>',
            payload: {kind: 'task', title: 'Keys <b>x</b> @nobody', who: ['p_one'], waiting: true, urgent: true}, source: {app: 'builds', id: 'c_hub1'}, accepted: true});
          ws.data.stamp(before, after); await ws.data.put('handoffs', after); }"""); host.wait_for_timeout(1500)
        got = fr.evaluate(f"() => {P}.state.tasks.filter(t => t.from && t.from.app === 'builds').map(t => [t.title, t.waiting, t.urgentFlag, t.who])")
        check('an accepted capture from Builds becomes a Tasks task, once, with its fields', got == [['Keys <b>x</b> @nobody', True, True, ['p_one']]])
        fr.evaluate(f"() => {P}.watchSender('builds')"); host.wait_for_timeout(500)
        check('reading the sender again does not add it twice', fr.evaluate(f"() => {P}.state.tasks.filter(t => t.from && t.from.app === 'builds').length") == 1)
        host.close()
        pg.reload(); pg.wait_for_function('window.__tasks && document.querySelector("#syncBtn")', timeout=15000); pg.wait_for_timeout(1000)

        pg.keyboard.press('1'); pg.wait_for_timeout(200)

        # Focus: Start on Today, a switch asks for a breadcrumb, the now bar counts switches and interruptions,
        # finishing stops the task, and it all survives a reload. Then wrap up the day.
        fa, fb = pg.evaluate(f"""() => {{ const P = {P}, d = new Date().toLocaleDateString('en-CA');
          const open = P.state.tasks.filter(t => !t.done).sort((a, b) => a.rank - b.rank).slice(0, 2);
          open.forEach(t => t.focusOn = d); P.commit(); return open.map(t => t.id); }}""")
        pg.wait_for_timeout(200)
        pg.hover(f'.col-today .row[data-id="{fa}"]'); pg.click(f'.col-today .row[data-id="{fa}"] [data-act=start]'); pg.wait_for_timeout(200)
        check('Start on a Today row makes it the task in the now bar', pg.is_visible('#nowbar') and pg.evaluate(f"() => {P}.state.tasks.find(t => t.id === '{fa}').title") in pg.inner_text('#nowbar .ntitle')
              and pg.locator(f'main .col-today .row.active[data-id="{fa}"]').count() == 1)
        check('the focus band sits above the page header, with a timer, Pause and the tab title',
              pg.evaluate("() => document.querySelector('#nowbar').nextElementSibling.id") == 'phead'
              and pg.inner_text('#nowbar .ntime').strip() == '0m' and pg.locator('#nowbar .npause').count() == 1
              and pg.evaluate('document.title').startswith('\u25CF 0m '))
        pg.click('#phead [data-view="day"]') if pg.locator('#phead [data-view="day"]').count() else pg.keyboard.press('2'); pg.wait_for_timeout(200)
        check('the focus band stays on other views', pg.is_visible('#nowbar'))
        pg.keyboard.press('1'); pg.wait_for_timeout(200)
        pg.click('#nowbar [data-now=crumb]'); pg.wait_for_timeout(200)
        check('the band\'s breadcrumb button asks for one', pg.locator('.modal .crumbsheet').count() == 1)
        pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
        pg.hover(f'.col-today .row[data-id="{fb}"]'); pg.click(f'.col-today .row[data-id="{fb}"] [data-act=start]'); pg.wait_for_timeout(200)
        check('switching to another task asks where you left off', pg.locator('.modal .crumbsheet').count() == 1)
        pg.fill('.modal .crumbsheet input', 'next: <b>write</b> the test'); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
        crumbs = pg.evaluate(f"() => {P}.state.tasks.find(t => t.id === '{fa}').crumbs")
        check('the breadcrumb is saved on the task it left', crumbs and crumbs[-1]['text'] == 'next: <b>write</b> the test')
        check('the now bar counts the switch', '1 switch' in pg.get_attribute('#nowbar .ncount', 'aria-label'))
        pg.click('#phead h1'); pg.keyboard.press('i'); pg.wait_for_timeout(200)
        check('I logs an interruption', '1 interruption' in pg.get_attribute('#nowbar .ncount', 'aria-label'))
        pg.click('#nowbar [data-now=done]'); pg.wait_for_timeout(300)
        check('Done in the now bar completes the task and stops it', pg.evaluate(f"() => {P}.state.tasks.find(t => t.id === '{fb}').done")
              and pg.evaluate(f"() => {P}.focusModel.activeOf({P}.focusLog, new Date().toLocaleDateString('en-CA'))") is None)
        check('Today shows where you left off, escaped', 'write' in pg.inner_text(f'.col-today .row[data-id="{fa}"] .crumb') and pg.locator('main .crumb b').count() == 0)
        pg.evaluate(f'{P}.saved()'); pg.wait_for_timeout(300)
        pg.reload(); pg.wait_for_function('window.__tasks', timeout=15000); pg.wait_for_timeout(1200)
        cols = pg.evaluate("""() => new Promise(res => { const r = indexedDB.open('workshop'); r.onsuccess = () => {
          const q = r.result.transaction('data').objectStore('data').getAllKeys(); q.onsuccess = () => res(q.result); }; })""")
        check('the focus log is saved as focus/days next to the board, and the counts survive a reload',
              f'tasks/focus/days/{y}' in cols and pg.evaluate(f"() => {P}.focusModel.dayCounts({P}.focusLog, new Date().toLocaleDateString('en-CA')).switches") == 1)
        check('with nothing running, the now bar is hidden and Today has a Start button', not pg.is_visible('#nowbar') and pg.locator('#phead [data-now=startnext]').count() == 1
              and not pg.evaluate('document.title').startswith('\u25CF'))
        pg.hover(f'.col-today .row[data-id="{fa}"]'); pg.click(f'.col-today .row[data-id="{fa}"] [data-act=start]'); pg.wait_for_timeout(200)
        pg.click('#nowbar [data-now=pause]'); pg.wait_for_timeout(200)
        check('Pause asks for a breadcrumb in the one breadcrumb prompt', pg.locator('.modal .crumbsheet').count() == 1 and pg.locator('.leftoff').count() == 0)
        pg.fill('.modal .crumbsheet input', 'paused at the second case'); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
        check('the pause breadcrumb is the newest on the task, and the band hides', pg.evaluate(f"() => {P}.state.tasks.find(t => t.id === '{fa}').crumbs.at(-1).text") == 'paused at the second case'
              and not pg.is_visible('#nowbar'))
        pg.hover(f'.col-today .row[data-id="{fa}"]'); pg.click(f'.col-today .row[data-id="{fa}"] [data-act=start]'); pg.wait_for_timeout(200)
        pg.screenshot(path=os.path.join(tempfile.gettempdir(), 'docket-nowbar.png'))
        # Nothing planned for the next working day yet (Day view tests above may have moved blocks there), so
        # Wrap up's picks start from today's unfinished tasks.
        pg.evaluate(f"() => {{ const P = {P}, d = new Date().toLocaleDateString('en-CA'); P.state.tasks.forEach(t => {{ if (t.focusOn && t.focusOn > d) t.focusOn = null; }}); P.commit(); }}")
        pg.click('[data-shutdown]'); pg.wait_for_timeout(300)
        check('Wrap up opens the shutdown ritual with the active task to leave a breadcrumb on', pg.locator('.modal .shutdown').count() == 1
              and pg.locator(f'.modal [data-crumb="{fa}"]').count() == 1 and pg.locator(f'.modal [data-pick="{fa}"]:checked').count() == 1)
        pg.fill(f'.modal [data-crumb="{fa}"]', 'pick up at the date edge case')
        unpicked = pg.evaluate("() => { const c = document.querySelector('.modal [data-pick]:not(:checked)'); return c ? c.dataset.pick : null; }")
        # Tasks 13.4.0: ticks first. A pick offers "Add a first step"; the line opens only from it.
        check('each picked task for tomorrow offers Add a first step, with its line hidden; unpicked ones show neither',
              pg.is_visible(f'.modal [data-addstep="{fa}"]') and not pg.is_visible(f'.modal [data-step="{fa}"]')
              and (unpicked is None or not (pg.is_visible(f'.modal [data-step="{unpicked}"]') or pg.is_visible(f'.modal [data-addstep="{unpicked}"]'))))
        if unpicked:
            pg.check(f'.modal [data-pick="{unpicked}"]'); pg.wait_for_timeout(100)
            check('ticking a pick offers its Add a first step link', pg.is_visible(f'.modal [data-addstep="{unpicked}"]'))
            pg.uncheck(f'.modal [data-pick="{unpicked}"]'); pg.wait_for_timeout(100)
        pg.click(f'.modal [data-addstep="{fa}"]'); pg.wait_for_timeout(100)
        check('Add a first step opens the line', pg.is_visible(f'.modal [data-step="{fa}"]') and not pg.is_visible(f'.modal [data-addstep="{fa}"]'))
        pg.fill(f'.modal [data-step="{fa}"]', 'Reread the <b>edge</b> case')
        pg.screenshot(path=os.path.join(tempfile.gettempdir(), 'docket-shutdown.png'))
        pg.click('.modal .shutdown .btn.primary'); pg.wait_for_timeout(400)
        res = pg.evaluate(f"""() => {{ const P = {P}, d = new Date().toLocaleDateString('en-CA'), t = P.state.tasks.find(t => t.id === '{fa}');
          return {{focusOn: t.focusOn, crumb: t.crumbs.at(-1).text, today: d, wrapped: P.focusModel.dayCounts(P.focusLog, d).wrapped,
            next: P.dayModel.nextWorkday(P.dp.sprint, d), active: P.focusModel.activeOf(P.focusLog, d)}}; }}""")
        check('wrapping up lines the pick up for the next working day, saves the breadcrumb and stops the task',
              res['focusOn'] == res['next'] and res['crumb'] == 'pick up at the date edge case' and res['wrapped'] and res['active'] is None)
        check('Wrap up saves the first step typed for a pick', pg.evaluate(f"() => {P}.state.tasks.find(t => t.id === '{fa}').firstStep") == 'Reread the <b>edge</b> case')

        # ---------- delegating: quick add >@, the Assign picker, follow-ups, Got it back, People tray ----------
        pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
        pg.evaluate(f"() => {{ {P}.state.view = 'today'; {P}.commit(); }}"); pg.wait_for_timeout(200)
        dg = pg.evaluate(f"""async () => {{ const P = {P}, m = await import('/apps/tasks/js/actions.js'), M = await import('/apps/tasks/js/delegate-model.js');
          const t = m.addTask('Draft the RFC >@leadership'); await new Promise(r => setTimeout(r, 300));
          const d = new Date().toLocaleDateString('en-CA');
          return {{waiting: t.waiting, who: t.who.length, nudge: t.nudgeOn, want: M.addWorkdays(d, 2, P.dp.sprint), parsed: P.parseQuick('x >@sam @kim')}}; }}""")
        check('Quick add >@name delegates: waiting, with a follow-up 2 working days out', dg['waiting'] and dg['who'] == 1 and dg['nudge'] == dg['want'])
        check('Quick add: @name involves, >@name delegates', dg['parsed']['people'] == ['sam', 'kim'] and dg['parsed']['delegate'] is True)
        tid = pg.evaluate(f"""async () => {{ const m = await import('/apps/tasks/js/actions.js'); const t = m.addTask('Hand this over !3 ~s'); return t.id; }}""")
        pg.evaluate(f"() => {{ {P}.state.view = 'rank'; {P}.commit(); }}"); pg.wait_for_timeout(200)
        pg.click(f'main .row[data-id="{tid}"] .title'); pg.wait_for_timeout(150)
        pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
        pg.keyboard.press('a'); pg.wait_for_timeout(200)
        check('A opens the Assign picker with the box focused', pg.locator('.menu .apick-body').count() == 1 and pg.evaluate("document.activeElement.id") == 'apickQ')
        pg.keyboard.type('Dev'); pg.wait_for_timeout(100)
        check('typing filters people and groups', pg.locator('.menu .apk').count() >= 1 and all('Dev' in x for x in pg.locator('.menu .apk .nm').all_inner_texts()))
        pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
        t = pg.evaluate(f"() => {P}.state.tasks.find(t => t.id === '{tid}')")
        check('Enter delegates to the first match: waiting with a follow-up date', len(t['who']) == 1 and t['waiting'] and t['nudgeOn'] is not None)
        check('a toast offers Undo and Just involve them', 'Handed off to' in pg.inner_text('#toast') and 'Just involve them' in pg.inner_text('#toast'))
        pg.click('#toast button:has-text("Just involve them")'); pg.wait_for_timeout(200)
        t = pg.evaluate(f"() => {P}.state.tasks.find(t => t.id === '{tid}')")
        check('Just involve them keeps the person and stops waiting', len(t['who']) == 1 and not t['waiting'] and t['nudgeOn'] is None)
        pg.keyboard.press('w'); pg.wait_for_timeout(200)
        t = pg.evaluate(f"() => {P}.state.tasks.find(t => t.id === '{tid}')")
        check('W turns waiting on, with a follow-up date', t['waiting'] and t['nudgeOn'] is not None)
        # Due follow-up: Today shows it in Needs you, Nudged pushes it, Got it back ends the wait and marks it came back.
        pg.evaluate(f"""() => {{ const P = {P}, t = P.state.tasks.find(t => t.id === '{tid}'); const d = new Date(); d.setDate(d.getDate() - 1);
          t.nudgeOn = d.toLocaleDateString('en-CA'); P.state.view = 'today'; P.ui.planWeek = false; P.commit(); }}"""); pg.wait_for_timeout(200)
        check('Today: Waiting on others shows the follow-up due, first, with a bell', pg.evaluate(f"() => !!document.querySelector('.col-today .waitp .wgrp .row[data-id=\"{tid}\"] [data-act=nudged]') && document.querySelector('.col-today .waitp .wgrp').contains(document.querySelector('.col-today .waitp .row[data-id=\"{tid}\"]'))") and pg.locator('.col-today .waitp header .sig').count() == 1)
        pg.click(f'.col-today .waitp .row[data-id="{tid}"] [data-act=nudged]'); pg.wait_for_timeout(200)
        t = pg.evaluate(f"() => {P}.state.tasks.find(t => t.id === '{tid}')")
        check('Nudged moves the follow-up forward and leaves a breadcrumb', t['nudgeOn'] > pg.evaluate("new Date().toLocaleDateString('en-CA')") and t['crumbs'][-1]['text'].startswith('Nudged'))
        check('Waiting on others groups by person, with the follow-up buttons', pg.locator(f'.col-today .wgrp .row[data-id="{tid}"] [data-act=gotback]').count() == 1)
        pg.click(f'.col-today .wgrp .row[data-id="{tid}"] [data-act=gotback]'); pg.wait_for_timeout(200)
        t = pg.evaluate(f"() => {P}.state.tasks.find(t => t.id === '{tid}')")
        check('Got it back stops waiting and marks it came back', not t['waiting'] and t['nudgeOn'] is None and t.get('cameBack'))
        inbox_ids = lambda: pg.evaluate("() => [...document.querySelectorAll('.col-inbox .inrows .row[data-id]')].map(r => r.dataset.id)")
        check('it shows in the Inbox, marked Came back', tid in inbox_ids())
        pg.click(f'.col-inbox .row[data-id="{tid}"] .title'); pg.wait_for_timeout(250)
        check('clicking it opens the drawer, which says Came back', 'came back' in pg.inner_text('#drawer .dsort').lower())
        pg.click('#drawer .dsort [data-d=sort][data-v="3"]'); pg.wait_for_timeout(300)
        t = pg.evaluate(f"() => {P}.state.tasks.find(t => t.id === '{tid}')")
        check('sorting it from the drawer handles Came back', 'cameBack' not in t and t['value'] == 3 and tid not in inbox_ids())
        pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
        inbox_n = "async () => (await import('/apps/tasks/js/state.js')).inboxQueue().length"
        n0 = pg.evaluate(inbox_n)
        if n0:
            pg.keyboard.press('Escape'); pg.keyboard.press('3'); pg.wait_for_timeout(200); pg.keyboard.press('3'); pg.wait_for_timeout(300)
            check('one key in the Inbox sorts the first task and moves to the next one', pg.evaluate(inbox_n) == n0 - 1 and pg.evaluate(f"{P}.state.view") == 'today')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
        if pg.locator('.col.colon').count(): pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
        check('Esc leaves the Inbox column', pg.locator('.col.colon').count() == 0)
        check('the sidebar has the four places', pg.eval_on_selector_all('#snav .sitem', 'els => els.map(e => e.dataset.nav)') == ['today', 'all', 'people', 'archive'])
        # All tasks (Tasks 12.5.0): every open task in the scope, in one place, whether or not it is on a day.
        pg.click('#snav [data-nav="all"]'); pg.wait_for_timeout(300)
        want_open = pg.evaluate("() => { const P = window.__tasks; return P.state.tasks.filter(t => !t.done).length; }")
        check('All tasks lists every open task', pg.locator('.allview .row[data-id]').count() == want_open and want_open > 0)
        pg.click('[data-allf="noday"]'); pg.wait_for_timeout(200)
        noday = pg.evaluate("() => { const P = window.__tasks, d = new Date(), t0 = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); return P.state.tasks.filter(t => !t.done && t.focusOn !== t0 && !t.waiting).length; }")
        check('Not on a day shows the tasks no day holds', pg.locator('.allview .row[data-id]').count() == noday)
        pg.click('[data-allf="all"]'); pg.click('#snav [data-nav="today"]'); pg.wait_for_timeout(300)
        # ---------- Places (Tasks 8.0.0): Plan week in the sidebar, the drawer closes on a new place, Done renders ----------
        some0 = pg.evaluate(f"() => {P}.state.tasks.find(t => !t.done && t.value && t.effort && !t.waiting && !t.pr).id")
        pg.evaluate(f"id => {P}.openDrawer(id)", some0); pg.wait_for_timeout(200)
        # Tasks 13.5.0 (UX review 4A): the week's ranking is the Ranked lens of All (This week and All tasks are one page).
        check('Today has no This week toggle any more', pg.locator('#phead [data-planweek]').count() == 0 and pg.locator('#phead [data-alllens]').count() == 0)
        pg.click('#snav [data-nav="all"]'); pg.wait_for_timeout(200)
        pg.evaluate(f"id => {P}.openDrawer(id)", some0); pg.wait_for_timeout(200)
        check('All has three lenses: Ranked, Matrix and By list', pg.eval_on_selector_all('#phead [data-alllens]', 'els => els.map(e => e.dataset.alllens)') == ['rank', 'eisen', 'list']
              and pg.locator('#phead [data-alllens=list].on').count() == 1)
        pg.click('#phead [data-alllens=rank]'); pg.wait_for_timeout(300)
        check('Ranked closes an open task', not pg.evaluate("document.getElementById('app').classList.contains('drawer-open')"))
        check('Ranked is the week: titled All tasks, All lit in the sidebar, the planweek page and address', pg.inner_text('#phead h1') == 'All tasks' and pg.locator('#snav .sitem.on[data-nav=all]').count() == 1 and pg.locator('#phead [data-alllens=rank].on').count() == 1
              and pg.locator('.today3.planweek').count() == 1 and pg.url.endswith('#/plan-week'))
        some = pg.evaluate(f"() => {P}.state.tasks.find(t => !t.done && t.value && t.effort && !t.waiting && !t.pr).id")
        pg.evaluate(f"id => {P}.openDrawer(id)", some); pg.wait_for_timeout(200)
        check('an open task is in the address, on the same Back step', pg.url.endswith(f'#/task/{some}'))
        pg.click('#snav .sitem[data-nav=people]'); pg.wait_for_timeout(300)
        check('going to another place closes the drawer', not pg.evaluate("document.getElementById('app').classList.contains('drawer-open')") and pg.url.endswith('#/people'))
        pg.go_back(); pg.wait_for_timeout(400)
        check('Back returns to Week (not to the drawer)', pg.inner_text('#phead h1') == 'All tasks' and pg.url.endswith('#/plan-week'))
        pg.click('#snav .sitem[data-nav=today]'); pg.wait_for_timeout(300)
        check('Today in the sidebar leaves Week', pg.inner_text('#phead h1') == pg.evaluate("new Date().toLocaleDateString(undefined, {weekday: 'long'})") and pg.locator('.today3.planweek').count() == 0 and pg.url.endswith('#/today'))
        pg.click('#snav .sitem[data-nav=archive]'); pg.wait_for_timeout(300)
        check('Done renders its own page (not Today\'s columns)', pg.inner_text('#phead h1') == 'Done' and pg.locator('.today3').count() == 0 and pg.url.endswith('#/done'))
        pg.reload(); pg.wait_for_timeout(2500)
        check('a reload stays on Done', pg.evaluate(f'{P}.state.view') == 'archive' and pg.url.endswith('#/done'))
        pg.goto(APP + f'#/task/{some}'); pg.wait_for_timeout(2500)
        check('a bookmarked task address opens that task', pg.evaluate("document.getElementById('app').classList.contains('drawer-open')") and pg.input_value('#drawer .d-title') == pg.evaluate(f"() => {P}.state.tasks.find(t => t.id === '{some}').title"))
        pg.goto(APP + '#/today'); pg.wait_for_timeout(2500)
        pg.keyboard.press('Escape'); pg.wait_for_timeout(150)
        # People: the Unassigned tray, drag a task onto a card to delegate it.
        uid = pg.evaluate(f"""async () => {{ const m = await import('/apps/tasks/js/actions.js'); return m.addTask('Tray task').id; }}""")
        pg.keyboard.press('5'); pg.wait_for_timeout(300)
        check('People has an Unassigned tray with tasks that have no one on them', pg.locator(f'.ptray .row[data-id="{uid}"]').count() == 1)
        pg.fill('#ptrayQ', 'zzz-no-match'); pg.wait_for_timeout(100)
        check('the tray filter narrows it', pg.locator('.ptray .row').count() == 0)
        pg.fill('#ptrayQ', 'Tray task'); pg.wait_for_timeout(100)
        target = pg.locator('.pcard').first.get_attribute('data-person')
        pg.drag_and_drop(f'.ptray .row[data-id="{uid}"]', f'.pcard[data-person="{target}"]'); pg.wait_for_timeout(300)
        t = pg.evaluate(f"() => {P}.state.tasks.find(t => t.id === '{uid}')")
        check('dragging from the tray onto a person delegates it to them', t['who'] == [target] and t['waiting'] and t['nudgeOn'] is not None)
        check('their card lists it under Waiting on them', pg.locator(f'.pcard[data-person="{target}"] .row[data-id="{uid}"]').count() == 1)
        pg.click('[data-pfilter=team]'); pg.wait_for_timeout(150)
        check('My team and Everyone filter the cards', pg.evaluate("window.__tasks.ui.peopleFilter") == 'team')
        pg.click('[data-pfilter=all]'); pg.wait_for_timeout(150)
        pg.fill('#ptrayQ', '')
        pg.evaluate(f"""() => {{ const P = {P}; P.state.tasks = P.state.tasks.filter(t => !['{tid}', '{uid}'].includes(t.id) && t.title !== 'Draft the RFC'); P.state.view = 'today'; P.commit(); return P.saved(); }}""")
        pg.wait_for_timeout(200)

        # ---------- row fields: hide optional fields on rows, alerts still show ----------
        ado_on(pg)  # the ADO number field
        rf = pg.evaluate(f"""() => {{ const P = {P}, d = new Date().toLocaleDateString('en-CA');
          const add = (n, x) => {{ const c = new Date(d + 'T12:00'); c.setDate(c.getDate() + n); return c.toLocaleDateString('en-CA'); }};
          const base = {{done: false, value: 3, effort: 'M', ageFrom: d, who: [], listId: P.state.lists[0].id, rank: 0}};
          const html = (t, o) => {{ const div = document.createElement('div'); div.innerHTML = P.row(Object.assign({{}}, base, t), o); return div.firstElementChild; }};
          const all = ['ado','pr','prai','agent','due','repeat','waiting','stale','people','list','crumb','score','start','today'];
          const soon = html({{id: 'x1', title: 'Soon', due: add(2), item: {{system: 'ado', id: 7}}}}, {{hidden: all}});
          const late = html({{id: 'x2', title: 'Late', due: add(-2)}}, {{hidden: all}});
          const pr = html({{id: 'x3', title: 'PR', pr: {{id: 9, repo: 'r', tier: 'blocking', via: []}}}}, {{hidden: all}});
          const nudge = html({{id: 'x4', title: 'Nudge', waiting: true, nudgeOn: add(-1)}}, {{hidden: all}});
          const shown = html({{id: 'x5', title: 'Shown', due: add(2), item: {{system: 'ado', id: 7}}}}, {{start: true, hidden: []}});
          return {{
            soonCal: !!soon.querySelector('.sig.soon'), soonAdo: !!soon.querySelector('.sig.ado'), soonScore: !!soon.querySelector('.score'), soonToday: !!soon.querySelector('.tday'),
            lateCal: !!late.querySelector('.sig.warn'), prNum: !!pr.querySelector('.sig.ado'), prBlock: !!pr.querySelector('.sig.warn'),
            nudge: !!nudge.querySelector('.sig.acc'), shownAll: !!(shown.querySelector('.sig.ado') && shown.querySelector('.sig.soon') && shown.querySelector('.score') && shown.querySelector('.tday') && shown.querySelector('.tstart'))
          }}; }}""")
        check('row fields hide optional fields', not rf['soonCal'] and not rf['soonAdo'] and not rf['soonScore'] and not rf['soonToday'])
        check('row fields keep alerts: overdue, blocking PR (number hidden), nudge due', rf['lateCal'] and rf['prBlock'] and not rf['prNum'] and rf['nudge'])
        check('with nothing hidden every field shows', rf['shownAll'])
        pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
        pg.evaluate(f"() => {{ {P}.state.view = 'today'; {P}.commit(); }}"); pg.wait_for_timeout(200)
        pg.click('#setBtn'); pg.wait_for_timeout(150); pg.click('.menu [data-set=rows]'); pg.wait_for_timeout(200)
        check('the Display button opens Row fields with a preview row', pg.locator('.modal .rowfields').count() == 1 and pg.locator('.modal .rfprev .row').count() == 1
              and pg.locator('.modal .rfprev .row .who').count() == 1 and pg.locator('.modal [data-rf]').count() == 15 and pg.locator('.modal .rfprev .row .sig.prod').count() == 1)
        pg.uncheck('.modal [data-rf=score]'); pg.uncheck('.modal [data-rf=people]'); pg.wait_for_timeout(100)
        check('the preview follows the checkboxes', pg.locator('.modal .rfprev .row .score').count() == 0 and pg.locator('.modal .rfprev .row .who').count() == 0)
        pg.screenshot(path=os.path.join(tempfile.gettempdir(), 'docket-rowfields.png'))
        pg.click('.modal [data-close].btn'); pg.wait_for_timeout(150)
        check('Cancel changes nothing', pg.evaluate(f"{P}.state.rowFields.hidden") == [])
        pg.click('#setBtn'); pg.wait_for_timeout(150); pg.click('.menu [data-set=rows]'); pg.wait_for_timeout(200)
        pg.uncheck('.modal [data-rf=score]'); pg.uncheck('.modal [data-rf=people]')
        pg.click('.modal [data-rfsave]'); pg.wait_for_timeout(300)
        check('Save hides the fields on the board', sorted(pg.evaluate(f"{P}.state.rowFields.hidden")) == ['people', 'score']
              and pg.locator('main .row').count() > 0 and pg.locator('main .row .score').count() == 0 and pg.locator('main .row .who').count() == 0)
        pg.evaluate(f'{P}.saved()'); pg.wait_for_timeout(300)
        pg.reload(); pg.wait_for_function('window.__tasks', timeout=15000); pg.wait_for_timeout(1200)
        check('row fields survive a reload', sorted(pg.evaluate(f"{P}.state.rowFields.hidden")) == ['people', 'score'] and pg.locator('main .row .score').count() == 0)
        pg.click('#setBtn'); pg.wait_for_timeout(150); pg.click('.menu [data-set=rows]'); pg.wait_for_timeout(200)
        pg.click('.modal [data-rfreset]'); pg.click('.modal [data-rfsave]'); pg.wait_for_timeout(300)
        check('Reset to defaults shows everything again', pg.evaluate(f"{P}.state.rowFields.hidden") == [])

        pg.wait_for_function('navigator.serviceWorker.controller !== null || navigator.serviceWorker.getRegistration().then(r => !!r)', timeout=10000)
        scope = pg.evaluate("navigator.serviceWorker.getRegistration().then(r => r && r.scope)")
        check('it registers its own service worker for the whole site', scope == SITE + '/')
        pg.wait_for_timeout(1500)
        cached = pg.evaluate("caches.keys().then(ks => Promise.all(ks.map(k => caches.open(k).then(c => c.keys())))).then(all => all.flat().map(r => new URL(r.url).pathname))")
        check('the service worker precaches the files app.json lists', '/apps/tasks/js/people.js' in cached and '/shared/workshop-sdk.js' in cached and '/icons/favicon.svg' in cached)
        # ---------- first-run tour, on a brand new board in a fresh browser profile ----------
        ctx2 = b.new_context(viewport={'width': 1280, 'height': 800})
        p2 = ctx2.new_page()
        p2.on('pageerror', lambda e: errors.append('tour: ' + str(e)))
        p2.goto(APP); p2.wait_for_function('window.__tasks', timeout=15000); p2.wait_for_timeout(1200)
        check('a brand new board opens the tour', p2.locator('.sheet.tour').count() == 1 and 'Welcome to Tasks' in p2.inner_text('.sheet.tour'))
        check('it says where the board is saved', 'saved in this browser' in p2.inner_text('.sheet.tour'))
        p2.click('.tour [data-next]'); p2.wait_for_timeout(150)
        p2.fill('#tourIn', 'My first task'); p2.click('.tour [data-tag="!2"]'); p2.keyboard.press('Enter'); p2.wait_for_timeout(200)
        p2.click('.tour [data-samples]'); p2.wait_for_timeout(200)
        st = p2.evaluate("() => { const s = window.__tasks.state, l = s.lists.find(l => l.name === 'Samples'); return {first: s.tasks.find(t => t.title === 'My first task'), samples: l ? s.tasks.filter(t => t.listId === l.id).length : 0}; }")
        check('tasks added in the tour use the tags', st['first'] is not None and st['first']['value'] == 3)
        check('sample tasks land in their own Samples list', st['samples'] == 6)
        p2.click('.tour [data-next]'); p2.wait_for_timeout(150)
        check('the tour explains how Tasks decides', 'How Tasks decides' in p2.inner_text('.sheet.tour'))
        p2.click('.tour [data-next]'); p2.wait_for_timeout(150)
        p2.click('#tourSprint button.primary'); p2.wait_for_timeout(300)
        check('the optional sprint step saves a sprint and example templates', p2.evaluate("window.__tasks.dp.sprint.anchor") is not None and p2.evaluate("window.__tasks.dp.templates.length") == 3)
        p2.locator('.tour .trow [data-p=on]').first.check()
        p2.click('.tour [data-next]'); p2.wait_for_timeout(300)
        check('checked every-sprint presets are saved', p2.evaluate("window.__tasks.dp.recurring.map(r => r.title)") == ['Sprint planning'])
        p2.click('.tour [data-next]'); p2.wait_for_timeout(200)
        check('finishing closes the tour on Today', p2.locator('.sheet.tour').count() == 0 and p2.evaluate("window.__tasks.state.view") == 'today')
        p2.evaluate('window.__tasks.saved()'); p2.wait_for_timeout(300)
        p2.reload(); p2.wait_for_function('window.__tasks', timeout=15000); p2.wait_for_timeout(1200)
        check('the tour does not open again after reload', p2.locator('.sheet.tour').count() == 0 and p2.evaluate("!!window.__tasks.state.onboarded"))
        p2.keyboard.press('?'); p2.wait_for_timeout(150); p2.click('.modal [data-tour]'); p2.wait_for_timeout(200)
        check('the keyboard help can show the tour again', p2.locator('.sheet.tour').count() == 1)
        p2.click('.tour [data-skip]'); p2.wait_for_timeout(150)
        check('skip closes it', p2.locator('.sheet.tour').count() == 0)
        ctx2.close()

        # ---------- Use sprints off: the setup screen's skip, weekday templates, the gear switch ----------
        ctx3 = b.new_context(viewport={'width': 1280, 'height': 800})
        # A Workshop site's registry declares Tasks' settings (Workshop docs/app-settings.md), so Tasks links them.
        with open(os.path.join(APP_DIR, 'app.json')) as f: manifest = json.load(f)
        ctx3.route('**/apps/registry.json', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps({'apps': [{'base': '/apps/tasks/', 'manifest': manifest}]})))
        p3 = ctx3.new_page()
        p3.on('pageerror', lambda e: errors.append('sprints: ' + str(e)))
        p3.goto(APP); p3.wait_for_function('window.__tasks', timeout=15000); p3.wait_for_timeout(1200)
        if p3.locator('.sheet.tour').count(): p3.click('.tour [data-skip]'); p3.wait_for_timeout(150)
        Q = 'window.__tasks'
        p3.keyboard.press('2'); p3.wait_for_timeout(300)
        check('sprints are on by default: Day asks when a sprint starts', p3.locator('#dpSetup').count() == 1 and p3.evaluate(f'{Q}.dp.sprint.enabled') is True)
        p3.click('[data-dp=nosprints]'); p3.wait_for_timeout(300)
        tpls = p3.evaluate(f'{Q}.dp.templates.map(t => [t.name, t.weekdays])')
        check('"Skip, I don\'t use sprints" turns sprints off and adds weekday templates', p3.evaluate(f'{Q}.dp.sprint.enabled') is False and len(tpls) == 2 and tpls[0][1] == [1, 2, 3, 4] and tpls[1][1] == [5])
        check('Day shows blocks without a sprint, and the header has no sprint', p3.locator('#dpSetup').count() == 0 and 'sprint' not in p3.inner_text('#phead').lower())
        app_set = """() => new Promise(res => { const r = indexedDB.open('workshop'); r.onsuccess = () => {
          const q = r.result.transaction('data').objectStore('data').get('settings/app-settings'); q.onsuccess = () => res(q.result ? q.result.items : null); }; })"""
        p3.wait_for_timeout(300)
        items = p3.evaluate(app_set)
        check('inside a Workshop site, turning sprints off is saved to Workshop\'s app settings', items is not None and any(i['id'] == 'tasks' and i['values'].get('sprints') is False for i in items))
        p3.click('[data-dp=settings]'); p3.wait_for_timeout(200)
        check('settings show Use sprints off, weekday checkboxes, and no sprint start date', p3.locator('.dsettings [data-s=enabled]').is_checked() is False
              and p3.locator('.dsettings [data-tf=wd]').count() > 0 and p3.locator('.dsettings [data-s=anchor]').count() == 0 and 'Workshop' in p3.inner_text('.dsprints'))
        p3.locator('.dsettings [data-ti="1"] [data-tf=wd][data-n="1"]').check(); p3.wait_for_timeout(100)
        check('two templates on one weekday show an error', 'Monday is in' in p3.inner_text('.dsettings .derr'))
        p3.locator('.dsettings [data-ti="1"] [data-tf=wd][data-n="1"]').uncheck(); p3.wait_for_timeout(100)
        p3.click('.dsettings [data-close]'); p3.wait_for_timeout(200)
        # Settings (the Workshop app) turns sprints back on: Tasks follows.
        p3.evaluate("""async () => { const {connect} = await import('/shared/workshop-sdk.js'); const ws = await connect({app: 'settings'}); await ws.appSettings.set({sprints: true}, {app: 'tasks'}); }""")
        p3.wait_for_timeout(1500)
        check('Workshop\'s Settings turning sprints on is followed by Tasks', p3.evaluate(f'{Q}.dp.sprint.enabled') is True and p3.locator('#dpSetup').count() == 1)
        ctx3.close()

        check('no errors on the page', errors == [])
        if errors: print('\n'.join('  ' + e for e in errors))
        b.close()
    srv.shutdown()
    print(f'\n{len(failed)} failed' if failed else '\nAll checks passed')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
