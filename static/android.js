"use strict";

function setupAndroid(form, data) {
  const get = (selector) => document.querySelector(selector);
  const section = get(".map-section");
  form.before(section);
  const expand = get("#expand-map");
  function fullscreen(on) {
    section.classList.toggle("expanded", on);
    expand.title = on ? "Close map" : "Expand map";
    expand.setAttribute("aria-label", expand.title);
    expand.querySelector("use").setAttribute("href", on ? "#collapse" : "#expand");
    activeMap?.invalidateSize({ animate: false });
    if (activeMap) get("#fit").click();
  }
  expand.onclick = () => fullscreen(!section.classList.contains("expanded"));
  document.addEventListener("click", (e) => {
    const link = e.target.closest(".map-link,.walk-link");
    if (link) {
      e.preventDefault();
      fullscreen(true);
    }
  });
  // A touch is a preview. Scrolling, cancelling or releasing clears the tint.
  let pressed;
  function release() {
    pressed?.classList.remove("pressed");
    pressed = null;
  }
  document.addEventListener("pointerdown", (event) => {
    release();
    pressed = event.target.closest(".trip,.walk-card,.directory");
    pressed?.classList.add("pressed");
  });
  for (const type of ["pointerup", "pointercancel", "blur", "scroll"])
    window.addEventListener(type, release);

  const dialog = get("#pin-dialog");
  const note = get("#pin-note");
  const confirm = get("#confirm-pin");
  const tabs = { origin: get("#from-pin"), destination: get("#to-pin") };
  const pins = {};
  const fields = form.elements;
  let map, field, draft, marker, request = 0;
  const engine = pinEngine(cityAtlas);
  const point = (key) => pins[key] || cityAtlas.stops[key].slice(0, 2);
  function label(p) {
    let best = Infinity, name;
    for (const place of cityAtlas.places) {
      const d = map.distance(p, place.point);
      if (d < best) {
        best = d;
        name = place.name;
      }
    }
    return best < 450 ? "Near " + name : p.map(n => n.toFixed(4)).join(", ");
  }
  function describe() {
    const p = draft[field];
    const snap = engine.snap(p);
    const valid = snap.gap <= 150;
    confirm.disabled = !valid || map.distance(draft.origin, draft.destination) < 10;
    tabs[field].querySelector("strong").textContent = label(p);
    note.textContent = !valid ? "Outside coverage. Choose a point closer to a street."
      : confirm.disabled ? "Choose two different locations." : "Green lines · Jeepney routes";
  }
  function select(name) {
    if (field && field !== name && engine.snap(draft[field]).gap > 150) return;
    request++;
    field = name;
    const other = field === "origin" ? "destination" : "origin";
    dialog.dataset.field = field;
    for (const key of Object.keys(tabs)) {
      tabs[key].setAttribute("aria-pressed", String(key === field));
      tabs[key].querySelector("strong").textContent = label(draft[key]);
    }
    marker?.remove();
    marker = L.circleMarker(draft[other], {
      weight: 3, color: "white", fillColor: other === "origin" ? "#008368" : "#ed5639",
      fillOpacity: 1, radius: 9,
    }).bindTooltip(other === "origin" ? "From" : "Destination", {permanent: true}).addTo(map);
    map.setView(draft[field], Math.max(15, map.getZoom() || 15), { animate: false });
    describe();
  }
  get("#open-pins").onclick = () => {
    field = null;
    draft = Object.fromEntries(Object.keys(tabs).map(k => [k, point(fields[k].value)]));
    dialog.showModal();
    if (!map) {
      map = L.map("pin-map", {
        attributionControl: false, zoomControl: false, minZoom: 11, maxZoom: 19,
        maxBounds: [[10.65,122.41],[10.85,122.63]], maxBoundsViscosity: 1,
      });
      map.corridors = data.nodes.filter(n => n.path.length).map(({path}) => ({
        path, bounds: L.latLngBounds(path),
      }));
      L.control.zoom({ position: "topright" }).addTo(map);
      addBasemap(map);
      map.on("click", e => {
        request++;
        map.panTo(e.latlng, { animate: false });
      });
      map.on("movestart", () => { confirm.disabled = true; });
      map.on("dragstart", () => { request++; });
      map.on("moveend", () => {
        if (!field || !dialog.open) return;
        const {lat, lng} = map.getCenter();
        draft[field] = [lat, lng];
        describe();
      });
    }
    map.invalidateSize({ animate: false });
    select("origin");
  };
  for (const key of Object.keys(tabs)) tabs[key].onclick = () => select(key);
  dialog.querySelector(".close").onclick = () => dialog.close();
  dialog.onclose = () => { request++; };
  get("#locate").onclick = () => {
    const id = ++request;
    const fail = () => {
      if (request === id) note.textContent = "Location unavailable. Choose a point on the map.";
    };
    if (!navigator.geolocation) return fail();
    note.textContent = "Finding location…";
    navigator.geolocation.getCurrentPosition(({coords}) => {
      if (request !== id) return;
      const p = [coords.latitude, coords.longitude];
      if (engine.snap(p).gap > 150) {
        note.textContent = "Location outside the mapped area.";
        return;
      }
      map.setView(p, 16, {animate:false});
      note.textContent = "Location accuracy ±" + Math.round(coords.accuracy) + " m";
    }, fail, {enableHighAccuracy:true,timeout:15000,maximumAge:15000});
  };
  confirm.onclick = () => {
    // Keep an untouched destination (or start) as the exact landmark the
    // rider selected. Converting both to pins could add an unwanted last walk.
    const changed=Object.keys(tabs).filter(name=>map.distance(draft[name],point(fields[name].value))>3);
    if(!changed.length) changed.push(field);
    for (const name of changed) {
      const p = draft[name], key = "pin-" + (Object.keys(pins).length+1);
      pins[key] = p;
      for (const k of Object.keys(tabs)) {
        fields[k].add(new Option("Pin · " + label(p), key));
      }
      fields[name].value = key;
      fields[name].dispatchEvent(new Event("change"));
    }
    dialog.close();
    fullscreen(false);
    form.requestSubmit();
  };
  return {
    plan: query => !query.line && (pins[query.origin] || pins[query.destination])
      ? engine.plan(data, query, pins) : null,
    nearby: (query, trips) => engine.nearby(data, query, trips, rankWalks),
  };
}
