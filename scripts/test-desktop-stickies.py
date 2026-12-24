"""Electron source-level smoke test. Requires a locally running Vite server and Python Playwright.
No build, real account, or real user-data directory is used.
"""
import argparse
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time
import urllib.request
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]


def wait_for(predicate, timeout=30):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = predicate()
        if value:
            return value
        time.sleep(0.1)
    raise AssertionError("Timed out waiting for test condition")


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:5188")
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    if not args.url.startswith(("http://127.0.0.1:", "http://localhost:")):
        parser.error("Use a local Vite server; do not run fixture tests against production")
    screenshots = args.screenshots.resolve() if args.screenshots else None
    if screenshots:
        screenshots.mkdir(parents=True, exist_ok=True)
    checks = []

    with tempfile.TemporaryDirectory(prefix="sherlly-desktop-smoke-") as temporary:
        directory = Path(temporary)
        user_data = directory / "user-data"
        app_data = directory / "app-data"
        user_data.mkdir()
        app_data.mkdir()
        fixture_script = """
          import { encryptVaultPayload } from './src/lib/vaultCrypto.js';
          const encrypted = await encryptVaultPayload({ url: 'https://example.invalid', note: 'smoke-private-note',
            accounts: [{ username: 'smoke-user', password: 'smoke-secret', note: '' }] }, 'smoke-master');
          console.log(JSON.stringify({ tasks: [], logs: [], candidates: [], tools: [], habits: [], vaultCandidates: [],
            reminders: [], notes: [], tombstones: [], settings: { soundEnabled: false, clipboardCaptureEnabled: false },
            vaultItems: [{ id: 'vault_smoke', title: 'Smoke 安全速记', category: 'website', usernameHint: 'sm***r',
              tags: [], encrypted, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }] }));
        """
        seed = subprocess.check_output(["node", "--input-type=module", "-e", fixture_script], cwd=ROOT, text=True, encoding="utf-8")
        (user_data / "sherlly-data.json").write_text(seed, encoding="utf-8")
        command_path = directory / "command.json"
        response_path = directory / "response.json"
        harness = directory / "harness.cjs"
        harness.write_text("""
          const { app, BrowserWindow } = require("electron");
          const fs = require('node:fs');
          app.setPath('appData', __APP_DATA__);
          app.setPath('userData', __USER_DATA__);
          app.setPath('sessionData', __USER_DATA__);
          require(__MAIN__);
          const kindOf = (win) => win.getTitle().startsWith('任务便签') ? 'tasks'
            : win.getTitle().startsWith('安全速记便签') ? 'vault' : 'main';
          app.whenReady().then(() => setInterval(() => {
            if (!fs.existsSync(__COMMAND__)) return;
            const command = JSON.parse(fs.readFileSync(__COMMAND__, 'utf8'));
            fs.unlinkSync(__COMMAND__);
            const windows = BrowserWindow.getAllWindows();
            const win = windows.find((candidate) => kindOf(candidate) === command.kind);
            if (command.op === 'show') { win.show(); }
            if (command.op === 'hide') { win.hide(); }
            if (command.op === 'minimize') { win.minimize(); }
            if (command.op === 'close') { win.close(); }
            if (command.op === 'bounds') { win.setBounds(command.bounds); }
            const result = windows.filter((candidate) => !candidate.isDestroyed()).map((candidate) => ({
              kind: kindOf(candidate), visible: candidate.isVisible(), pinned: candidate.isAlwaysOnTop(),
              bounds: candidate.getBounds(),
            }));
            fs.writeFileSync(__RESPONSE__, JSON.stringify({ id: command.id, windows: result }));
            if (command.op === 'quit') app.quit();
          }, 100));
        """.replace("__APP_DATA__", json.dumps(str(app_data)))
            .replace("__USER_DATA__", json.dumps(str(user_data)))
            .replace("__MAIN__", json.dumps(str(ROOT / "electron/main.cjs")))
            .replace("__COMMAND__", json.dumps(str(command_path)))
            .replace("__RESPONSE__", json.dumps(str(response_path))), encoding="utf-8")

        def control(op, kind=None, **extra):
            identifier = str(time.monotonic_ns())
            payload = {"op": op, "kind": kind, "id": identifier, **extra}
            staging = directory / "command-staging.json"
            staging.write_text(json.dumps(payload), encoding="utf-8")
            os.replace(staging, command_path)
            def read_response():
                try:
                    result = json.loads(response_path.read_text(encoding="utf-8"))
                    return result if result["id"] == identifier else None
                except (OSError, ValueError):
                    return None
            return wait_for(read_response, 10)["windows"]

        def launch(log):
            nonlocal process
            port = free_port()
            environment = dict(os.environ)
            environment.pop("ELECTRON_RUN_AS_NODE", None)
            environment["SHERLLY_RENDERER_URL"] = args.url
            environment["ELECTRON_RENDERER_URL"] = args.url
            executable = ROOT / "node_modules/electron/dist/electron.exe"
            process = subprocess.Popen([str(executable), str(harness), f"--remote-debugging-port={port}"],
                cwd=ROOT, env=environment, stdout=log, stderr=log,
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
            def endpoint():
                if process.poll() is not None:
                    raise AssertionError(f"Electron exited unexpectedly: {process.returncode}")
                try:
                    with urllib.request.urlopen(f"http://127.0.0.1:{port}/json/version", timeout=1) as response:
                        return json.load(response)["webSocketDebuggerUrl"]
                except OSError:
                    return None
            return process, wait_for(endpoint)

        process = None
        with (directory / "electron.log").open("w", encoding="utf-8") as log, sync_playwright() as playwright:
            try:
                process, endpoint = launch(log)
                browser = playwright.chromium.connect_over_cdp(endpoint)
                pages = {}
                errors = []
                def find_pages():
                    for context in browser.contexts:
                        for page in context.pages:
                            try:
                                kind = page.evaluate("window.sherlly?.windowType")
                                if kind and kind not in pages:
                                    pages[kind] = page
                                    page.on("pageerror", lambda error: errors.append(str(error)))
                            except Exception:
                                pass
                    return len(pages) == 3
                wait_for(find_pages)
                tasks, vault, owner = pages["tasks"], pages["vault"], pages["main"]
                for page in pages.values():
                    page.wait_for_load_state("networkidle")
                expect(vault.get_by_role("heading", name="Smoke 安全速记", exact=True)).to_be_visible()
                assert not owner.evaluate("Boolean(window.sherlly === undefined)")
                assert tasks.evaluate("typeof window.sherlly.loadData") == "undefined"
                assert vault.evaluate("typeof window.sherlly.saveData") == "undefined"
                states = {item["kind"]: item for item in control("list")}
                assert states["tasks"]["visible"] and states["vault"]["visible"] and not states["main"]["visible"]
                checks.append("three isolated windows; two stickies visible, owner initially hidden")

                tasks.get_by_label("快速新增任务").fill("Smoke 便签新增")
                tasks.get_by_role("button", name="添加任务", exact=True).click()
                expect(tasks.get_by_text("Smoke 便签新增", exact=True)).to_be_visible()
                expect(tasks.get_by_role("status")).to_have_text("任务已添加")
                tasks.get_by_role("button", name="打开主窗口", exact=True).click()
                expect(owner.get_by_role("heading", name="工作事项闭环", exact=True)).to_be_visible()
                owner.get_by_role("button", name="编辑任务：Smoke 便签新增", exact=True).click()
                owner.locator("#task-title").fill("Smoke 主窗口修改")
                owner.locator("#task-form").get_by_role("button", name="保存修改", exact=True).click()
                expect(tasks.get_by_text("Smoke 主窗口修改", exact=True)).to_be_visible()
                tasks.get_by_role("button", name="完成任务：Smoke 主窗口修改", exact=True).click()
                expect(tasks.get_by_text("Smoke 主窗口修改", exact=True)).to_have_count(0)
                expect(tasks.get_by_role("status")).to_have_text("任务已完成")
                stored = owner.evaluate("window.sherlly.loadData()")
                assert any(task["title"] == "Smoke 主窗口修改" and task["status"] == "done" for task in stored["tasks"])
                checks.append("sticky add -> main edit -> sticky complete; data persisted without losing edits")

                tasks.get_by_label("快速新增任务").fill("Smoke 看一下双便签的小尺寸布局和长标题换行是否正常")
                tasks.get_by_role("button", name="添加任务", exact=True).click()
                expect(tasks.get_by_role("status")).to_have_text("任务已添加")
                for kind, page in (("tasks", tasks), ("vault", vault)):
                    if screenshots:
                        page.screenshot(path=str(screenshots / f"{kind}-default.png"))
                    control("bounds", kind, bounds={"x": 80 if kind == "tasks" else 440, "y": 80, "width": 300, "height": 320})
                    page.wait_for_timeout(200)
                    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                    assert page.locator(".sticky-footer").is_visible()
                    if screenshots:
                        page.screenshot(path=str(screenshots / f"{kind}-300x320.png"))
                checks.append("300x320 layouts; no horizontal overflow; footer and controls visible")

                assert vault.get_by_text("smoke-secret", exact=True).count() == 0
                vault.get_by_label("保险箱主密码").fill("wrong-password")
                vault.get_by_role("button", name="解锁", exact=True).click()
                expect(vault.get_by_role("status")).to_have_text("解锁失败，请检查保险箱主密码")
                vault.clock.install()
                vault.get_by_label("保险箱主密码").fill("smoke-master")
                vault.get_by_role("button", name="解锁", exact=True).click()
                expect(vault.get_by_text("smoke-secret", exact=True)).to_be_visible()
                assert "smoke-secret" not in json.dumps(tasks.evaluate("window.sherlly.getStickyState()"))
                vault.clock.fast_forward(120001)
                expect(vault.get_by_text("smoke-secret", exact=True)).to_have_count(0)
                expect(vault.get_by_label("保险箱主密码")).to_have_value("")
                checks.append("masked by default, wrong password rejected, local unlock, 2-minute auto-lock")

                vault.get_by_label("保险箱主密码").fill("smoke-master")
                vault.get_by_role("button", name="解锁", exact=True).click()
                expect(vault.get_by_text("smoke-secret", exact=True)).to_be_visible()
                vault.get_by_role("button", name="复制密码", exact=True).click()
                expect(vault.get_by_role("status")).to_contain_text("已复制")
                vault.get_by_role("button", name="隐藏便签", exact=True).click()
                states = {item["kind"]: item for item in control("list")}
                assert not states["vault"]["visible"]
                tasks.evaluate("window.sherlly.showSticky('vault')")
                expect(vault.get_by_role("button", name="解锁", exact=True)).to_be_visible()
                expect(vault.get_by_text("smoke-secret", exact=True)).to_have_count(0)
                checks.append("copy works; hiding clears password/plaintext; another window restores the same sticky")

                vault.get_by_label("保险箱主密码").fill("smoke-master")
                vault.get_by_role("button", name="解锁", exact=True).click()
                expect(vault.get_by_text("smoke-secret", exact=True)).to_be_visible()
                control("minimize", "vault")
                expect(vault.get_by_text("smoke-secret", exact=True)).to_have_count(0)
                tasks.evaluate("window.sherlly.showSticky('vault')")
                expect(vault.get_by_role("button", name="解锁", exact=True)).to_be_visible()
                expect(vault.get_by_text("smoke-secret", exact=True)).to_have_count(0)
                checks.append("minimizing clears the vault's local unlock state")

                vault.evaluate("""() => {
                  window.__originalDecrypt = crypto.subtle.decrypt.bind(crypto.subtle);
                  window.__decryptGate = new Promise(resolve => { window.__releaseDecrypt = resolve; });
                  crypto.subtle.decrypt = async (...args) => {
                    const result = await window.__originalDecrypt(...args);
                    window.__decryptReached = true;
                    await window.__decryptGate;
                    return result;
                  };
                }""")
                vault.get_by_label("保险箱主密码").fill("smoke-master")
                vault.get_by_role("button", name="解锁", exact=True).click()
                vault.wait_for_function("window.__decryptReached === true")
                vault.get_by_role("button", name="隐藏便签", exact=True).click()
                tasks.evaluate("window.sherlly.showSticky('vault')")
                vault.evaluate("() => { window.__releaseDecrypt(); crypto.subtle.decrypt = window.__originalDecrypt; }")
                expect(vault.get_by_role("button", name="解锁", exact=True)).to_be_visible()
                expect(vault.get_by_text("smoke-secret", exact=True)).to_have_count(0)
                checks.append("an in-flight decryption cannot reveal plaintext after the sticky was hidden")

                vault.get_by_label("保险箱主密码").fill("smoke-master")
                vault.get_by_role("button", name="解锁", exact=True).click()
                expect(vault.get_by_text("smoke-secret", exact=True)).to_be_visible()
                old_scope = tasks.evaluate("window.sherlly.getStickyState()")["snapshot"]["scope"]
                owner.goto("about:blank", wait_until="load")
                expect(vault.get_by_role("heading", name="Smoke 安全速记", exact=True)).to_have_count(0)
                expect(vault.get_by_text("smoke-secret", exact=True)).to_have_count(0)
                result = tasks.evaluate("scope => window.sherlly.stickyCommand(scope, {type:'add-task', id:'task_stale', title:'stale'})", old_scope)
                assert not result["ok"]
                checks.append("owner navigation invalidates cached records and secrets and rejects stale commands")
                owner.goto(args.url, wait_until="networkidle")
                expect(vault.get_by_role("button", name="解锁", exact=True)).to_be_visible()
                expect(vault.get_by_text("smoke-secret", exact=True)).to_have_count(0)
                checks.append("owner reconnection starts a new session without restoring unlocked secrets")

                tasks.get_by_role("button", name="取消置顶", exact=True).click()
                expect(tasks.get_by_role("button", name="置顶便签", exact=True)).to_be_visible()
                states = {item["kind"]: item for item in control("close", "main")}
                assert not states["main"]["visible"]
                assert states["tasks"]["visible"] and states["vault"]["visible"]
                assert not states["tasks"]["pinned"] and states["vault"]["pinned"]
                saved = json.loads((user_data / "sherlly-sticky-windows.json").read_text(encoding="utf-8"))
                assert saved["tasks"]["width"] == 300 and not saved["tasks"]["alwaysOnTop"]
                stored = owner.evaluate("window.sherlly.loadData()")
                assert "smoke-secret" not in json.dumps(stored["logs"])
                assert "smoke-master" not in json.dumps(stored)
                assert not errors, errors
                checks.append("independent pin states, persisted window bounds, closing owner only hides it; no renderer errors")
                control("quit")
                process.wait(timeout=15)
                process = None
                browser.close()
                pages = {}
                errors = []
                process, endpoint = launch(log)
                browser = playwright.chromium.connect_over_cdp(endpoint)
                wait_for(find_pages)
                for page in pages.values():
                    page.wait_for_load_state("networkidle")
                states = {item["kind"]: item for item in control("list")}
                assert states["tasks"]["bounds"]["width"] == 300
                assert states["tasks"]["bounds"]["height"] == 320
                assert not states["tasks"]["pinned"] and states["vault"]["pinned"]
                expect(pages["vault"].get_by_role("button", name="解锁", exact=True)).to_be_visible()
                expect(pages["tasks"].get_by_text("Smoke 看一下双便签的小尺寸布局和长标题换行是否正常", exact=True)).to_be_visible()
                assert not errors, errors
                checks.append("restart restores bounds, pin states and saved tasks without restoring plaintext")
                control("quit")
                process.wait(timeout=15)
                process = None
                browser.close()
                print("PASS: " + str(len(checks)) + " Electron smoke scenarios")
                for check in checks:
                    print("  - " + check)
                if screenshots:
                    print("Screenshots: " + str(screenshots))
            except Exception:
                log.flush()
                print((directory / "electron.log").read_text(encoding="utf-8", errors="replace")[-8000:])
                raise
            finally:
                if process and process.poll() is None:
                    try:
                        control("quit")
                        process.wait(timeout=10)
                    except Exception:
                        if os.name == "nt":
                            subprocess.run(["taskkill", "/PID", str(process.pid), "/T", "/F"], capture_output=True)
                        else:
                            process.terminate()
                        process.wait(timeout=10)


if __name__ == "__main__":
    main()
