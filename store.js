/* Where the app keeps its data.
   - If firebase-config.js sets window.ACE_FIREBASE: sign-in with the CoE logins, data in Firestore (aceApp/main),
     shared by everyone, live updates.
   - Otherwise (preview): this browser only. */
window.AceStore = (function () {
  const KEY = 'ace-app-data-v1';
  const cfg = window.ACE_FIREBASE || null;
  let mem = null, db = null, auth = null, ref = null, saveT = null, lastSent = null, onRemote = null;
  const SDK = 'https://www.gstatic.com/firebasejs/10.14.1/';
  const loadScript = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(s); });

  function localLoad() { try { const s = localStorage.getItem(KEY); if (s) return JSON.parse(s); } catch (e) {} return mem ? JSON.parse(mem) : null; }
  function localSave(data) { const s = JSON.stringify(data); mem = s; try { localStorage.setItem(KEY, s); return true; } catch (e) { return false; } }

  /* start(): resolves with { data, user } once signed in (shared mode) or at once (preview) */
  async function start(showLogin) {
    if (!cfg) return { data: localLoad(), user: null };
    await loadScript(SDK + 'firebase-app-compat.js');
    await Promise.all([loadScript(SDK + 'firebase-auth-compat.js'), loadScript(SDK + 'firebase-firestore-compat.js')]);
    firebase.initializeApp(cfg);
    auth = firebase.auth(); db = firebase.firestore(); ref = db.collection('aceApp').doc('main');
    const user = await new Promise(res => { const off = auth.onAuthStateChanged(u => { if (u) { off(); res(u); } else showLogin(async (email, pw) => { await auth.signInWithEmailAndPassword(email, pw); }); }); });
    const snap = await ref.get();
    let data = null;
    if (snap.exists) { try { data = JSON.parse(snap.data().json); } catch (e) { data = null; } }
    ref.onSnapshot(s => {
      if (!s.exists || s.metadata.hasPendingWrites) return;
      const j = s.data().json; if (j === lastSent) return;
      try { onRemote && onRemote(JSON.parse(j), s.data().by || 'someone'); } catch (e) {}
    });
    return { data, user };
  }
  function save(data) {
    if (!cfg) return localSave(data);
    clearTimeout(saveT);
    saveT = setTimeout(() => {
      lastSent = JSON.stringify(data);
      ref.set({ json: lastSent, by: (auth.currentUser && auth.currentUser.email) || '', at: firebase.firestore.FieldValue.serverTimestamp() })
        .catch(e => window.dispatchEvent(new CustomEvent('ace-save-failed', { detail: e.message })));
    }, 600);
    return true;
  }
  function signOut() { if (auth) return auth.signOut().then(() => location.reload()); }
  function clear() { mem = null; try { localStorage.removeItem(KEY); } catch (e) {} }
  return { start, save, clear, signOut, onRemote: fn => { onRemote = fn; }, shared: !!cfg, where: cfg ? 'the shared database' : 'this browser' };
})();
