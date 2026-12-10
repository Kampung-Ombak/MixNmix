(() => {
  "use strict";

  const config = window.SONGNMFY_CORE_APP_AUTH || {};
  const appId = String(config.appId || "");
  const workerUrl = String(config.workerUrl || "").replace(/\/+$/, "");
  const expectedOrigin = String(config.expectedOrigin || "");
  const allowedApps = new Set(["audio-mixer", "audionmix"]);

  const root = document.createElement("section");
  root.id = "core-app-auth-root";
  root.className = "core-app-auth-root";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-labelledby", "core-app-auth-title");
  root.innerHTML =
    '<div class="core-app-auth-card">' +
      '<div class="core-app-auth-brand">SONGNMFY SECURE ACCESS</div>' +
      '<h1 id="core-app-auth-title">Masuk aplikasi</h1>' +
      '<p class="core-app-auth-intro">Gunakan akun SONGNMFY yang sudah terdaftar dan disetujui administrator.</p>' +
      '<div id="core-app-auth-message" class="core-app-auth-message" role="status" aria-live="polite"></div>' +
      '<form id="core-app-auth-form" autocomplete="on">' +
        '<label class="core-app-auth-field"><span>Email</span><input id="core-app-auth-email" type="email" autocomplete="username" required maxlength="254"></label>' +
        '<label class="core-app-auth-field"><span>Password</span><input id="core-app-auth-password" type="password" autocomplete="current-password" required minlength="6" maxlength="128"></label>' +
        '<button id="core-app-auth-submit" class="core-app-auth-primary" type="submit">Masuk</button>' +
      '</form>' +
      '<div id="core-app-auth-pending-actions" class="core-app-auth-actions" hidden>' +
        '<button id="core-app-auth-retry" class="core-app-auth-secondary" type="button">Periksa persetujuan lagi</button>' +
        '<button id="core-app-auth-logout" class="core-app-auth-secondary" type="button">Keluar akun</button>' +
      '</div>' +
      '<div id="core-app-auth-login-actions" class="core-app-auth-actions" hidden>' +
        '<button id="core-app-auth-back" class="core-app-auth-secondary" type="button">Kembali ke login</button>' +
        '<button id="core-app-auth-logout-error" class="core-app-auth-secondary" type="button">Keluar akun</button>' +
      '</div>' +
      '<p class="core-app-auth-footnote">Sesi aplikasi diverifikasi oleh SONGNMFY CORE. Token sesi hanya disimpan sementara di memori browser.</p>' +
    '</div>';

  document.body.insertBefore(root, document.body.firstChild);

  const $ = (selector) => root.querySelector(selector);
  const message = (value, kind) => {
    const box = $("#core-app-auth-message");
    box.textContent = String(value || "");
    box.dataset.kind = kind || "";
    box.hidden = !value;
  };
  const showLogin = (text, kind) => {
    root.hidden = false;
    $("#core-app-auth-title").textContent = "Masuk aplikasi";
    $("#core-app-auth-form").hidden = false;
    $("#core-app-auth-pending-actions").hidden = true;
    $("#core-app-auth-login-actions").hidden = true;
    $("#core-app-auth-submit").disabled = false;
    message(text || "", kind || "");
    document.documentElement.classList.add("core-app-auth-locked");
  };
  const showPending = (text) => {
    root.hidden = false;
    $("#core-app-auth-title").textContent = "Menunggu persetujuan";
    $("#core-app-auth-form").hidden = true;
    $("#core-app-auth-pending-actions").hidden = false;
    $("#core-app-auth-login-actions").hidden = true;
    message(text || "Akun Anda belum disetujui administrator.", "pending");
    document.documentElement.classList.add("core-app-auth-locked");
  };
  const showFailure = (text) => {
    root.hidden = false;
    $("#core-app-auth-title").textContent = "Akses belum tersedia";
    $("#core-app-auth-form").hidden = true;
    $("#core-app-auth-pending-actions").hidden = true;
    $("#core-app-auth-login-actions").hidden = false;
    message(text || "Akses aplikasi belum dapat diverifikasi.", "error");
    document.documentElement.classList.add("core-app-auth-locked");
  };
  const showConnecting = () => {
    root.hidden = false;
    root.setAttribute("role", "status");
    root.removeAttribute("aria-modal");
    $("#core-app-auth-title").textContent = "Menghubungkan ke SONGNMFY";
    $(".core-app-auth-intro").textContent = "Menyiapkan sesi bersama. Anda tidak perlu login ulang.";
    $("#core-app-auth-form").hidden = true;
    $("#core-app-auth-pending-actions").hidden = true;
    $("#core-app-auth-login-actions").hidden = true;
    message("Menghubungkan aplikasi…", "loading");
    document.documentElement.classList.add("core-app-auth-locked");
  };

  let firebaseAuth = null;
  let appSessionToken = "";
  let activeMember = null;
  let currentUid = "";
  let busy = false;
  let documentReady = document.readyState !== "loading";
  let pendingUnlockMember = null;

  document.addEventListener("DOMContentLoaded", () => {
    documentReady = true;
    if (pendingUnlockMember) {
      const member = pendingUnlockMember;
      pendingUnlockMember = null;
      unlock(member);
    }
  }, { once: true });

  function unlock(member) {
    if (!documentReady) {
      pendingUnlockMember = member || null;
      return;
    }
    activeMember = member || null;
    root.hidden = true;
    document.documentElement.classList.remove("core-app-auth-loading", "core-app-auth-locked");
    window.dispatchEvent(new CustomEvent("SONGNMFY:app-session-ready", {
      detail: { appId, member: activeMember }
    }));
    if (window.parent !== window) {
      window.parent.postMessage({ type: "SONGNMFY_APP_SESSION_READY", appId }, SONGNMFY_PARENT_ORIGIN);
    }
  }

  function readableError(code) {
    const messages = {
      REGISTRATION_NOT_OPEN: "Akun Firebase ini belum terdaftar sebagai anggota aplikasi. Hubungi administrator SONGNMFY untuk pendaftaran dan persetujuan.",
      VERIFIED_IDENTITY_REQUIRED: "Identitas akun belum dapat diverifikasi oleh SONGNMFY.",
      EMAIL_NOT_VERIFIED: "Akun menunggu pemeriksaan email dan persetujuan administrator.",
      MEMBER_PENDING: "Pendaftaran diterima. Akun Anda sedang menunggu persetujuan administrator.",
      MEMBER_REJECTED: "Akses akun ditolak administrator. Hubungi administrator SONGNMFY.",
      MEMBER_SUSPENDED: "Akses akun sedang ditangguhkan. Hubungi administrator SONGNMFY.",
      MEMBER_REVOKED: "Akses akun telah dicabut. Hubungi administrator SONGNMFY.",
      ORIGIN_NOT_ALLOWED: "Alamat Preview aplikasi belum diizinkan oleh Worker. Akses tetap dikunci.",
      APP_SESSIONS_DISABLED: "Layanan sesi aplikasi belum diaktifkan pada Worker Preview.",
      TOKEN_VERIFICATION_FAILED: "Firebase tidak dapat memverifikasi akun. Keluar lalu masuk kembali."
    };
    return messages[code] || ("Login gagal: " + String(code || "KESALAHAN_TIDAK_DIKETAHUI"));
  }

  function workerRequest(path, options) {
    if (!path.startsWith("/v2/apps/" + appId + "/")) {
      return Promise.reject(new Error("CORE_ROUTE_APP_MISMATCH"));
    }
    const headers = new Headers((options && options.headers) || {});
    if (appSessionToken) headers.set("Authorization", "Bearer " + appSessionToken);
    return fetch(workerUrl + path, Object.assign({}, options || {}, {
      headers,
      cache: "no-store",
      credentials: "omit",
      redirect: "error"
    }));
  }

  async function exchangeAppSession(firebaseIdToken) {
    if (typeof firebaseIdToken !== "string" || firebaseIdToken.length < 100 || firebaseIdToken.length > 10000) {
      throw new Error("FIREBASE_ID_TOKEN_REQUIRED");
    }
    const sessionResponse = await fetch(workerUrl + "/v2/apps/" + appId + "/auth/session", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + firebaseIdToken,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ deviceLabel: appId + " Preview Browser" }),
      cache: "no-store",
      credentials: "omit",
      redirect: "error"
    });
    const sessionData = await sessionResponse.json().catch(() => ({}));

    if (sessionResponse.status === 202 || sessionData.state === "pending") {
      appSessionToken = "";
      showPending(sessionData.message || "Akun Anda sedang menunggu persetujuan administrator.");
      return false;
    }
    if (!sessionResponse.ok) {
      const code = String(sessionData.error || ("HTTP_" + sessionResponse.status));
      if (code === "MEMBER_PENDING") {
        showPending(readableError(code));
        return false;
      }
      throw new Error(code);
    }
    if (sessionData.appId !== appId ||
        typeof sessionData.sessionToken !== "string" ||
        sessionData.sessionToken.length < 32 ||
        sessionData.sessionToken.length > 200) {
      throw new Error("CORE_SESSION_RESPONSE_INVALID");
    }

    const candidateToken = sessionData.sessionToken;
    const member = sessionData.member;
    // CORE has already verified Firebase, loaded the authoritative D1 member,
    // enforced active status, and created this app-scoped session before returning 200.
    // Reuse that verified member payload instead of making a second sequential /me request.
    if (!member || typeof member.uid !== "string" || member.uid.length < 1 ||
        member.uid.length > 128 || member.status !== "active") {
      throw new Error("CORE_SESSION_MEMBER_INVALID");
    }

    appSessionToken = candidateToken;
    unlock(member);
    return true;
  }

  async function activate(user, force) {
    if (!user || busy) return;
    if (!force && currentUid === user.uid && appSessionToken) return;
    busy = true;
    currentUid = user.uid;
    try {
      showLogin("Memeriksa akun dan persetujuan SONGNMFY...", "loading");
      await exchangeAppSession(await user.getIdToken());
    } catch (error) {
      appSessionToken = "";
      showFailure(readableError(error && error.message));
    } finally {
      busy = false;
    }
  }

  async function logout() {
    const token = appSessionToken;
    appSessionToken = "";
    activeMember = null;
    pendingUnlockMember = null;
    if (token) {
      try {
        await fetch(workerUrl + "/v2/apps/" + appId + "/auth/logout", {
          method: "POST",
          headers: { "Authorization": "Bearer " + token },
          cache: "no-store",
          credentials: "omit",
          redirect: "error"
        });
      } catch (_) {}
    }
    try {
      if (firebaseAuth && firebaseAuth.currentUser) await firebaseAuth.signOut();
    } catch (_) {}
    currentUid = "";
    if (embeddedInSongnmfy) showConnecting();
    else showLogin("Anda sudah keluar dari aplikasi.", "good");
  }

  async function init() {
    const validConfig = allowedApps.has(appId) &&
      workerUrl.startsWith("https://") &&
      expectedOrigin === window.location.origin;

    if (!validConfig) {
      showFailure("Konfigurasi aplikasi atau alamat Preview tidak cocok. Halaman tetap dikunci.");
      return;
    }
    // Embedded SSO receives the Firebase ID token from the trusted SONGNMFY parent;
    // loading a second Firebase SDK/auth instance in each child is unnecessary.
    if (embeddedInSongnmfy) {
      showConnecting();
      return;
    }
    try {
      if (window.SONGNMFYFirebaseReady) await window.SONGNMFYFirebaseReady;
    } catch (_) {
      showFailure("Firebase SDK tidak berhasil dimuat. Halaman tetap dikunci.");
      return;
    }
    if (!window.firebase || !firebase.apps) {
      showFailure("Firebase SDK tidak berhasil dimuat. Halaman tetap dikunci.");
      return;
    }
    try {
      if (!firebase.apps.length) firebase.initializeApp(config.firebase);
      firebaseAuth = firebase.auth();
      const authPersistence = window.parent !== window
        ? firebase.auth.Auth.Persistence.NONE
        : firebase.auth.Auth.Persistence.LOCAL;
      firebaseAuth.setPersistence(authPersistence).catch(() => {});
    } catch (_) {
      showFailure("Konfigurasi Firebase tidak valid. Halaman tetap dikunci.");
      return;
    }

    $("#core-app-auth-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      if (busy) return;
      const email = $("#core-app-auth-email").value.trim();
      const password = $("#core-app-auth-password").value;
      if (!email || !password) return;
      $("#core-app-auth-submit").disabled = true;
      message("Memproses login Firebase...", "loading");
      try {
        await firebaseAuth.signInWithEmailAndPassword(email, password);
        if (firebaseAuth.currentUser) await activate(firebaseAuth.currentUser, true);
      } catch (error) {
        const code = String(error && error.code || "");
        const friendly = code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found"
          ? "Email atau password tidak sesuai."
          : code === "auth/too-many-requests"
            ? "Terlalu banyak percobaan. Coba lagi nanti."
            : "Login Firebase gagal. Periksa koneksi dan informasi akun.";
        message(friendly, "error");
      } finally {
        $("#core-app-auth-submit").disabled = false;
      }
    });

    $("#core-app-auth-retry").addEventListener("click", () => {
      if (firebaseAuth && firebaseAuth.currentUser) activate(firebaseAuth.currentUser, true);
      else showLogin("Silakan masuk kembali.", "");
    });
    $("#core-app-auth-logout").addEventListener("click", logout);
    $("#core-app-auth-logout-error").addEventListener("click", logout);
    $("#core-app-auth-back").addEventListener("click", () => {
      showLogin("Silakan masuk kembali.", "");
    });

    firebaseAuth.onAuthStateChanged((user) => {
      if (!user) {
        appSessionToken = "";
        activeMember = null;
        currentUid = "";
        if (embeddedInSongnmfy) {
          showConnecting();
        } else {
          showLogin("Masuk untuk membuka aplikasi.", "");
        }
        return;
      }
      if (window.parent === window) activate(user, false);
    });
  }

  window.SONGNMFYCoreAppSession = Object.freeze({
    appId,
    isAuthenticated: () => Boolean(appSessionToken),
    getMember: () => activeMember,
    request: workerRequest,
    logout
  });

  const SONGNMFY_PARENT_ORIGIN = "https://feat-songnmfy-core-session-c.songnmfy-production.pages.dev";
  const embeddedInSongnmfy = window.parent !== window;
  const HANDOFF_MAX_BYTES = 100 * 1024 * 1024;
  const PROJECT_CONTEXT_SCHEMA = "songnmfy-studio-project-context-v1";
  const STUDIO_EVENT_TYPES = new Set([
    "handoff_imported", "queue_added", "mastering_started", "mastering_completed",
    "mastering_failed", "render_started", "render_completed", "render_failed"
  ]);
  let currentImportContext = null;
  const handoffTargets = appId === "audio-mixer" ? new Set(["audionmix"]) : new Set();
  const handoffSources = appId === "audio-mixer" ? new Set(["songnmfy"]) : new Set(["audio-mixer"]);
  const handoffInputId = appId === "audio-mixer" ? "audio-file" : "audioInput";

  function normalizeProjectContext(value) {
    if (!value || typeof value !== "object" || value.schema !== PROJECT_CONTEXT_SCHEMA) return null;
    const projectId = String(value.projectId || "");
    const proofId = String(value.proofId || "");
    const trackId = String(value.trackId || "");
    if (!/^SNF-(?:[0-9]{8}|UNDATED)-[A-F0-9]{8}$/.test(projectId) || proofId !== projectId ||
        !trackId || trackId.length > 200) return null;
    return { schema: PROJECT_CONTEXT_SCHEMA, projectId, proofId, trackId };
  }

  function recordProcessEvent(eventType, projectContext, details = {}) {
    const context = normalizeProjectContext(projectContext);
    const type = String(eventType || "");
    if (!embeddedInSongnmfy || !appSessionToken || !context || !STUDIO_EVENT_TYPES.has(type)) return false;
    window.parent.postMessage({
      type: "SONGNMFY_STUDIO_PROCESS_EVENT",
      appId,
      projectContext: context,
      eventType: type,
      details: details && typeof details === "object" ? details : {}
    }, SONGNMFY_PARENT_ORIGIN);
    return true;
  }

  function isValidHandoffFiles(files) {
    if (!Array.isArray(files) || files.length < 1 || files.length > 20) return false;
    let total = 0;
    for (const file of files) {
      if (!file || Object.prototype.toString.call(file) !== "[object File]" ||
          typeof file.name !== "string" || typeof file.size !== "number" ||
          typeof file.type !== "string" ||
          (!/^audio\//i.test(file.type) && !/\.(mp3|wav|ogg|m4a|aac|flac|opus|aiff?)$/i.test(file.name))) return false;
      total += file.size;
      if (total > HANDOFF_MAX_BYTES) return false;
    }
    return true;
  }

  function acceptHandoff(data) {
    if (!appSessionToken || !handoffSources.has(String(data.sourceAppId || "")) || !isValidHandoffFiles(data.files)) return;
    const files = data.files;
    const summary = files.map(file => file.name + " (" + (file.size / 1048576).toFixed(1) + " MB)").join("\n");
    if (!window.confirm("Impor " + files.length + " file audio dari " + data.sourceAppId + "?\\n\\n" + summary + "\\n\\nFile akan ditambahkan tanpa menghapus file yang sudah ada.")) return;
    const input = document.getElementById(handoffInputId);
    if (!input) {
      window.alert("Kolom impor audio tidak ditemukan. Silakan impor file secara manual.");
      return;
    }
    const projectContext = normalizeProjectContext(data.projectContext);
    const previousContext = currentImportContext;
    try {
      currentImportContext = projectContext;
      const transfer = new DataTransfer();
      files.forEach(file => transfer.items.add(file));
      input.files = transfer.files;
      // Record acceptance before the change handler reports queue_added,
      // so the Production Proof sequence reflects import → queue.
      if (projectContext) {
        recordProcessEvent("handoff_imported", projectContext, {
          sourceAppId: String(data.sourceAppId || ""),
          queueCount: files.length
        });
      }
      input.dispatchEvent(new Event("change", { bubbles: true }));
    } catch (_) {
      window.alert("Browser tidak mendukung impor langsung. Silakan gunakan impor manual.");
    } finally {
      currentImportContext = previousContext;
    }
  }

  window.SONGNMFYStudioHandoff = Object.freeze({
    getCurrentImportContext() {
      return currentImportContext;
    },
    recordEvent(eventType, projectContext, details = {}) {
      return recordProcessEvent(eventType, projectContext, details);
    },
    sendFiles(targetAppId, files, projectContext = null) {
      const target = String(targetAppId || "");
      const selected = Array.from(files || []);
      if (!embeddedInSongnmfy || !appSessionToken || !handoffTargets.has(target) || !isValidHandoffFiles(selected)) return false;
      window.parent.postMessage({
        type: "SONGNMFY_FILE_HANDOFF_SEND",
        appId,
        targetAppId: target,
        projectContext: normalizeProjectContext(projectContext),
        files: selected
      }, SONGNMFY_PARENT_ORIGIN);
      return true;
    }
  });

  if (embeddedInSongnmfy) {
    window.addEventListener("message", async (event) => {
      if (event.origin !== SONGNMFY_PARENT_ORIGIN || event.source !== window.parent) return;
      if (config.expectedOrigin !== window.location.origin ||
          !allowedApps.has(appId) ||
          !workerUrl.startsWith("https://")) return;
      const data = event.data || {};
      if (data.appId !== appId) return;
      if (data.type === "SONGNMFY_SSO_TOKEN") {
        try {
          await exchangeAppSession(data.firebaseIdToken);
          currentUid = activeMember && activeMember.uid || "";
        } catch (error) {
          appSessionToken = "";
          showFailure(readableError(error && error.message));
        }
      } else if (data.type === "SONGNMFY_SSO_LOGOUT") {
        await logout();
        root.hidden = true;
        window.parent.postMessage({ type: "SONGNMFY_APP_SESSION_LOGGED_OUT", appId }, SONGNMFY_PARENT_ORIGIN);
      } else if (data.type === "SONGNMFY_FILE_HANDOFF_RECEIVE" && data.appId === appId) {
        acceptHandoff(data);
      }
    });
    // A ready signal is sent only to the exact authenticated SONGNMFY Preview origin.
    window.parent.postMessage({ type: "SONGNMFY_SSO_READY", appId }, SONGNMFY_PARENT_ORIGIN);
  }

  init();
})();