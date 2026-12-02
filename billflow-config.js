// Optional public runtime defaults. Never place passcodes or API keys here.
(() => {
  const defaults = window.BILLFLOW_CONFIG || {};
  window.BILLFLOW_CONFIG = Object.freeze({
    ...defaults,
    webhookUrl: typeof defaults.webhookUrl === "string" ? defaults.webhookUrl : ""
  });
})();
