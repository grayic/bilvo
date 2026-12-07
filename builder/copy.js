// The "Get a copy" page of a copy link (copy.html, copylink.py, 2026-11-12)
(function () {
  const C = window.GSCOPY || {}, P = window.P || "", $ = (id) => document.getElementById(id);
  $("cpName").textContent = C.name || "Website";
  document.title = "Get a copy of " + (C.name || "this site") + " · Bilvo";
  if (C.thumb) {
    const im = $("cpImg"); im.alt = "A picture of " + (C.name || "the site");
    im.onload = () => { im.hidden = false; $("cpPh").hidden = true; }; im.onerror = () => { im.hidden = true; };
    im.src = P + "/c/" + encodeURIComponent(C.token) + "/thumb.webp";
  }
  const go = $("cpGo"), msg = (t, bad) => { const m = $("cpMsg"); m.hidden = !t; m.textContent = t || ""; m.classList.toggle("bad", !!bad); };
  if (!C.token) { const m = location.pathname.match(/\/c\/([A-Za-z0-9_-]{30,64})/); if (m) C.token = m[1]; }   // the link itself, if the page's details are missing
  if (C.own) $("cpSub").textContent = "This is your site. A copy is added to your sites as a new draft.";
  if (!C.signed_in) {
    go.textContent = "Sign in to get a copy";
    $("cpSub").textContent = "Get your own copy to edit. Sign in or make a free account first.";
    go.onclick = () => { location.href = P + "/"; };
    return;
  }
  if (C.allowed === false) { go.hidden = true; msg("Getting a copy from a link isn't open for your account yet. It's coming soon."); return; }
  let done = null; try { done = sessionStorage.getItem("gsw_copied_" + C.token); } catch (e) {}
  if (done) {                     // this tab already made a copy from this link (Back, reload): say so instead of a fresh button
    msg("You already got a copy of this site. It's in your sites.");
    go.textContent = "Open my sites"; go.onclick = () => { location.href = P + "/"; };
    const again = document.createElement("button"); again.type = "button"; again.className = "cp-btn"; again.textContent = "Get another copy";
    again.onclick = () => { try { sessionStorage.removeItem("gsw_copied_" + C.token); } catch (e) {} location.reload(); };
    go.after(again); return;
  }
  let busy = false;
  go.onclick = async () => {
    if (busy) return; busy = true; msg("");
    go.disabled = true; go.innerHTML = '<span class="spin" aria-hidden="true"></span> Copying…';
    const slow = setTimeout(() => msg("Still copying. A site with lots of photos takes a minute."), 8000);
    let r = null, d = {};
    try { r = await fetch(P + "/api/copy/" + encodeURIComponent(C.token), { method: "POST", credentials: "same-origin", headers: { "X-GSW": "1", "Content-Type": "application/json" }, body: "{}" });
      d = await r.json().catch(() => ({})); } catch (e) { r = null; }
    clearTimeout(slow);
    if (r && r.ok && d.ok) {
      msg("Done. Opening " + (d.name || "your copy") + "…");
      try { sessionStorage.setItem("gsw_tab_site", d.id); } catch (e) {}
      try { sessionStorage.setItem("gsw_copied_" + C.token, d.id); } catch (e) {}
      location.replace(P + "/" + (d.opened ? "#/site" : ""));     // replace: Back doesn't return to a live button and copy again
      return;
    }
    // no answer, or the server/proxy gave up (a big site can take minutes): the copy may still be made. Never invite a second one.
    if (!r || ((r.status === 502 || r.status === 504 || r.status === 524) && !d.error)) {
      go.textContent = "Open my sites"; go.disabled = false; go.onclick = () => { location.href = P + "/"; };
      return msg("This is taking longer than usual. Your copy may still be on its way: check your sites in a minute before trying again.");
    }
    busy = false; go.disabled = false; go.textContent = "Get a copy";
    if (r && r.status === 401) { go.textContent = "Sign in to get a copy"; go.onclick = () => { location.href = P + "/"; }; return msg("Please sign in again, then try.", true); }
    const full = d && d.error === "plan_limit" && d.limit !== "own_ai" && !d.reconnect;       // plan full: short words, the button does the rest
    msg(full ? "Your plan has no room for another project. Delete one you don't need, or upgrade." : ((d && d.message) || "Couldn't make the copy. Please try again."), true);
    if (d && d.error === "plan_limit") { const p = $("cpPlans"); p.hidden = false; if (d.pricing && /^https:\/\//.test(d.pricing)) p.href = d.pricing; }
    if (d && d.error === "gone") go.hidden = true;
  };
})();
