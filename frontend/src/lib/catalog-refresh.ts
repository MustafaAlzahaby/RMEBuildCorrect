export function watchCatalog(load: () => Promise<void>) {
  let pending = false;
  function refresh() {
    if (pending || document.visibilityState === "hidden") return;
    pending = true;
    void load().finally(() => {
      pending = false;
    });
  }
  refresh();
  const interval = window.setInterval(refresh, 5000);
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", refresh);
  return () => {
    window.clearInterval(interval);
    window.removeEventListener("focus", refresh);
    document.removeEventListener("visibilitychange", refresh);
  };
}
