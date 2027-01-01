"use strict";

// Draw only features inside the viewport. Geometry and labels share the
// Leaflet projection with the route, without requesting any network tiles.
const cityAtlas = (() => {
  const data = JSON.parse(document.querySelector("#atlas").textContent);
  const points = data.points.map(([a, b]) => [10 + a / 1e5, 122 + b / 1e5]);
  const districts = [
    [10.824, 122.531, "Santa Barbara"],
    [10.779, 122.466, "San Miguel"],
    [10.694, 122.478, "Oton"],
    [10.786, 122.589, "Leganes"],
    [10.757, 122.537, "Pavia"],
    [10.726, 122.558, "Jaro"],
    [10.717, 122.537, "Mandurriao"],
    [10.711, 122.572, "La Paz"],
    [10.698, 122.543, "Molo"],
    [10.696, 122.569, "City Proper"],
    [10.686, 122.518, "Arevalo"],
    [10.705, 122.585, "Lapuz"],
  ];
  const priority =
    "sm festive jaro molo cpu tagbak leganes wvsu libertad robpavia gtpavia isatu ungka villa doctors wvmc capitol plazapaz mandurriao ceres upv iloicon market".split(
      " ",
    );
  const short = {
    cpu: "CPU",
    wvsu: "WVSU",
    jb: "JBLFMU",
    robpavia: "Robinsons Pavia",
    festive: "Festive Walk",
    upv: "UP Visayas",
    sanag: "San Agustin",
    wvmc: "Western Visayas Medical Center",
    iloicon: "Iloilo Convention Center",
    leganes: "Leganes Plaza",
  };
  const places = Object.entries(data.stops)
    .map(([code, [lat, lon, name]]) => {
      const key = code.slice(2);
      return {
        point: [lat, lon],
        name: short[key] || name.split(" / ")[0],
        rank: priority.indexOf(key),
      };
    })
    .sort((a, b) => (a.rank < 0 ? 999 : a.rank) - (b.rank < 0 ? 999 : b.rank));
  const features = [
    ...data.shapes.map(([kind, line]) => [kind, "", line]),
    ...data.roads.sort((a, b) => a[0] - b[0]),
  ].map(([kind, name, line]) => {
    let west = 180,
      east = -180,
      north = -90,
      south = 90;
    for (const i of line) {
      const [a, b] = points[i];
      west = Math.min(west, b);
      east = Math.max(east, b);
      north = Math.max(north, a);
      south = Math.min(south, a);
    }
    return { kind, name, line, west, east, north, south };
  });
  return {
    points,
    stops: data.stops,
    edges: data.edges,
    pickupRoads: data.pickupRoads,
    roads: data.roads,
    features,
    districts,
    places,
  };
})();

function addBasemap(map) {
  const pane = map.createPane("atlas");
  pane.style.zIndex = 210;
  pane.style.pointerEvents = "none";
  const canvas = L.DomUtil.create(
    "canvas",
    "atlas-art leaflet-zoom-hide",
    pane,
  );
  const labels = L.DomUtil.create(
    "div",
    "atlas-labels leaflet-zoom-hide",
    pane,
  );
  map.attributionControl?.addAttribution("© OpenStreetMap contributors");
  const mobile = document.documentElement.classList.contains("android");
  let frame;
  function draw() {
    const { x: w, y: h } = map.getSize();
    if (!w || !h) return;
    const pos = map.containerPointToLayerPoint([0, 0]);
    L.DomUtil.setPosition(canvas, pos);
    L.DomUtil.setPosition(labels, pos);
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = w * ratio;
    canvas.height = h * ratio;
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    const ctx = canvas.getContext("2d");
    ctx.scale(ratio, ratio);
    const z = map.getZoom(),
      bounds = map.getBounds(),
      dark = document.documentElement.dataset.bsTheme === "dark";
    const colors = mobile
      ? dark
        ? ["#32454c", "#405862", "#62818b", "#8d9390"]
        : ["#d4dede", "#fff", "#fff", "#ffda8d"]
      : dark
        ? ["#294048", "#344f56", "#456067", "#587279"]
        : ["#dce6e4", "#d3dfdd", "#c2d3d2", "#afc4c3"];
    const names = [],
      pts = cityAtlas.points;
    const project = (p) => map.latLngToContainerPoint(p);
    ctx.lineCap = ctx.lineJoin = "round";
    for (const {
      kind: k,
      name,
      line,
      west,
      east,
      north,
      south,
    } of cityAtlas.features) {
      if (
        west > bounds.getEast() ||
        east < bounds.getWest() ||
        north < bounds.getSouth() ||
        south > bounds.getNorth()
      )
        continue;
      if (
        (k === 0 && z < 16) ||
        (k === 1 && z < (mobile ? 13 : 14)) ||
        (k === 2 && z < 12)
      )
        continue;
      const fill = k === "park" || k === "water";
      ctx.beginPath();
      let best = 0,
        mid;
      let prev;
      for (const id of line) {
        const p = project(pts[id]);
        if (!prev) ctx.moveTo(p.x, p.y);
        else {
          ctx.lineTo(p.x, p.y);
          if (name && z >= 13) {
            const size = p.distanceTo(prev);
            if (size > best) {
              best = size;
              mid = p.add(prev).divideBy(2);
            }
          }
        }
        prev = p;
      }
      if (fill) {
        if (line[0] !== line.at(-1)) continue;
        ctx.fillStyle =
          k === "park"
            ? dark
              ? "#204c43"
              : "#c6e4cc"
            : dark
              ? "#205473"
              : "#a9d8ef";
        ctx.fill();
      } else {
        ctx.strokeStyle =
          k === "river" ? (dark ? "#28658b" : "#9acfe9") : colors[k];
        ctx.lineWidth =
          k === "river"
            ? Math.min(20, 3 * Math.pow(2, z - 13))
            : Math.max(0.8, (k + 1) * Math.max(0.4, (z - 10) / 7));
        if (mobile && typeof k === "number") {
          ctx.lineWidth *= k > 1 ? 2.1 : 1.55;
          if (k >= 2) {
            ctx.save();
            ctx.strokeStyle = dark ? "#26383e" : "#cdd9dc";
            ctx.lineWidth += 1.8;
            ctx.stroke();
            ctx.restore();
          }
        }
        ctx.stroke();
      }
      if (mid && best > 16) names.push({ mid, name, k, best });
    }
    if (map.corridors) {
      ctx.beginPath();
      for (const segment of map.corridors) {
        if (!bounds.intersects(segment.bounds)) continue;
        const path = segment.path;
        path.forEach((point, i) => {
          const p = project(point);
          if (i) ctx.lineTo(p.x, p.y);
          else ctx.moveTo(p.x, p.y);
        });
      }
      ctx.lineWidth = 3;
      ctx.strokeStyle = dark ? "#62efcb99" : "#00836f88";
      ctx.stroke();
    }
    labels.replaceChildren();
    const taken = [
      [w - 56, 0, w, 146],
      [0, h - 24, w, h],
      [0, 0, 132, 50],
    ];
    for (const point of map.tripPoints || []) {
      const p = project(point);
      taken.push([p.x - 9, p.y - 9, p.x + 9, p.y + 9]);
    }
    let last;
    for (const point of map.tripPath || []) {
      const p = project(point);
      const steps = last
        ? Math.min(100, Math.ceil(last.distanceTo(p) / 10))
        : 1;
      for (let i = 1; i <= steps; i++) {
        const at = last ? last.add(p.subtract(last).multiplyBy(i / steps)) : p;
        if (at.x >= 0 && at.x < w && at.y >= 0 && at.y < h)
          taken.push([at.x - 6, at.y - 6, at.x + 6, at.y + 6]);
      }
      last = p;
    }
    const seen = new Set();
    function label(p, name, type) {
      if (seen.has(name)) return;
      const clipped = name
        .replace("Benigno S. Aquino Jr. Ave", "Diversion Rd")
        .replace("Central Philippine University", "CPU");
      if (clipped.length > 32) return;
      ctx.font = (type === "district" ? "bold 13px" : "600 11px") + " Arial";
      const width = ctx.measureText(clipped).width + 18;
      const x = p.x - width / 2,
        y = p.y - 10;
      if (x < 4 || y < 3 || x + width > w - 4 || y + 21 > h - 4) return;
      if (
        taken.some(
          ([l, t, r, b]) => x < r && x + width > l && y < b && y + 21 > t,
        )
      )
        return;
      const node = L.DomUtil.create("span", type, labels);
      node.style.left = p.x + "px";
      node.style.top = p.y + "px";
      node.textContent = clipped;
      taken.push([x - 7, y - 6, x + width + 7, y + 26]);
      seen.add(name);
    }
    if (z < 14)
      for (const [a, b, n] of cityAtlas.districts)
        for (const shift of [
          [0, 0],
          [0, -30],
          [-45, 0],
          [45, 0],
          [0, 30],
        ])
          label(project([a, b]).add(shift), n.toUpperCase(), "district");
    if (z >= 12)
      for (const place of cityAtlas.places) {
        if (place.rank < 0 && z < 15) continue;
        const p = project(place.point);
        if (p.x < 0 || p.y < 0 || p.x > w || p.y > h) continue;
        ctx.fillStyle = dark ? "#7fcebf" : "#428378";
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
        ctx.fill();
        label(p.add([0, 17]), place.name, "place");
      }
    for (const n of names.sort((a, b) => b.k - a.k || b.best - a.best)) {
      if (z < 14 && n.k < 3) continue;
      label(
        n.mid,
        n.name
          .replace("Street", "St")
          .replace("Avenue", "Ave")
          .replace("Road", "Rd"),
        "street",
      );
    }
  }
  function refresh() {
    if (!pane.isConnected) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  }
  const observer = new MutationObserver(refresh);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-bs-theme"],
  });
  map.on("moveend resize routechange", refresh);
  // Leaflet translates the existing canvas during a drag. Refresh the
  // exposed edges periodically without rebuilding every label each frame.
  if (mobile) map.on("move", L.Util.throttle(refresh, 90));
  map.on("unload", () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
  });
  if (map._loaded) refresh();
}
