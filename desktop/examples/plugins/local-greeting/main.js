// Changing a language replaces these items under the same IDs.
module.exports.onLoad = function (api) {
  const t = api.i18n.t;

  function refresh() {
    api.ui.addCommand({
      id: "hello",
      name: t("Say hello"),
      callback: () => api.ui.showNotice(t("Hello, {name}!", { name: "Ada" })),
    });
    api.ui.addSettingsTab({
      id: "greeting",
      name: t("Greeting"),
      render(container) {
        container.textContent = t("Hello, {name}!", { name: "Ada" });
      },
    });
  }

  refresh();
  api.events.on("language-change", refresh);
};
