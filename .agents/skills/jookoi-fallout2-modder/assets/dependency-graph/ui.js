/* Page shell: menu drawer, details sheet, segmented controls. Knows nothing about the graph.
 * Loaded before app.js, which calls start() once it has copied the untouched page for "Save as HTML". */
"use strict";
const F2Ui = (() => {
  const byId = (id) => document.getElementById(id);
  const has = (name) => document.body.classList.contains(name);
  const set = (name, on) => document.body.classList.toggle(name, on);
  const narrow = matchMedia("(max-width: 899px)");

  function menu(open) {
    set("menu-open", open);
    byId("menu-toggle").setAttribute("aria-expanded", String(open));
  }
  /* on a phone the drawer covers the graph, so it closes after anything that changes the view */
  const closeMenu = () => { if (narrow.matches && has("menu-open")) menu(false); };

  function sheet(open) {
    set("details-open", open);
    if (!open) full(false);
    byId("details-toggle").setAttribute("aria-expanded", String(open));
  }
  function full(on) {
    set("details-full", on);
    byId("sheet-size").setAttribute("aria-pressed", String(on));
    byId("sheet-size").textContent = on ? "Shrink" : "Expand";
  }

  byId("menu-toggle").onclick = () => menu(!has("menu-open"));
  byId("scrim").onclick = byId("menu-close").onclick = () => menu(false);
  byId("details-toggle").onclick = () => sheet(!has("details-open"));
  byId("details-close").onclick = () => sheet(false);
  byId("sheet-size").onclick = () => full(!has("details-full"));
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    closeMenu();
    if (narrow.matches) sheet(false);
  });
  /* a tap outside the search closes its results */
  document.addEventListener("pointerdown", (event) => { if (!event.target.closest(".searchbox")) byId("results").hidden = true; });

  const start = () => { menu(matchMedia("(min-width: 1200px)").matches); sheet(!narrow.matches); };
  narrow.addEventListener("change", start);

  return {
    start,
    closeMenu,
    /* something is, or is no longer, there to read */
    details(present) {
      byId("right").scrollTop = 0;
      if (present) { closeMenu(); sheet(true); }
      else if (narrow.matches) sheet(false);
    },
    hideDetails: () => { if (narrow.matches) sheet(false); },
  };
})();
