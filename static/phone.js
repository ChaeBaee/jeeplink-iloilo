"use strict";
const statusLabel = document.querySelector("#save-status");
if (statusLabel && "serviceWorker" in navigator) {
  const updateStatus = () => {
    statusLabel.textContent = navigator.onLine
      ? "Offline ready"
      : "Offline · Open saved planner";
  };
  const failed = () => {
    statusLabel.textContent = "Couldn't save · Download a copy";
  };
  statusLabel.textContent = "Saving for offline use…";
  navigator.serviceWorker
    .register("/sw.js")
    .then((registration) => {
      const worker = registration.installing;
      worker?.addEventListener("statechange", () => {
        if (worker.state === "redundant" && !registration.active) failed();
      });
      return navigator.serviceWorker.ready;
    })
    .then(() => {
      updateStatus();
      window.addEventListener("online", updateStatus);
      window.addEventListener("offline", updateStatus);
    })
    .catch(failed);
} else if (statusLabel) {
  statusLabel.textContent = "Download for offline use";
}
