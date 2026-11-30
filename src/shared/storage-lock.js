// 只在取鎖失敗時重試，以免重複計分。
export async function withStorageLock(key, commit, locks = () => globalThis.navigator?.locks) {
  let started = false;
  try {
    const manager = locks();
    if (manager) {
      return await manager.request(key, () => {
        started = true;
        return commit();
      });
    }
  } catch (error) {
    if (started) throw error;
  }
  return commit();
}
