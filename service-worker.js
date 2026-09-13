const CACHE_NAME = 'budgetpro-v2-due-reminders';
const DB_NAME = 'BudgetProRemindersDB';
const STORE = 'reminders';

self.addEventListener('install', event => {
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'BP_SYNC_REMINDERS') {
    event.waitUntil(checkDueReminders());
  }
});

self.addEventListener('periodicsync', event => {
  if (event.tag === 'budgetpro-due-reminders') {
    event.waitUntil(checkDueReminders());
  }
});

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getReminders() {
  const db = await openDB();
  return await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => { db.close(); resolve(req.result || []); };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

async function markShown(id, shownKey) {
  const db = await openDB();
  const reminders = await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  if (reminders) reminders.lastShown = shownKey;
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(reminders);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function checkDueReminders() {
  try {
    if (Notification.permission !== 'granted') return;
    const reminders = await getReminders();
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const due = reminders.filter(r => {
      if (!r || !r.dueAt) return false;
      const d = new Date(r.dueAt);
      if (isNaN(d.getTime())) return false;
      return d.toISOString().slice(0, 10) === today && r.lastShown !== today;
    });

    for (const r of due.slice(0, 8)) {
      await self.registration.showNotification(r.title || 'BudgetPro Due-Date Reminder', {
        body: r.body || 'A BudgetPro payment is due today.',
        icon: r.icon || './icon-192.png',
        badge: r.badge || './icon-192.png',
        tag: `budgetpro-${r.id}`,
        renotify: true,
        data: { url: r.url || './index.html' }
      });
      await markShown(r.id, today);
    }
  } catch (e) {
    console.warn('BudgetPro reminder worker:', e);
  }
}

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = event.notification.data && event.notification.data.url ? event.notification.data.url : './index.html';
  event.waitUntil((async () => {
    const clientsList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clientsList) {
      if ('focus' in client) {
        await client.focus();
        if ('navigate' in client) await client.navigate(url);
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(url);
  })());
});
