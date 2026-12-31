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

const swap = document.querySelector(".swap");
if (swap) {
  swap.hidden = false;
  swap.addEventListener("click", () => {
    const { origin, destination } = document.querySelector("#search").elements;
    [origin.value, destination.value] = [destination.value, origin.value];
  });
}
const sort = document.querySelector("#id_sort");
sort?.addEventListener("change", () => sort.form.requestSubmit());

const cards = [...document.querySelectorAll(".trip")];
if (cards.length && window.L) {
  document.querySelector("#map").replaceChildren();
  const trips = JSON.parse(document.querySelector("#map-data").textContent);
  const map = L.map("map", {
    zoomControl: false,
    scrollWheelZoom: false,
    zoomSnap: 0.25,
  });
  L.control.zoom({ position: "topright" }).addTo(map);
  const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  });
  tiles.on("tileerror", () => {
    document.querySelector("#map-status").textContent =
      "Some map tiles are unavailable. The line connects sample stops only.";
  });
  tiles.addTo(map);
  const layer = L.layerGroup().addTo(map);
  const fit = document.querySelector("#fit");
  fit.hidden = false;
  let bounds;
  function fitRoute() {
    map.fitBounds(bounds, {
      paddingTopLeft: [68, 68],
      paddingBottomRight: [108, 76],
      maxZoom: 16,
      animate: false,
    });
  }
  fit.addEventListener("click", fitRoute);
  map.on("resize", fitRoute);

  function showTrip(legs) {
    layer.clearLayers();
    const stops = [];
    legs.forEach(({ points, color }, i) => {
      const path = points.map(([lat, lng]) => [lat, lng]);
      L.polyline(path, { color: "white", weight: 10 }).addTo(layer);
      L.polyline(path, { color, weight: 6 }).addTo(layer);
      points.forEach(([lat, lng, name], j) => {
        if (i && !j) return;
        const start = !i && !j;
        const last = j === points.length - 1;
        const transfer = last && i < legs.length - 1;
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
        label.textContent = name;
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
  }
  showTrip(trips[0]);
  cards.forEach((card, index) => {
    card.addEventListener("toggle", () => {
      if (!card.open) return;
      cards.forEach((other) => {
        if (other !== card) other.open = false;
      });
      showTrip(trips[index]);
    });
  });
}
