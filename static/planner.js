"use strict";

for (const section of document.querySelectorAll(".reference")) {
  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-label", section.querySelector("h2").textContent);
  document.body.append(dialog);
  dialog.append(section);
  for (const link of document.querySelectorAll(
    '[data-open="' + section.id + '"]',
  )) {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      dialog.showModal();
    });
  }
  section.querySelector(".close").addEventListener("click", (event) => {
    event.preventDefault();
    dialog.close();
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
}

const normalize = (value) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[^a-z0-9]/g, "");
const picker = document.querySelector("#picker");
if (picker && picker.showModal) {
  const query = picker.querySelector("input");
  const choices = picker.querySelector("#choices");
  const aliases = {
    gtpavia: "GT Mall Pavia GT Town Center Pavia GT Center Ungka",
    robpavia: "Robinsons Place Pavia Terminal Rob Pavia Robinson Pavia Ungka",
    wvsu: "WVSU West",
    sanag: "USA San Ag",
    upv: "UPV",
    icc: "Gaisano ICC",
    festive: "Megaworld Festive Walk Mall IBP",
    rj: "Robinsons Place Jaro",
    libertad: "City Proper",
    molo: "Molo Mansion",
    market: "Public Market",
    sm: "SM Mandurriao",
    iloicon: "ICON",
    idc: "IDC",
    wvmc: "WVMC Western",
    doctors: "IDH",
    villa: "Villa Arevalo",
    ui: "UI",
    lapaz: "La Paz Public Market",
    capitol: "Provincial Capitol Museum",
    plazapaz: "La Paz District Plaza",
  };
  let active;
  const update = () => {
    choices.replaceChildren();
    const term = normalize(query.value);
    for (const option of active.options) {
      const key = option.value.slice(2);
      if (
        !option.value ||
        !normalize(option.text + " " + (aliases[key] || "")).includes(term)
      )
        continue;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = option.text;
      if (option.selected) button.setAttribute("aria-current", "true");
      button.onclick = () => {
        active.value = option.value;
        active.dispatchEvent(new Event("change"));
        picker.close();
      };
      choices.append(button);
    }
    if (!choices.childElementCount)
      choices.textContent = "No match. Try a nearby landmark.";
    choices.scrollTop = 0;
  };
  query.addEventListener("input", update);
  query.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      choices.querySelector("button")?.click();
    }
  });
  picker.querySelector("button").onclick = () => picker.close();
  picker.addEventListener("click", (e) => {
    if (e.target === picker) picker.close();
  });
  for (const field of ["origin", "destination"]) {
    const select = document.querySelector("#id_" + field);
    if (!select) continue;
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "form-select";
    trigger.setAttribute("aria-haspopup", "dialog");
    const title = field === "origin" ? "Starting landmark" : "Destination";
    function sync() {
      trigger.textContent =
        select.value === "c-gtpavia"
          ? "GT Mall Pavia"
          : select.selectedOptions[0]?.text || title;
      trigger.setAttribute("aria-label", title + ", " + trigger.textContent);
    }
    select.addEventListener("change", sync);
    window.addEventListener("pageshow", sync);
    select.hidden = true;
    select.required = false;
    select.after(trigger);
    sync();
    trigger.onclick = () => {
      active = select;
      picker.querySelector("h2").textContent = title;
      query.value = "";
      update();
      picker.showModal();
    };
  }
}

const filter = document.querySelector("#filter");
if (filter) {
  filter.hidden = false;
  const entries = [...document.querySelectorAll(".directory")];
  filter.addEventListener("input", () => {
    const q = normalize(filter.value);
    let matches = 0;
    for (const entry of entries) {
      entry.hidden = /^\d+$/.test(q)
        ? Number(entry.dataset.line) !== Number(q)
        : !normalize(entry.textContent).includes(q);
      if (!entry.hidden) matches++;
    }
    document.querySelector("#no-matches").hidden = matches > 0;
  });
}

const swap = document.querySelector(".swap");
if (swap) {
  swap.hidden = false;
  swap.addEventListener("click", () => {
    const { origin, destination } = document.querySelector("#search").elements;
    [origin.value, destination.value] = [destination.value, origin.value];
    for (const select of [origin, destination])
      select.dispatchEvent(new Event("change"));
  });
}
const sort = document.querySelector("#id_sort");
if (sort?.form)
  sort.addEventListener("change", () => sort.form.requestSubmit());

let activeMap, previewWalk, restoreTrip;
function mapLeg({ route, stops }) {
  const path = stops.slice(1).flatMap((n) => n.path);
  const points = stops.map((stop, i) => [
    ...(i ? stop.path.at(-1) : path[0]),
    stop.name,
  ]);
  return { line: route.line, color: route.color, points, path };
}

const mapData = document.querySelector("#map-data");
if (mapData && window.L) drawTrips(JSON.parse(mapData.textContent));

function drawTrips(trips, offline) {
  const android = document.documentElement.classList.contains("android");
  const cards = [...document.querySelectorAll(".trip")];
  activeMap?.remove();
  document.querySelector("#map").replaceChildren();

  const map = L.map("map", {
    attributionControl: !android,
    zoomControl: false,
    scrollWheelZoom: false,
    zoomSnap: 0.25,
  });
  L.control.zoom({ position: "topright" }).addTo(map);
  activeMap = map;
  if (offline) {
    map.setMaxZoom(19);
    map.setMinZoom(11);
    addBasemap(map);
  } else {
    const tiles = L.tileLayer(
      "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      },
    );
    tiles.on("tileerror", () => {
      document.querySelector("#map-status").textContent =
        "Some street tiles are unavailable. See the directions for the route.";
    });
    tiles.addTo(map);
  }
  const layer = L.layerGroup().addTo(map);
  const fit = document.querySelector("#fit");
  fit.hidden = false;
  let bounds;
  function fitRoute() {
    map.fitBounds(bounds, {
      paddingTopLeft: android ? [50, 60] : [68, 68],
      paddingBottomRight: android ? [70, 72] : [108, 76],
      maxZoom: 16,
      animate: false,
    });
  }
  fit.onclick = fitRoute;
  map.on("resize", fitRoute);
  function fitLabels() {
    if (activeMap !== map) return;
    const rect = map.getContainer().getBoundingClientRect();
    const shown = android ? [...document.querySelectorAll(".map-frame > button:not([hidden])")].map((button) => {
      const r = button.getBoundingClientRect();
      return [r.left - rect.left, r.top - rect.top, r.right - rect.left, r.bottom - rect.top];
    }) : [];
    const labels = [];
    layer.eachLayer((marker) => {
      const tip = marker.getTooltip?.();
      if (tip?.options.permanent && tip.getElement())
        labels.push([marker, tip]);
    });
    const points = labels.map(([marker]) =>
      map.latLngToContainerPoint(marker.getLatLng()),
    );
    if (android) points.push(...(map.tripPath || []).map(p => map.latLngToContainerPoint(p)));
    labels.forEach(([, tip], i) => {
      const el = tip.getElement(),
        pt = points[i];
      el.style.visibility = pt.x < 0 || pt.y < 0 || pt.x > rect.width || pt.y > rect.height
        ? "hidden" : "visible";
      if (el.style.visibility === "hidden") return;
      el.style.marginLeft = el.style.marginTop = "0";
      const box = el.getBoundingClientRect();
      const w = box.width,
        h = box.height;
      const above = [pt.x - w / 2, pt.y - h - 15],
        below = [pt.x - w / 2, pt.y + 15];
      const choices = [
        ...(i === 0 ? [above, below] : [below, above]),
        [pt.x + 16, pt.y - h / 2],
        [pt.x - w - 16, pt.y - h / 2],
      ];
      let best,
        score = Infinity;
      for (const [a, b] of choices) {
        const x = Math.min(rect.width - w - 6, Math.max(6, a)),
          y = Math.min(rect.height - h - 24, Math.max(6, b));
        const overlaps = ([l, t, r, d]) =>
          x < r + 3 && x + w > l - 3 && y < d + 3 && y + h > t - 3;
        const cost =
          Math.abs(x - a) +
          Math.abs(y - b) +
          500 * Number(points.some((p) =>
            overlaps([p.x - 8, p.y - 8, p.x + 8, p.y + 8]),
          )) +
          2000 * shown.filter(overlaps).length +
          (y < 145 && x + w > rect.width - 55 ? 700 : 0) +
          (!document.querySelector("#focus-walk").hidden && y < 50 && x < 145
            ? 700
            : 0);
        if (cost < score) {
          best = [x, y, x + w, y + h];
          score = cost;
        }
      }
      if (android && score >= 700) {
        el.style.visibility = "hidden";
        return;
      }
      el.style.marginLeft = rect.left + best[0] - box.left + "px";
      el.style.marginTop = rect.top + best[1] - box.top + "px";
      shown.push(best);
    });
    map
      .getContainer()
      .querySelectorAll(".atlas-labels span")
      .forEach((label) => {
        label.style.visibility = "visible";
        const r = label.getBoundingClientRect();
        if (
          shown.some(
            ([l, t, x, y]) =>
              r.left < rect.left + x + 2 &&
              r.right > rect.left + l - 2 &&
              r.top < rect.top + y + 2 &&
              r.bottom > rect.top + t - 2,
          )
        )
          label.style.visibility = "hidden";
      });
  }
  map.on("moveend tooltipopen", () => requestAnimationFrame(fitLabels));

  let current = 0;
  restoreTrip = () => {
    cards[current].open = true;
    showTrip(trips[current]);
  };
  previewWalk = (option) => {
    cards.forEach((card) => {
      card.open = false;
    });
    showTrip(option.ride.legs.map(mapLeg), option.walk);
  };
  function showTrip(legs, walk) {
    layer.clearLayers();
    const stops = [];
    map.tripPoints = legs.flatMap((leg) => leg.points);
    const walkLegend = document.querySelector("#walk-legend");
    const walks = walk
      ? [walk]
      : offline
        ? [offline[current].access, offline[current].exit].filter(
            (p) => p && (p.meters >= 10 || !legs.length),
          )
        : [];
    map.tripPath = legs
      .flatMap((l) => l.path)
      .concat(walks.flatMap((w) => w.path));
    walkLegend.hidden = !walks.length;
    const focusWalk = document.querySelector("#focus-walk");
    focusWalk.hidden = !walks.length;
    let focus = 0;
    function caption() {
      focusWalk.textContent =
        walks.length > 1
          ? focus
            ? "Zoom to last walk"
            : "Zoom to first walk"
          : "Zoom to walk";
    }
    caption();
    const sections = [];
    function pin(point, title, color) {
      L.circleMarker(point, {
        radius: 7,
        color,
        weight: 4,
        fillOpacity: 1,
        fillColor: "white",
      })
        .bindTooltip(title)
        .addTo(layer);
      stops.push(point);
    }
    for (const part of walks) {
      const path = part.path;
      const anchor = part.reverse
        ? legs.at(-1)?.points.at(-1)
        : legs[0]?.points[0];
      const first = part.reverse ? anchor?.slice(0, 2) : part.pin;
      const last = part.end || (part.reverse ? part.pin : anchor?.slice(0, 2));
      const section = [first, ...path, last].filter(Boolean);
      sections.push(section);
      stops.push(...section);
      L.polyline(section, {
        color: "#7041cb",
        weight: 3,
        dashArray: "1 8",
      }).addTo(layer);
      L.polyline(path, { color: "white", weight: 8 }).addTo(layer);
      L.polyline(path, {
        className: "walk-path",
        color: "#7041cb",
        weight: 5,
        dashArray: "3 7",
      }).addTo(layer);
      if (!part.reverse) pin(first || path[0], "Start walking here", "#7041cb");
      if (part.end || part.reverse) pin(last, "Destination", "#e55334");
    }
    focusWalk.onclick = () => {
      map.fitBounds(sections[focus], {
        padding: [65, 65],
        maxZoom: 17,
        animate: false,
      });
      focus = (focus + 1) % sections.length;
      caption();
    };
    legs.forEach(({ points, path, color }, i) => {
      if (path.length) {
        stops.push(...path);
        L.polyline(path, { color: "white", weight: 10 }).addTo(layer);
        L.polyline(path, { color, weight: 6 }).addTo(layer);
      }
      points.forEach(([lat, lng, name], j) => {
        const pickup = i && !j;
        if (
          pickup &&
          legs[i - 1].points.at(-1).slice(0, 2).join() === [lat, lng].join()
        )
          return;
        const start = !i && !j;
        const last = j === points.length - 1;
        const transfer = pickup || (last && i < legs.length - 1);
        const point = [lat, lng];
        stops.push(point);
        const markerColor = start
          ? "#007668"
          : transfer
            ? "#df9308"
            : last
              ? "#e55334"
              : color;
        const label = document.createElement("span");
        label.textContent = pickup
          ? "Board " + legs[i].line + " here · " + name
          : name;
        const major = start || last;
        L.circleMarker(point, {
          radius: major ? 9 : 5,
          weight: major ? 5 : 3,
          color: markerColor,
          fillColor: "white",
          fillOpacity: 1,
        })
          .bindTooltip(label, {
            className: "stop",
            permanent: major,
            direction: transfer ? "auto" : start ? "top" : "bottom",
            offset: transfer ? [10, 0] : [0, start ? -10 : 10],
            opacity: 1,
          })
          .addTo(layer);
      });
    });
    bounds = L.latLngBounds(stops);
    fitRoute();
    map.fire("routechange");
    requestAnimationFrame(fitLabels);
  }
  showTrip(trips[0]);
  cards.forEach((card, index) => {
    card.querySelector(".map-link")?.addEventListener("click", () => {
      document
        .querySelectorAll(".walk-card[open]")
        .forEach((c) => (c.open = false));
      current = index;
      restoreTrip();
    });
    card.addEventListener("toggle", () => {
      if (!card.open || !card.isConnected || activeMap !== map) return;
      cards.forEach((other) => {
        if (other !== card) other.open = false;
      });
      current = index;
      document
        .querySelectorAll(".walk-card[open]")
        .forEach((c) => (c.open = false));
      showTrip(trips[index]);
    });
  });
}
