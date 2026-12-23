// A stopped poller must never refresh the account opened after it.
export function createWeComPoller({ getStatus, refreshData, onError = () => {} }) {
  let stopped = false;
  let pending;
  return {
    tick() {
      if (stopped) return Promise.resolve();
      if (pending) return pending;
      pending = Promise.resolve().then(getStatus).then(async (status) => {
        if (!stopped && status.receiving) await refreshData();
      }).catch((error) => {
        if (!stopped) onError(error);
      }).finally(() => { pending = undefined; });
      return pending;
    },
    stop() { stopped = true; },
  };
}
