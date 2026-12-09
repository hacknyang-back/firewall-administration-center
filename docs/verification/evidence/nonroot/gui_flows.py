"""GUI functional audit (Level 1/2/5): real browser actions -> captured API calls -> resulting config/compile.
Auth ON, throw-away data dir, target never applied. Usage: gui_flows.py BASE OUT_JSON"""
import json, os, sys, re
PW1, PW2 = os.environ["AUDIT_PW1"], os.environ["AUDIT_PW2"]  # throw-away server: FAC_ADMIN_PASSWORD=$AUDIT_PW1
from playwright.sync_api import sync_playwright, expect
base, outp = sys.argv[1], sys.argv[2]
R = {}; calls = []
def check(name, ok, detail=""):
    R[name] = {"ok": bool(ok), "detail": str(detail)[:400]}; print(("PASS " if ok else "FAIL ") + name, str(detail)[:200])
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = b.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
    ctx.add_init_script("localStorage.setItem('fac.lang','en');localStorage.setItem('fac.target','host')")
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("request", lambda r: "/api/" in r.url and r.method != "GET" and calls.append(f"{r.method} {r.url.split('/api',1)[1]}"))
    api = lambda path: pg.evaluate(f"fetch('/api{path}').then(r => r.json())")
    def last(prefix):
        return [c for c in calls if c.startswith(prefix)]
    # 1 login
    pg.goto(base + "/#/dashboard"); pg.wait_for_selector("#login-user")
    pg.fill("#login-pass", "wrong-password"); pg.click("button[type=submit]"); pg.wait_for_timeout(800)
    check("login.wrong_rejected", "Wrong username or password" in pg.inner_text(".login-form .err") and pg.locator("#login-user").count() == 1, pg.inner_text(".login-form .err"))
    pg.fill("#login-pass", PW1); pg.click("button[type=submit]"); pg.wait_for_selector(".page h1")
    check("login.ok", pg.inner_text(".page h1") == "Dashboard")
    # 2 policy create via drawer
    pg.goto(base + "/#/policies"); pg.wait_for_selector("[data-testid=add-policy]")
    pg.click("[data-testid=add-policy]"); d = pg.locator(".drawer"); d.wait_for()
    d.locator("input.mono").first.fill("50")
    d.locator("input:not(.mono):not([type=checkbox]):not([type=radio])").first.fill("AUDIT-LAN-DMZ-DROP")
    sels = d.locator("select")
    for i in range(sels.count()):
        opts = sels.nth(i).locator("option").all_inner_texts()
        if "LAN" in opts and "DMZ" in opts:
            sels.nth(i).select_option("LAN"); sels.nth(i + 1).select_option("DMZ"); break
    d.get_by_text("Drop", exact=True).click()
    d.locator("[data-testid=drawer-save]").click(); pg.wait_for_selector(".drawer", state="detached", timeout=5000)
    cfg = api("/config"); pol = next((x for x in cfg["policies"] if x["id"] == 50), None)
    check("policy.create.api_call", last("POST /config/policies"), last("POST /config/policies"))
    check("policy.create.persisted", pol and pol["action"] == "drop" and pol["src_zone"] == "LAN" and pol["dst_zone"] == "DMZ", pol)
    comp = api("/compile"); rule = [l for l in comp["script"].splitlines() if "fac:pol:50" in l]
    check("policy.create.compiled", rule and " drop" in rule[0] and "ens34" in rule[0] and "ens35" in rule[0], rule)
    row = pg.locator(".tbl tbody tr", has_text="AUDIT-LAN-DMZ-DROP"); row.wait_for()
    order0 = [x["id"] for x in cfg["policies"]]
    # 3 move up
    row.locator(".mv button").first.click(); pg.wait_for_timeout(800)
    order1 = [x["id"] for x in api("/config")["policies"]]
    s = api("/compile")["script"]; pos = {i: s.find(f"fac:pol:{i}") for i in order1}
    check("policy.move", last("POST /policies/move") and order1.index(50) == order0.index(50) - 1
          and sorted(order1, key=lambda i: pos[i]) == order1, {"before": order0, "after": order1})
    # 4 disable toggle
    row = pg.locator(".tbl tbody tr", has_text="AUDIT-LAN-DMZ-DROP")
    pg.get_by_role("switch", name="#50").click(force=True); pg.wait_for_timeout(800)
    pol = next(x for x in api("/config")["policies"] if x["id"] == 50)
    check("policy.disable", pol["enabled"] is False and "fac:pol:50" not in api("/compile")["script"], pol["enabled"])
    # 5 delete
    pg.get_by_role("button", name="Delete AUDIT-LAN-DMZ-DROP").click()
    pg.locator(".modal button.danger").click(); pg.wait_for_timeout(800)
    check("policy.delete", last("DELETE /config/policies/50") and all(x["id"] != 50 for x in api("/config")["policies"]))
    # 6 address CRUD + reference protection
    pg.goto(base + "/#/addresses"); pg.click("[data-testid=add-addresses]"); d = pg.locator(".drawer"); d.wait_for()
    d.locator("input[name=name]").fill("AUDIT_BAD"); d.locator("label:has(input[value=host])").click()
    d.locator("textarea[name=value]").fill("999.1.1.1"); d.locator("[data-testid=drawer-save]").click(); pg.wait_for_timeout(700)
    check("address.invalid_ip_rejected_in_gui", d.locator(".callout.bad").is_visible() and not any(a["name"] == "AUDIT_BAD" for a in api("/config")["addresses"]),
          d.locator(".callout.bad").inner_text() if d.locator(".callout.bad").is_visible() else "no error shown")
    pg.keyboard.press("Escape")
    r = pg.evaluate("fetch('/api/config/addresses/LAN_NET',{method:'DELETE',headers:{'X-FAC-Request':'1'}}).then(async r=>[r.status,await r.text()])")
    check("address.in_use_delete_refused", 400 <= r[0] < 500 and "LAN_NET" in r[1] and any(a["name"] == "LAN_NET" for a in api("/config")["addresses"]), r)
    # 7 simulator predict
    pg.goto(base + "/#/simulator"); pg.wait_for_selector("[data-testid=sim-run]"); pg.click("[data-testid=sim-run]"); pg.wait_for_timeout(1200)
    check("simulator.predict_calls_api", last("POST /simulate"), last("POST /simulate"))
    body = pg.inner_text(".page")
    check("simulator.verdict_shown", re.search(r"Accept|Drop|Reject", body) is not None)
    # 8 ruleset viewer (non-root: must say it could not read, not "no table")
    pg.goto(base + "/#/ruleset"); pg.wait_for_timeout(1500)
    check("ruleset.read_failure_shown", "could not be read" in pg.inner_text(".page"), pg.inner_text(".page")[:300])
    # 9 discard candidate
    pg.goto(base + "/#/configuration"); pg.wait_for_timeout(1000)
    pg.get_by_role("button", name="Discard changes").click(); pg.locator(".modal .btn.danger, .modal .btn.primary").last.click(); pg.wait_for_timeout(1000)
    st = api("/apply/status?target=host")
    # never applied on this machine (no root): discard must say so instead of claiming success
    toast = pg.locator(".toast").all_inner_texts()
    check("config.discard_without_running_is_reported", last("POST /config/discard") and st["dirty"] is True and any("nothing has been applied" in x for x in toast), toast)
    # 10 reports CSV
    pg.goto(base + "/#/reports"); pg.wait_for_selector("[data-rep=csv]")
    with pg.expect_download() as dl: pg.click("[data-rep=csv]")
    path = dl.value.path(); txt = open(path).read()
    check("reports.csv_download", txt.startswith("section,key,value"), txt[:80])
    # 11 password change -> logout -> login
    pg.goto(base + "/#/admin"); pg.wait_for_timeout(800)
    pw = pg.locator("input[type=password]"); pw.nth(0).fill(PW2); pw.nth(1).fill(PW2)
    pg.get_by_role("button", name="Change password").click(); pg.wait_for_timeout(800)
    check("admin.password_change_call", last("POST /password"), last("POST /password"))
    pg.locator(".page").get_by_role("button", name="Sign out").click(); pg.wait_for_selector("#login-user")
    pg.fill("#login-pass", PW1); pg.click("button[type=submit]"); pg.wait_for_timeout(800)
    old_rejected = pg.locator("#login-user").count() == 1
    pg.fill("#login-pass", PW2); pg.click("button[type=submit]")
    ok = pg.wait_for_selector(".page h1", timeout=5000) is not None
    check("admin.new_password_works_old_rejected", old_rejected and ok)
    # 12 audit log reflects the actions
    au = api("/logs/audit?limit=200"); acts = {a["action"] for a in au}
    check("audit.records_actions", {"login", "password"} <= acts and any(a["ok"] is False and a["action"] == "login" for a in au), sorted(acts))
    check("no_page_errors", not errs, errs)
    b.close()
json.dump({"results": R, "calls": calls}, open(outp, "w"), indent=1)
print(sum(v["ok"] for v in R.values()), "/", len(R), "passed")
