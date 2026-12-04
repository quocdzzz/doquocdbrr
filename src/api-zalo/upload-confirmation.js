export function isZCloudFileUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && /^(?:f\d+-)?(?:zfcloud|zcloud-voice-aac)\.zdn\.vn$/i.test(url.hostname);
  } catch { return false; }
}

// Subscribe before the HTTP upload: file_done can arrive before its response.
export function collectUploadConfirmations(listener) {
  const completed = new Map();
  const waiting = new Map();
  const receive = (data) => {
    const key = String(data.fileId);
    completed.set(key, data);
    waiting.get(key)?.(data);
  };
  listener.on("upload_attachment", receive);
  return {
    wait(fileId, signal) {
      const key = String(fileId);
      signal.throwIfAborted();
      if (completed.has(key)) return Promise.resolve(completed.get(key));
      return new Promise((resolve, reject) => {
        const cleanup = () => { waiting.delete(key); signal.removeEventListener("abort", abort); };
        const abort = () => { cleanup(); reject(new Error("Hết thời gian chờ Zalo xác nhận upload hoàn tất")); };
        waiting.set(key, (data) => { cleanup(); resolve(data); });
        signal.addEventListener("abort", abort, { once: true });
      });
    },
    close() { listener.removeListener("upload_attachment", receive); completed.clear(); waiting.clear(); },
  };
}
