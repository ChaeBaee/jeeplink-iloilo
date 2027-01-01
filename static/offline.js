"use strict";

(() => {
  const get = (selector) => document.querySelector(selector);
  const data = JSON.parse(get("#network").textContent);

  const params = new URLSearchParams(location.search);
  const form = get("#search");
  const fields = form.elements;
  const calendar = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Manila",
  });
  const today = () => calendar.format(new Date());
  const calculator = get("#calculator");
  const fareForm = get("#fare-form");
  const money = (n) =>
    n === null ? "Fare unavailable" : "₱" + (n / 100).toFixed(2);
  const labels = { modern: "Modern PUJ", traditional: "Traditional jeepney" };
  let vehicle =
    params.get("vehicle") === "traditional" ? "traditional" : "modern";
  let line = params.get("line") || "";
  let trips;
  const mobile = document.documentElement.classList.contains("android");
  const pins = mobile ? setupAndroid(form, data) : setupPins(fields, data);
  const walking = (m) =>
    m < 10 ? "Already nearby" : m + " m · ~" + Math.ceil(m / 75) + " min";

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
    const date = today();
    if (mobile) {
      get("#rates").innerHTML = Object.entries(labels)
        .flatMap(([kind, label]) =>
          ["regular", "student"].map((rider) => {
            const rule = data.rates.find(
              ([day, v, r]) => day <= date && v === kind && rider === r,
            );
            return `<tr><th scope="row">${label}<small>${rider}</small></th>
            <td>${money(rule?.[4] ?? null)}</td><td>${money(rule?.[5] ?? null)}</td></tr>`;
          }),
        )
        .join("");
    }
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
      line = link.dataset.compare || link.closest(".directory").dataset.line;
      link.closest("dialog").close();
      search(true);
    };
  }

  function renderLeg(leg, i, legs) {
    const { route, stops, terminal, distance, price, alternate } = leg;
    const names = stops.map((n) => escape(n.name));
    const other = vehicle === "modern" ? "Traditional" : "Modern PUJ";
    return `<div class="leg" style="--line:${route.color}">
      <h3>${stops[0].street ? "Wait near the pin on " + escape(stops[0].street) : (i ? "Transfer" : "Board") + " at " + names[0]}</h3>
      ${stops[0].street ? '<p class="route-note">Look for a ' + (vehicle === "modern" ? "modern PUJ" : "jeepney") + " heading toward <b>" + escape(stops[0].toward) + "</b>. The pin is approximate. Wait off the road where loading is allowed.</p>" : ""}
      <div class="ride"><svg><use href="#bus"/></svg><b>${escape(route.line)} · ${escape(route.sign)}</b>
      <span>${line ? "" : money(price)}</span></div>
      <p>Toward ${escape(terminal)} · ${distance / 100} km</p>
      ${["LD", "LL"].includes(route.line) ? "<p>Leganes service · Confirm the sign and city entry. " + (route.line === "LD" ? "Return via SM Strata. Mapped to Tanza–Infante." : "") + "</p>" : ""}
      ${["OA", "OD", "SM", "SB"].includes(route.line) ? "<p>Use the town name on the sign. Confirm the fare and last stop with the driver.</p>" : ""}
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
  function card({ legs, distance, total, access, exit, walkMeters }, i) {
    const footOnly = !legs.length;
    const walks =
      walkMeters == null || walkMeters < 10
        ? ""
        : walking(walkMeters) + " walking";
    const step = (part, title) =>
      part
        ? `<p class="foot-step"><b>${title}</b> · ${walking(part.meters)}</p>`
        : "";
    const title = footOnly
      ? "Walk only"
      : line
        ? legs[0].route.direction
        : legs.length === 1
          ? "Direct"
          : "1 transfer";
    const badges = legs.map(
      ({ route }) =>
        `<b class="line" style="--line:${route.color}">${escape(route.line)}</b>`,
    );
    const meta = footOnly
      ? walks
      : (walks ? walks + " · " : "") +
        (legs.length === 1
          ? "No transfers"
          : "Change at " + escape(legs[0].stops.at(-1).name));
    return `<details class="panel trip" ${i ? "" : "open"}>
      <summary><div class="trip-title">${badges.join('<svg><use href="#arrow"/></svg>')}
        <strong>${title}</strong><span class="total">${line ? "" : money(total)}</span>
        <svg class="chevron"><use href="#down"/></svg></div>
        <div class="meta">${footOnly ? "" : distance / 100 + " km ride · "}${meta}</div></summary>
      <div class="directions">${step(access, footOnly ? "Walk to destination" : "Walk to " + escape(legs[0].stops[0].name))}${legs.map(renderLeg).join("")}${step(exit, "Walk to destination")}
        <a href="#map" class="map-link">${mobile ? "View map ↑" : "Show on map ↓"}</a></div></details>`;
  }
  function renderPage(page, scroll) {
    document
      .querySelectorAll(".walk-card[open]")
      .forEach((c) => (c.open = false));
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
    if (mobile)
      document
        .querySelector(".map-section")
        .classList.toggle("empty-map", !visible.length);
    if (visible.length)
      drawTrips(
        visible.map((t) => t.legs.map(mapLeg)),
        visible,
      );
    if (scroll) {
      if (mobile && page === 1) window.scrollTo(0, 0);
      else get("#results").scrollIntoView();
    }
  }
  function search(scroll = false, page = 1) {
    const query = {
      ...Object.fromEntries(new FormData(form)),
      date: today(),
      sort: sort.value,
      vehicle,
      line,
    };
    const custom = pins.plan(query);
    trips =
      line === "14-guide" ? data.comparison : custom || findTrips(data, query);
    if (custom) {
      get("#nearby").replaceChildren();
      get("#nearby").hidden = true;
    } else showNearby(data, query, trips, pins.nearby?.(query, trips));
    get(".order").hidden = get(".vehicle-tabs").hidden = !!line;
    for (const tab of document.querySelectorAll("[data-vehicle]")) {
      tab.setAttribute("aria-current", String(vehicle === tab.dataset.vehicle));
    }
    get("#summary").textContent = line
      ? line === "14-guide"
        ? "Route 14 · Guide comparison"
        : "Route " + line
      : "Trip options · " + trips.length;
    const { origin, destination } = query;
    const pavia = [origin, destination].some((v) => v.endsWith("pavia"));
    let note = line
      ? line === "14-guide"
        ? "SM City variant from She Mae Gomez. Service unconfirmed. Trip searches use El 98."
        : "Select a direction to see its stops."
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
    if (custom)
      note = trips.length
        ? "Estimated roadside stops. Check crossings and boarding restrictions."
        : "No mapped connection. Move the pin closer to a public street or select a nearby landmark. Walks to each ride are limited to 2.5 km.";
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
