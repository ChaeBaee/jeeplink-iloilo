"use strict";

(() => {
  const get = (selector) => document.querySelector(selector);
  const data = JSON.parse(get("#network").textContent);
  const roads = data.nodes.filter((n) => n.path.length).map((n) => n.path);
  const params = new URLSearchParams(location.search);
  const form = get("#search");
  const fields = form.elements;
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Manila",
  }).format(new Date());
  const calculator = get("#calculator");
  const fareForm = get("#fare-form");
  const money = (n) =>
    n === null ? "Fare unavailable" : "₱" + (n / 100).toFixed(2);
  const labels = { modern: "Modern PUJ", traditional: "Traditional jeepney" };
  let vehicle =
    params.get("vehicle") === "traditional" ? "traditional" : "modern";
  let line = params.get("line") || "";
  let trips;

  function escape(value) {
    const element = document.createElement("span");
    element.textContent = value;
    return element.innerHTML;
  }
  function fill(select, value, fallback) {
    select.value = value;
    if (!select.value) select.value = fallback;
    select.dispatchEvent(new Event("change"));
  }
  for (const name of ["origin", "destination"]) {
    const value = params.get(name) || "";
    fill(
      fields[name],
      value.startsWith("c-") ? value : "c-" + value,
      name === "origin" ? "c-jaro" : "c-sm",
    );
  }
  fill(fields.passenger, params.get("passenger"), "regular");
  fill(sort, params.get("sort"), "transfers");
  sort.setAttribute("aria-label", "Sort trips");
  fields.date.value = params.get("date") || today;
  if (!fields.date.value) fields.date.value = today;

  const portable =
    location.protocol === "file:" ||
    location.protocol === "content:" ||
    location.hostname === "appassets.androidplatform.net";
  if (!portable) get("#reconnect").hidden = false;
  get(".brand").onclick = (e) => {
    e.preventDefault();
    line = "";
    search();
    window.scrollTo(0, 0);
  };

  function calculate() {
    const km = Math.round(fareForm.elements.km.valueAsNumber * 100);
    const date = fareForm.elements.date.value;
    get("#calculator tbody").innerHTML = Object.entries(labels)
      .map(([kind, name]) => {
        const price = (rider) => money(fare(data.rates, km, date, kind, rider));
        return (
          '<tr><th scope="row">' +
          name +
          "</th><td>" +
          price("regular") +
          "</td><td>" +
          price("student") +
          "</td></tr>"
        );
      })
      .join("");
  }
  fareForm.onsubmit = (e) => {
    e.preventDefault();
    calculate();
  };
  function openFares(km) {
    fareForm.elements.km.value = km || 4;
    if (!fareForm.elements.km.validity.valid) fareForm.elements.km.value = 4;
    fareForm.elements.date.value = fields.date.value || today;
    calculate();
    calculator.closest("dialog").showModal();
  }
  for (const link of document.querySelectorAll('a[href="/fares/"]')) {
    link.onclick = (e) => {
      e.preventDefault();
      link.closest("dialog")?.close();
      openFares();
    };
  }
  for (const link of document.querySelectorAll(
    ".directory a[href^='?line=']",
  )) {
    link.onclick = (e) => {
      e.preventDefault();
      line = link.closest(".directory").dataset.line;
      link.closest("dialog").close();
      search(true);
    };
  }

  function mapLeg({ route, stops }) {
    const path = stops.slice(1).flatMap((n) => n.path);
    const points = stops.map((stop, i) => [
      ...(i ? stop.path.at(-1) : path[0]),
      stop.name,
    ]);
    return { line: route.line, color: route.color, points, path };
  }
  function renderLeg(leg, i, legs) {
    const { route, stops, terminal, distance, price, alternate } = leg;
    const names = stops.map((n) => escape(n.name));
    const other = vehicle === "modern" ? "Traditional" : "Modern PUJ";
    return `<div class="leg" style="--line:${route.color}">
      <h3>${i ? "Transfer" : "Board"} at ${names[0]}</h3>
      <div class="ride"><svg><use href="#bus"/></svg><b>${escape(route.line)} · ${escape(route.sign)}</b>
      <span>${line ? "" : money(price)}</span></div>
      <p>Toward ${escape(terminal)} · ${distance / 100} km</p>
      ${["PL", "PD"].includes(route.line) ? "<p>Look for the Pavia " + (route.line === "PD" ? "Diversion" : "La Paz") + " sign.</p>" : ""}
      ${
        line
          ? ""
          : `<div class="comparison"><span>${other} estimate <b>${money(alternate)}</b></span>
        <a href="#calculator" data-km="${distance / 100}">Fare details →</a></div>`
      }
      ${
        names.length > 2
          ? `<details class="via" ${line ? "open" : ""}><summary>View stops</summary>
        <ol>${names
          .slice(1, -1)
          .map((name) => "<li>" + name + "</li>")
          .join("")}</ol></details>`
          : ""
      }
      ${i === legs.length - 1 ? '<h3 class="arrive">Get off at ' + names.at(-1) + "</h3>" : ""}
    </div>`;
  }
  function card({ legs, distance, total }, i) {
    const title = line
      ? legs[0].route.direction
      : legs.length === 1
        ? "Direct"
        : "1 transfer";
    const badges = legs.map(
      ({ route }) =>
        `<b class="line" style="--line:${route.color}">${escape(route.line)}</b>`,
    );
    const meta =
      legs.length === 1
        ? "No transfers"
        : "Change at " + escape(legs[0].stops.at(-1).name);
    return `<details class="panel trip" ${i ? "" : "open"}>
      <summary><div class="trip-title">${badges.join('<svg><use href="#arrow"/></svg>')}
        <strong>${title}</strong><span class="total">${line ? "" : money(total)}</span>
        <svg class="chevron"><use href="#down"/></svg></div>
        <div class="meta">${distance / 100} km <i></i> ${meta}</div></summary>
      <div class="directions">${legs.map(renderLeg).join("")}
        <a href="#map" class="map-link">Show on map ↓</a></div></details>`;
  }
  function renderPage(page, scroll) {
    const count = Math.ceil(trips.length / 8);
    page = Math.min(count, Math.max(1, page || 1));
    const visible = trips.slice((page - 1) * 8, page * 8);
    get("#cards").innerHTML = visible.map(card).join("");
    for (const a of document.querySelectorAll("[data-km]")) {
      a.onclick = (e) => {
        e.preventDefault();
        openFares(a.dataset.km);
      };
    }
    get("#pages").innerHTML =
      count <= 1
        ? ""
        : `${page > 1 ? '<a href="#results" data-page="-1">← Previous</a>' : ""}
      Page ${page} of ${count}
      ${page < count ? '<a href="#results" data-page="1">Next →</a>' : ""}`;
    for (const a of document.querySelectorAll("[data-page]")) {
      a.onclick = (e) => {
        e.preventDefault();
        renderPage(page + Number(a.dataset.page), true);
      };
    }
    if (visible.length)
      drawTrips(
        visible.map((t) => t.legs.map(mapLeg)),
        roads,
      );
    if (scroll) get("#results").scrollIntoView();
  }
  function search(scroll = false, page = 1) {
    const query = {
      ...Object.fromEntries(new FormData(form)),
      sort: sort.value,
      vehicle,
      line,
    };
    trips = findTrips(data, query);
    get(".order").hidden = get(".vehicle-tabs").hidden = !!line;
    for (const tab of document.querySelectorAll("[data-vehicle]")) {
      tab.setAttribute("aria-current", String(vehicle === tab.dataset.vehicle));
    }
    get("#summary").textContent = line
      ? "Route " + line
      : "Trip options · " + trips.length;
    const { origin, destination } = query;
    const pavia = [origin, destination].some((v) => v.endsWith("pavia"));
    let note = line
      ? "Select a direction to see its stops."
      : fields.passenger.selectedOptions[0].text +
        " estimates · Check the posted fare.";
    if (pavia && !line)
      note += " Check the sign at the terminal. Some trips end at Ungka.";
    if (!trips.length)
      note =
        origin === destination
          ? "Choose a different destination."
          : pavia && origin.endsWith("pavia") && destination.endsWith("pavia")
            ? "These malls share a boarding area. Choose a city landmark."
            : "No matching trip. Try another landmark or browse Routes.";
    get("#advice").textContent = note;
    renderPage(page, scroll);
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    line = "";
    search(true);
  };
  sort.onchange = () => search();
  for (const tab of document.querySelectorAll("[data-vehicle]")) {
    tab.onclick = (e) => {
      e.preventDefault();
      vehicle = tab.dataset.vehicle;
      search();
    };
  }
  search(false, parseInt(params.get("page"), 10));
  if (["/fares/", "/bus-fares/"].includes(location.pathname))
    openFares(params.get("km"));
})();
