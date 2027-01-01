"use strict";

// The downloaded file and Android app already have this graph. Online searches
// fetch it once per cache period without sending the user's trip to this endpoint.
const onlineOrder = document.querySelector("form.order");
if (onlineOrder && document.querySelector("#nearby")) {
  const params = Object.fromEntries(new FormData(onlineOrder));
  fetch("/nearby-network/")
    .then((response) => {
      if (!response.ok) throw new Error("Could not load nearby rides");
      return response.json();
    })
    .then((data) => showNearby(data, params, findTrips(data, params)))
    .catch(() => {
      const box = document.querySelector("#nearby");
      box.hidden = false;
      box.textContent = "Nearby rides unavailable. Try the offline planner.";
    });
}

function showNearby(data, query, trips, offers = nearbyTrips(data, query, trips)) {
  const panel = document.querySelector("#nearby");
  panel.replaceChildren();
  panel.hidden = !!query.line || !trips.length;
  if (panel.hidden) return;
  panel.classList.toggle("no-walk", !offers.length);
  if (!offers.length) {
    const covered = data.walks[query.origin]?.some(
      (link) => link.code !== query.destination,
    );
    panel.textContent = covered
      ? "Nearby rides · No cheaper or new direct ride found within a 1 km walk."
      : "Nearby rides · No mapped walk to another pickup within 1 km.";
    return;
  }

  const money = (n) =>
    n === null ? "Fare unavailable" : "₱" + (n / 100).toFixed(2);
  const text = (value) => {
    const el = document.createElement("span");
    el.textContent = value;
    return el.innerHTML;
  };
  const start = trips[0].legs[0].stops[0].name;
  const title = document.createElement("div");
  title.className = "walk-title";
  title.innerHTML = `<h3><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="14" cy="4" r="2"/><path d="m5 12 2-4 5-1 4 5h3m-7-4-2 6 5 2 2 6m-7-8-1 5-4 3"/></svg> Nearby rides</h3>
    <label>Max walk <select aria-label="Maximum walk"><option value="300">300 m</option><option value="500">500 m</option><option value="1000" selected>1 km</option></select></label>`;
  const list = document.createElement("div");
  panel.append(title, list);
  const limit = title.querySelector("select");
  try {
    const saved = localStorage.getItem("jeeplink-walk-limit");
    if (["300", "500", "1000"].includes(saved)) limit.value = saved;
  } catch {}

  function render() {
    if (list.querySelector("[open]")) restoreTrip?.();
    list.replaceChildren();
    const visible = offers.filter((o) => o.walk.meters <= Number(limit.value));
    if (!visible.length) {
      list.textContent =
        "No cheaper ride or new direct route within this distance.";
      return;
    }
    for (const option of visible) {
      const { walk, ride, saved, base, skipsTransfer } = option;
      const stop = ride.legs[0].stops[0].name;
      const savings =
        saved > 0
          ? "Save " + money(saved)
          : saved === 0
            ? "Same fare"
            : saved < 0
              ? money(-saved) + " more"
              : "";
      const label = [
        skipsTransfer
          ? "Skip transfer"
          : ride.legs.length === 1
            ? "Direct"
            : "1 transfer",
        savings,
      ]
        .filter(Boolean)
        .join(" · ");
      const legs = ride.legs.map((leg, i) => {
        const { route, stops } = leg;
        return `<p><strong>${i ? "Change" : "Board"} at ${text(stops[0].name)}</strong><br>
          ${text(route.line)} · ${text(route.sign)} · ${money(leg.price)}<br>
          Toward ${text(leg.terminal)} · Get off at ${text(stops.at(-1).name)}</p>`;
      });
      const distance = Math.max(10, Math.round(walk.meters / 10) * 10);
      const lines = ride.legs.map((l) => text(l.route.line)).join(" → ");
      const card = document.createElement("details");
      card.className = "walk-card";
      card.innerHTML = `<summary>
        <span class="walk-benefit">${label}</span>
        <strong>Walk to ${text(stop)}</strong>
        <span>~${distance} m · ${Math.ceil(walk.meters / 75)} min · Route ${lines} · ${money(ride.total)}</span>
        <svg class="chevron"><use href="#down"/></svg>
      </summary>
      <div class="walk-guide">
        ${base !== null ? `<p>Lowest fare from ${text(start)} · <b>${money(base)}</b></p>` : ""}
        ${legs.join("")}
        <p>Walks and fares are estimates. Wait off the road for the indicated jeepney or modern PUJ where loading is allowed.</p>
        <a href="#map" class="walk-link">View walk &amp; ride on map</a>
      </div>`;
      const preview = () => {
        list.querySelectorAll(".walk-card[open]").forEach((other) => {
          if (other !== card) other.open = false;
        });
        previewWalk?.(option);
      };
      // Select immediately. A pending toggle from the default trip must not
      // take the map back after a search and a quick tap on a nearby option.
      card.querySelector("summary").onclick = (event) => {
        event.preventDefault();
        card.open = !card.open;
        if (card.open) preview();
        else restoreTrip?.();
      };
      card.querySelector("a").onclick = preview;
      list.append(card);
    }
  }
  limit.onchange = () => {
    try {
      localStorage.setItem("jeeplink-walk-limit", limit.value);
    } catch {}
    render();
  };
  render();
}
