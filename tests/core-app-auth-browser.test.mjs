import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { chromium } from "playwright";

const APP_ID = "audio-mixer";
const INPUT_ID = "audio-file";
const VALID_SOURCE = "songnmfy";
const SEND_TARGET = "audionmix";
const EXPECT_SEND = true;
const PARENT_ORIGIN = "https://feat-songnmfy-core-session-c.songnmfy-production.pages.dev";
const MIXER_ORIGIN = "https://songnmfy-audio-mixer-preview.pages.dev";
const AUDIONMIX_ORIGIN = "https://songnmfy-audionmix-preview.pages.dev";
const CHILD_ORIGIN = APP_ID === "audio-mixer" ? MIXER_ORIGIN : AUDIONMIX_ORIGIN;
const PROJECT_CONTEXT = {"schema":"songnmfy-studio-project-context-v1","projectId":"SNF-20261209-ABCDEF12","proofId":"SNF-20261209-ABCDEF12","trackId":"fixture-track-123"};
const WORKER_ORIGIN = "https://songnmfy-core-auth-preview-songnmfy-backend.ocak-fn22.workers.dev";
const authSource = fs.readFileSync(new URL("../core-app-auth.js", import.meta.url), "utf8");
assert.match(authSource, /pendingUnlockMember/);
assert.match(authSource, /documentReady = document\.readyState !== "loading"/);
assert.match(authSource, /document\.addEventListener\("DOMContentLoaded"/);
const handoffStart = authSource.indexOf("function acceptHandoff(data) {");
const handoffEnd = authSource.indexOf("\n  window.SONGNMFYStudioHandoff", handoffStart);
const handoffSource = authSource.slice(handoffStart, handoffEnd);
assert.ok(handoffSource.indexOf('recordProcessEvent("handoff_imported"') < handoffSource.indexOf('input.dispatchEvent(new Event("change"'),
  "handoff_imported must be recorded before the child change handler can emit queue_added");
const appHtml = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("real CORE child auth client: SSO, authorized file import, send policy, and logout", async () => {
  const authBridgeIndex = appHtml.indexOf('<script src="./core-app-auth.js"></script>');
  const firstEngineIndex = appHtml.indexOf("async function initAudio(");
  assert.ok(authBridgeIndex > appHtml.indexOf("<body") && firstEngineIndex > authBridgeIndex,
    "the SSO bridge must start before the large child engine scripts");
  assert.ok(appHtml.includes("window.SONGNMFYFirebaseReady"),
    "Firebase must load only for standalone mode, not block embedded SSO");
  assert.equal(appHtml.includes('<script src="https://www.gstatic.com/firebasejs/13.4.0/firebase-app-compat.js"></script>'), false,
    "embedded pages must not synchronously load the Firebase app SDK");
  assert.equal(appHtml.includes('<script src="https://www.gstatic.com/firebasejs/13.4.0/firebase-auth-compat.js"></script>'), false,
    "embedded pages must not synchronously load the Firebase auth SDK");
  assert.ok(appHtml.includes("handleFiles(this.files)"), "AUDIO MIXER file input must keep using its existing queue handler");
  assert.ok(appHtml.includes("audioQueue.push({ file, status: 'queued', projectContext });"), "AUDIO MIXER must append imported files with their Project ID to its existing audio queue");
  assert.ok(appHtml.includes('recordEvent?.("mastering_completed", job.projectContext'), "AUDIO MIXER must record the completed mastering step");
  const masteringExportIndex = appHtml.indexOf("await saveExportedBlob(blob, outputName, directoryHandle);");
  const masteringEventIndex = appHtml.indexOf('recordEvent?.("mastering_completed", job.projectContext', masteringExportIndex);
  const handoffTypeIndex = appHtml.indexOf("const handoffType = blob.type ||", masteringExportIndex);
  const handoffGateIndex = appHtml.indexOf("if (window.parent !== window", masteringExportIndex);
  assert.ok(masteringExportIndex >= 0 && handoffTypeIndex > masteringExportIndex &&
    handoffTypeIndex < masteringEventIndex && masteringEventIndex < handoffGateIndex,
    "mastering_completed must be recorded after the output is saved and before the next-stage handoff is requested");
  assert.match(appHtml.slice(masteringEventIndex, masteringEventIndex + 700),
    /mimeType:\s*handoffType/,
    "the mastering_completed event must use the output MIME type declared in the export job scope");
  const browser = await chromium.launch({ headless: true });
  let logoutRequests = 0;
  let sessionRequests = 0;
  let meRequests = 0;
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    let dialogCount = 0;
    page.on("dialog", dialog => { dialogCount++; console.log("[browser:dialog] " + dialog.message()); void dialog.accept(); });
    page.on("console", message => console.log("[browser:" + message.type() + "] " + message.text()));
    page.on("pageerror", error => console.log("[browser:pageerror] " + error.message));

    const parentHtml = '<!doctype html><html><head><meta charset="utf-8"><title>SSO parent fixture</title>' +
      '<script>' +
      'const PARENT_ORIGIN=' + JSON.stringify(PARENT_ORIGIN) + ';' +
      'const CHILD_ORIGIN=' + JSON.stringify(CHILD_ORIGIN) + ';' +
      'const APP_ID=' + JSON.stringify(APP_ID) + ';' +
      'function child(){return document.getElementById("child").contentWindow;}' +
      'window.addEventListener("message",event=>{document.body.dataset.lastMessage=(event.data||{}).type||"";document.body.dataset.lastOrigin=event.origin;' +
        'if(event.origin!==CHILD_ORIGIN||event.source!==child())return;' +
        'const data=event.data||{};' +
        'if(data.type==="SONGNMFY_SSO_READY"&&data.appId===APP_ID){' +
          'setTimeout(()=>child().postMessage({type:"SONGNMFY_SSO_TOKEN",appId:APP_ID,firebaseIdToken:"firebase-id-token-".repeat(12)},CHILD_ORIGIN),350);}' +
        'if(data.type==="SONGNMFY_APP_SESSION_READY"&&data.appId===APP_ID){' +
          'document.body.dataset.session="ready";' +
          'const bad=new File(["bad"],"unauthorized.wav",{type:"audio/wav"});' +
          'child().postMessage({type:"SONGNMFY_FILE_HANDOFF_RECEIVE",appId:APP_ID,sourceAppId:"unauthorized-app",files:[bad]},CHILD_ORIGIN);' +
          'const good=new File(["good"],"parent-import.wav",{type:"audio/wav"});' +
          'child().postMessage({type:"SONGNMFY_FILE_HANDOFF_RECEIVE",appId:APP_ID,sourceAppId:' + JSON.stringify(VALID_SOURCE) + ',projectContext:' + JSON.stringify(PROJECT_CONTEXT) + ',files:[good]},CHILD_ORIGIN);}' +
        'if(data.type==="SONGNMFY_FILE_HANDOFF_SEND"&&data.appId===APP_ID){document.body.dataset.childSent=data.targetAppId;document.body.dataset.childProjectId=data.projectContext?.projectId||"";}' +
        'if(data.type==="SONGNMFY_STUDIO_PROCESS_EVENT"&&data.appId===APP_ID){document.body.dataset.studioEvent=data.eventType||"";document.body.dataset.studioProjectId=data.projectContext?.projectId||"";}' +
        'if(data.type==="SONGNMFY_APP_SESSION_LOGGED_OUT"&&data.appId===APP_ID){document.body.dataset.loggedOut="true";}' +
      '});</script></head><body><iframe id="child" src="' + CHILD_ORIGIN + '/"></iframe></body></html>';

    const childHtml = '<!doctype html><html><head><meta charset="utf-8"><title>' + APP_ID + '</title></head><body>' +
      '<input id="' + INPUT_ID + '" type="file" multiple>' +
      '<script>' +
      'window.SONGNMFY_CORE_APP_AUTH={' +
        'appId:' + JSON.stringify(APP_ID) + ',' +
        'workerUrl:' + JSON.stringify(WORKER_ORIGIN) + ',' +
        'expectedOrigin:' + JSON.stringify(CHILD_ORIGIN) + ',' +
        'firebase:{apiKey:"test-only",authDomain:"test.invalid",projectId:"test-only"}};' +
      'document.getElementById(' + JSON.stringify(INPUT_ID) + ').addEventListener("change",event=>{' +
        'document.body.dataset.imported=Array.from(event.target.files).map(file=>file.name).join(",");' +
        'const context=window.SONGNMFYStudioHandoff?.getCurrentImportContext?.();document.body.dataset.importProjectId=context?.projectId||"";' +
      '});' +
      '</script><script>' + authSource +
      '</script><script>window.addEventListener("message",event=>{document.body.dataset.lastParentMessage=(event.data||{}).type||"";document.body.dataset.lastParentOrigin=event.origin;document.body.dataset.lastParentSource=event.source===window.parent?"parent":"other";});</script></body></html>';

    await page.route(PARENT_ORIGIN + "/**", route => route.fulfill({
      status: 200, contentType: "text/html", body: parentHtml
    }));
    await page.route(CHILD_ORIGIN + "/**", route => route.fulfill({
      status: 200, contentType: "text/html", body: childHtml
    }));
    await page.route(WORKER_ORIGIN + "/**", async route => {
      const request = route.request();
      const corsHeaders = {
        "access-control-allow-origin": CHILD_ORIGIN,
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "Authorization, Content-Type"
      };
      if (request.method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: corsHeaders });
        return;
      }
      const pathname = new URL(request.url()).pathname;
      if (pathname.endsWith("/auth/session")) {
        sessionRequests++;
        await route.fulfill({
          status: 200, contentType: "application/json", headers: corsHeaders,
          body: JSON.stringify({
            appId: APP_ID,
            sessionToken: "test-app-session-token-".repeat(3),
            member: { uid: "fixture-member", email: "member@example.test", displayName: "Fixture Member", role: "member", status: "active" }
          })
        });
      } else if (pathname.endsWith("/me")) {
        meRequests++;
        await route.fulfill({
          status: 404, contentType: "application/json", headers: corsHeaders,
          body: JSON.stringify({ error: "UNNECESSARY_SECOND_ME_REQUEST" })
        });
      } else if (pathname.endsWith("/auth/logout")) {
        logoutRequests++;
        await route.fulfill({
          status: 200, contentType: "application/json", headers: corsHeaders,
          body: JSON.stringify({ ok: true })
        });
      } else {
        await route.fulfill({ status: 404, headers: corsHeaders, body: "{}" });
      }
    });

    await page.goto(PARENT_ORIGIN + "/", { waitUntil: "domcontentloaded" });
    const childFrame = await page.waitForEvent("framenavigated", frame => frame.url().startsWith(CHILD_ORIGIN));
    await childFrame.waitForFunction(() =>
      document.querySelector("#core-app-auth-title")?.textContent === "Menghubungkan ke SONGNMFY" &&
      document.querySelector("#core-app-auth-form")?.hidden === true
    );
    assert.equal(await childFrame.locator("#core-app-auth-root").isHidden(), false,
      "embedded app should show a connection state, not a second login panel");
    assert.equal(await childFrame.locator("#core-app-auth-form").isHidden(), true,
      "embedded SSO must not flash the standalone login form while waiting for the parent token");
    assert.equal(await childFrame.evaluate(() => typeof window.firebase), "undefined",
      "embedded child should not load or depend on its own Firebase SDK");
    await childFrame.waitForFunction(() => window.SONGNMFYCoreAppSession?.isAuthenticated() === true, null, { timeout: 10000 }).catch(async error => {
      const childState = await childFrame.evaluate(() => ({
        title: document.querySelector("#core-app-auth-title")?.textContent || "",
        message: document.querySelector("#core-app-auth-message")?.textContent || "",
        hidden: document.getElementById("core-app-auth-root")?.hidden,
        authenticated: window.SONGNMFYCoreAppSession?.isAuthenticated() === true,
        origin: location.origin,
        lastParentMessage: document.body.dataset.lastParentMessage || "",
        lastParentOrigin: document.body.dataset.lastParentOrigin || "",
        lastParentSource: document.body.dataset.lastParentSource || ""
      }));
      const parentState = await page.evaluate(() => ({
        lastMessage: document.body.dataset.lastMessage || "",
        lastOrigin: document.body.dataset.lastOrigin || "",
        session: document.body.dataset.session || ""
      }));
      throw new Error("Child SSO did not complete: " + JSON.stringify({ childState, parentState, cause: error.message, dialogCount }));
    });
    await childFrame.waitForFunction(() => document.body.dataset.imported === "parent-import.wav");
    assert.equal(await childFrame.locator("#" + INPUT_ID).evaluate(input => input.files.length), 1,
      "authorized handoff should populate the real child auth client's configured file input");
    assert.equal(await childFrame.locator("body").getAttribute("data-imported"), "parent-import.wav",
      "receiver should dispatch the input change event");
    assert.equal(await childFrame.locator("body").getAttribute("data-import-project-id"), PROJECT_CONTEXT.projectId,
      "the import handler must see the Project ID synchronously during the file input event");
    await page.waitForFunction(() => document.body.dataset.studioEvent === "handoff_imported");
    assert.equal(await page.locator("body").getAttribute("data-studio-project-id"), PROJECT_CONTEXT.projectId,
      "the child must report the accepted import as a process event to the trusted parent");
    assert.equal(await childFrame.evaluate(() => window.SONGNMFYCoreAppSession.isAuthenticated()), true,
      "child CORE app session should activate from the verified /auth/session response");
    assert.equal(sessionRequests, 1, "the child should exchange one parent Firebase token for exactly one app session");
    assert.equal(meRequests, 0, "the child must not make a second sequential /me request after session issuance");

    const childSendResult = await childFrame.evaluate(({ target }) => {
      const file = new File(["child output"], "child-output.wav", { type: "audio/wav" });
      return window.SONGNMFYStudioHandoff.sendFiles(target, [file], {"schema":"songnmfy-studio-project-context-v1","projectId":"SNF-20261209-ABCDEF12","proofId":"SNF-20261209-ABCDEF12","trackId":"fixture-track-123"});
    }, { target: SEND_TARGET });
    assert.equal(childSendResult, EXPECT_SEND, "child send policy should match its configured app role");
    if (EXPECT_SEND) {
      await page.waitForFunction(expected => document.body.dataset.childSent === expected, SEND_TARGET);
      assert.equal(await page.locator("body").getAttribute("data-child-project-id"), PROJECT_CONTEXT.projectId,
        "AUDIO MIXER must preserve Project ID when handing mastered audio to AUDIONMIX");
    } else {
      assert.equal(await page.locator("body").getAttribute("data-child-sent"), null,
        "AUDIONMIX must not send files onward");
    }

    await page.evaluate(({ appId, origin }) => {
      document.getElementById("child").contentWindow.postMessage(
        { type: "SONGNMFY_SSO_LOGOUT", appId }, origin
      );
    }, { appId: APP_ID, origin: CHILD_ORIGIN });
    await page.waitForFunction(() => document.body.dataset.loggedOut === "true");
    assert.equal(logoutRequests, 1, "logout should revoke the in-memory CORE app session");
    await context.close();
  } finally {
    await browser.close();
  }
});
