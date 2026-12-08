const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const html = fs.readFileSync("index.html", "utf8");
const appIdMatch = html.match(/appId:\s*"([^"]+)"/);
const originMatch = html.match(/expectedOrigin:\s*"([^"]+)"/);
const workerMatch = html.match(/workerUrl:\s*"([^"]+)"/);
assert.ok(appIdMatch && originMatch && workerMatch, "Preview app auth config must exist");
const appId = appIdMatch[1];
const expectedOrigin = originMatch[1];
const workerUrl = workerMatch[1];
assert.ok(["audio-mixer", "audionmix"].includes(appId), "Fixed application audience must be known");

class FakeElement {
  constructor(id = "") {
    this.id = id;
    this.hidden = false;
    this.disabled = false;
    this.value = "";
    this.textContent = "";
    this.dataset = {};
    this.listeners = new Map();
    this.attributes = {};
    this.isConnected = true;
    this.removed = false;
  }
  addEventListener(type, callback) {
    const list = this.listeners.get(type) || [];
    list.push(callback);
    this.listeners.set(type, list);
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  remove() { this.removed = true; this.isConnected = false; }
  async fire(type, event = {}) {
    const list = this.listeners.get(type) || [];
    for (const callback of list) await callback({
      preventDefault() {},
      ...event,
    });
  }
}

function makeHarness(options = {}) {
  const elements = new Map();
  const bodyChildren = [];
  const emitted = [];
  const calls = [];
  const root = new FakeElement("core-app-auth-root");
  root.querySelector = (selector) => {
    if (!elements.has(selector)) elements.set(selector, new FakeElement(selector));
    return elements.get(selector);
  };
  const documentElementClasses = new Set();
  const document = {
    documentElement: {
      classList: {
        add: (...names) => names.forEach(name => documentElementClasses.add(name)),
        remove: (...names) => names.forEach(name => documentElementClasses.delete(name)),
        contains: name => documentElementClasses.has(name),
      },
    },
    body: {
      firstChild: null,
      insertBefore(element) { bodyChildren.unshift(element); },
      appendChild(element) { bodyChildren.push(element); element.isConnected = true; },
    },
    createElement(tag) { return tag === "section" ? root : new FakeElement(tag); },
  };

  const user = {
    uid: "preview-test-user",
    async getIdToken() { return "synthetic-firebase-id-token"; },
  };
  let authListener = null;
  const auth = {
    currentUser: null,
    onAuthStateChanged(callback) {
      authListener = callback;
      callback(null);
      return () => {};
    },
    setPersistence: async () => {},
    async signInWithEmailAndPassword(email, password) {
      if (options.signInError) throw { code: options.signInError };
      this.currentUser = user;
      return { user };
    },
    async signOut() {
      this.currentUser = null;
      if (authListener) authListener(null);
    },
  };
  const authFactory = () => auth;
  authFactory.Auth = { Persistence: { LOCAL: "local" } };
  const firebase = {
    apps: [],
    initializeApp(config) { this.apps.push({ options: config }); },
    auth: authFactory,
  };
  let pending = Boolean(options.pending);
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || "GET", headers: init.headers });
    const path = new URL(String(url)).pathname;
    if (path.endsWith("/auth/session") && init.method === "POST") {
      if (pending) return { ok: false, status: 202, json: async () => ({ state: "pending" }) };
      return { ok: true, status: 200, json: async () => ({
        appId,
        sessionToken: "synthetic-core-app-session-token-123456789",
      }) };
    }
    if (path.endsWith("/me")) {
      return { ok: true, status: 200, json: async () => ({
        appId,
        member: { status: "active", role: "member" },
      }) };
    }
    if (path.endsWith("/auth/logout") && init.method === "POST") {
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
    throw new Error("Unexpected test request: " + init.method + " " + url);
  };
  const window = {
    firebase,
    SONGNMFY_CORE_APP_AUTH: {
      appId,
      workerUrl,
      expectedOrigin: options.wrongOrigin ? "https://wrong-origin.example" : expectedOrigin,
      firebase: {
        apiKey: "public-test-api-key",
        authDomain: "songnmfy-production.firebaseapp.com",
        projectId: "songnmfy-production",
      },
    },
    location: { origin: expectedOrigin },
    dispatchEvent(event) { emitted.push(event); },
  };
  class CustomEvent {
    constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
  }

  const context = {
    window, document, firebase, fetch, Headers, URL, CustomEvent, console,
    Promise, Set, Map, Object, String, Boolean, Error, JSON,
  };
  vm.runInNewContext(fs.readFileSync("core-app-auth.js", "utf8"), context, {
    filename: "core-app-auth.js",
  });
  return { root, elements, bodyChildren, emitted, calls, auth, user, window, context, documentElementClasses, setPending: value => { pending = value; } };
}

async function testActiveLoginAndLogout() {
  const h = makeHarness();
  assert.equal(h.root.hidden, false, "Unauthenticated app must remain locked");
  const email = h.root.querySelector("#core-app-auth-email");
  const password = h.root.querySelector("#core-app-auth-password");
  email.value = "preview@example.invalid";
  password.value = "not-a-real-password";
  await h.root.querySelector("#core-app-auth-form").fire("submit");
  assert.equal(h.root.hidden, true, "Active CORE member should unlock Preview");
  assert.equal(h.documentElementClasses.has("core-app-auth-locked"), false);
  assert.ok(h.emitted.some(event => event.type === "SONGNMFY:app-session-ready"), "Successful app session must emit ready event");
  assert.ok(h.calls.some(call => call.url.endsWith("/v2/apps/" + appId + "/auth/session")), "Correct app-scoped session route must be called");
  assert.ok(h.calls.some(call => call.url.endsWith("/v2/apps/" + appId + "/me")), "CORE /me must be checked before unlocking");

  await assert.rejects(
    h.window.SONGNMFYCoreAppSession.request("/v2/apps/not-this-app/me"),
    /CORE_ROUTE_APP_MISMATCH/,
    "A browser client must reject a different app audience locally"
  );
  const signout = h.bodyChildren.find(node => node.id === "button" && node.className === "core-app-auth-signout");
  assert.ok(signout, "Unlocked application must show a logout control");
  await signout.fire("click");
  assert.ok(h.calls.some(call => call.url.endsWith("/v2/apps/" + appId + "/auth/logout")), "Logout must revoke the CORE app session");
  assert.equal(h.root.hidden, false, "Logout must return the app to its locked login screen");
}

async function testPendingMember() {
  const h = makeHarness({ pending: true });
  h.root.querySelector("#core-app-auth-email").value = "pending@example.invalid";
  h.root.querySelector("#core-app-auth-password").value = "not-a-real-password";
  await h.root.querySelector("#core-app-auth-form").fire("submit");
  assert.equal(h.root.hidden, false, "Pending member must not unlock the app");
  assert.equal(h.root.querySelector("#core-app-auth-form").hidden, true, "Pending member must not keep the login form open");
  assert.equal(h.root.querySelector("#core-app-auth-pending-actions").hidden, false, "Pending state must expose retry/exit actions");
  assert.equal(h.window.SONGNMFYCoreAppSession.isAuthenticated(), false, "Pending member must not receive a CORE app token");
}

function testWrongOriginFailsClosed() {
  const h = makeHarness({ wrongOrigin: true });
  assert.equal(h.root.hidden, false, "Origin mismatch must keep the page locked");
  assert.equal(h.root.querySelector("#core-app-auth-title").textContent, "Akses belum tersedia");
  assert.equal(h.calls.length, 0, "Origin mismatch must not call the Worker");
}

async function testFirebaseDomainErrorIsActionable() {
  const h = makeHarness({ signInError: "auth/unauthorized-domain" });
  h.root.querySelector("#core-app-auth-email").value = "test@example.invalid";
  h.root.querySelector("#core-app-auth-password").value = "not-a-real-password";
  await h.root.querySelector("#core-app-auth-form").fire("submit");
  assert.match(
    h.root.querySelector("#core-app-auth-message").textContent,
    /Authorized domains Firebase/,
    "Firebase unauthorized-domain error must clearly explain the required configuration"
  );
}

(async () => {
  await testActiveLoginAndLogout();
  await testPendingMember();
  testWrongOriginFailsClosed();
  await testFirebaseDomainErrorIsActionable();
  console.log("PASS: active login, CORE /me, app-audience guard, logout/revocation, pending lock, origin fail-closed, and Firebase domain error.");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
