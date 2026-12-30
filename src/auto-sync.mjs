// One attempt per Pacific date and local profile, even with simultaneous launches.
// Claim before requesting data. Interrupted or failed attempts are retried manually.
export const startupKey = 'startup-sync-pt-v1';
export function claimStartup(db, day) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('cache', 'readwrite');
    const store = tx.objectStore('cache');
    const read = store.get(startupKey);
    let claimed = false;
    read.onsuccess = () => {
      if (read.result === day) return;
      store.put(day, startupKey);
      claimed = true;
    };
    tx.oncomplete = () => resolve(claimed);
    tx.onabort = () => reject(tx.error || Error('无法记录本机同步日期'));
  });
}
