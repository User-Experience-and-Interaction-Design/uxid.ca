/* =====================================================================
   The deadlines page's logic, apart from drawing: the milestones of one
   submission, and the "Needs action" lists (what is due soon, and which
   passed deadlines still have students on them).

   Lanes are the chart's rows: {track, kind, dl, abs, notif, notifLabel,
   cr, crLabel, steps: [{d, type, label}]}, with Date objects at local
   midnight. Plain functions, no DOM. Exposed as window.UXIDDeadlines in
   the browser and as module.exports for the node tests.
   ===================================================================== */
(function (root) {
    "use strict";

    // Same-day milestones in the order they are handed in.
    var NODE_ORDER = { internal: 0, loi: 1, abs: 2, dl: 3, notif: 4, revision: 5, cr: 6 };

    // Every milestone of one submission, in date order: internal deadlines,
    // notice of intent, abstract, the deadline itself, notifications, a
    // second-round revision, camera-ready.
    function nodesOf(L) {
        var out = [];
        if (L.abs) { out.push({ d: L.abs, type: "abs", label: "Abstract" }); }
        out.push({ d: L.dl, type: "dl",
                   label: L.dlLabel || (L.kind === "grant" ? "Application deadline" : "Submission deadline") });
        if (L.notif) { out.push({ d: L.notif, type: "notif", label: L.notifLabel || "Notification" }); }
        if (L.cr) { out.push({ d: L.cr, type: "cr", label: L.crLabel || "Camera-ready" }); }
        (L.steps || []).forEach(function (st) { out.push(st); });
        return out.sort(function (a, b) { return a.d - b.d || NODE_ORDER[a.type] - NODE_ORDER[b.type]; });
    }

    // The row is closed once its last thing to hand in has passed.
    function lastDue(L) {
        return nodesOf(L).filter(function (n) { return n.type !== "notif" && n.type !== "cr"; })
            .reduce(function (m, n) { return n.d > m ? n.d : m; }, L.dl);
    }

    // Closed once its last thing to hand in has passed, unless an open
    // to-do (say, extra material a funder asked for) is still waiting.
    function isClosed(L, today) {
        return lastDue(L) < today && !(L.steps || []).some(function (st) { return st.open; });
    }

    // Calendar days, so a DST change never moves a date off midnight.
    function addDays(date, n) {
        return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);
    }

    function dayDiff(a, b) {
        return Math.round((Date.UTC(a.getFullYear(), a.getMonth(), a.getDate()) -
                           Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())) / 86400000);
    }

    function relDays(date, today) {
        var n = dayDiff(date, today);
        if (n === 0) { return "today"; }
        if (n === 1) { return "tomorrow"; }
        if (n === -1) { return "yesterday"; }
        return n > 0 ? "in " + n + " days" : -n + " days ago";
    }

    // Results-type dates: notifications, camera-ready and registration
    // (registration steps are typed "cr"). They only matter for rows someone
    // here is on; dates to hand something in always do.
    var RESULTS = { notif: 1, cr: 1 };
    // Dates to hand something in. Once a row is marked `status: "submitted"`
    // these are done, unless a step is still open (a fix the funder asked for).
    var HAND_IN = { internal: 1, loi: 1, abs: 1, dl: 1 };

    // Every milestone from today through the window's last day (a deadline
    // due today is still open), with the group and lane it belongs to.
    // ours(lane), when given, says whether anyone here is on that row; rows
    // nobody is on keep their hand-in dates but not their results.
    function upcoming(groups, today, days, ours) {
        var end = addDays(today, days), out = [];
        groups.forEach(function (g) {
            g.lanes.forEach(function (L) {
                if (!L.dl) { return; }
                var skipResults = ours ? !ours(L) : false;
                var handedIn = L.status === "submitted";
                nodesOf(L).forEach(function (n) {
                    if (skipResults && RESULTS[n.type]) { return; }
                    if (handedIn && HAND_IN[n.type] && !n.open) { return; }
                    if (n.d >= today && n.d <= end) {
                        out.push({ d: n.d, type: n.type, label: n.label, group: g, lane: L });
                    }
                });
            });
        });
        return out.sort(function (a, b) { return a.d - b.d || NODE_ORDER[a.type] - NODE_ORDER[b.type]; });
    }

    // Steps marked `open` are to-dos nobody has reported done yet (say, an
    // ethics application not yet submitted). Once their date has passed
    // they stay on the panel as overdue, oldest first, instead of dropping
    // off like other past dates.
    function overdue(groups, today) {
        var out = [];
        groups.forEach(function (g) {
            g.lanes.forEach(function (L) {
                (L.steps || []).forEach(function (st) {
                    if (st.open && st.d < today) {
                        out.push({ d: st.d, type: st.type, label: st.label, group: g, lane: L });
                    }
                });
            });
        });
        return out.sort(function (a, b) { return a.d - b.d; });
    }

    // The grants on the chart in three lists: in progress (deadline still
    // ahead), submitted and waiting (deadline passed, or marked `status:
    // "submitted"`), and planned (marked
    // `status: "planned"` in the data: not started yet). Each comes with the
    // next date ahead and any overdue to-dos. Grants with an overdue to-do
    // come first, then by next date; one with nothing ahead goes last.
    function grantBoard(groups, today) {
        var out = { progress: [], waiting: [], planned: [] };
        groups.forEach(function (g) {
            g.lanes.forEach(function (L) {
                if (L.kind !== "grant" || !L.dl) { return; }
                var handedIn = L.status === "submitted";
                var next = nodesOf(L).filter(function (n) {
                    return n.d >= today && !(handedIn && HAND_IN[n.type] && !n.open);
                })[0] || null;
                var late = (L.steps || []).filter(function (st) { return st.open && st.d < today; });
                var where = L.status === "planned" ? "planned"
                          : L.status === "submitted" || L.dl < today ? "waiting" : "progress";
                out[where].push({ group: g, lane: L, next: next, late: late });
            });
        });
        function when(x) { return x.next ? x.next.d.getTime() : Infinity; }
        function order(a, b) { return (b.late.length > 0) - (a.late.length > 0) || when(a) - when(b); }
        out.progress.sort(order);
        out.waiting.sort(order);
        out.planned.sort(order);
        return out;
    }

    function isoDate(iso) { return iso ? new Date(iso + "T00:00:00") : null; }

    // Assignments whose deadline has passed (before today) and that nobody
    // has closed out yet: one entry per deadline, earliest first.
    function closeOut(items, today) {
        var byKey = {}, out = [];
        items.forEach(function (it) {
            var dl = isoDate(it.dl);
            if (it.state || !dl || !(dl < today)) { return; }
            var e = byKey[it.key];
            if (!e) {
                e = byKey[it.key] = { key: it.key, venue: it.venue, track: it.track, dl: dl, items: [] };
                out.push(e);
            }
            e.items.push(it);
        });
        return out.sort(function (a, b) {
            return a.dl - b.dl || (a.venue < b.venue ? -1 : a.venue > b.venue ? 1 : 0);
        });
    }

    // The compact chart: every row in one of three blocks (grants; papers,
    // posters and short papers; ethics), open rows first by the next date to
    // hand something in, then closed rows by deadline.
    var SECTIONS = [{ key: "grant", title: "Grants" }, { key: "paper", title: "Papers" }, { key: "ethics", title: "Ethics" }];
    var SECTION_OF = { grant: "grant", paper: "paper", short: "paper", ethics: "ethics" };
    var NEXT_TYPES = { internal: 1, loi: 1, abs: 1, dl: 1, revision: 1 };
    function nextHandIn(L, today) {
        var n = nodesOf(L).filter(function (x) { return NEXT_TYPES[x.type] && x.d >= today; })[0];
        return n ? n.d : L.dl;
    }
    function compactSections(groups, today) {
        var by = {};
        SECTIONS.forEach(function (s) { by[s.key] = []; });
        groups.forEach(function (g) {
            g.lanes.forEach(function (L) {
                var key = SECTION_OF[L.kind] || "paper";
                var closed = isClosed(L, today);
                by[key].push({ group: g, lane: L, closed: closed, at: closed ? L.dl : nextHandIn(L, today) });
            });
        });
        return SECTIONS.filter(function (s) { return by[s.key].length; }).map(function (s) {
            var rows = by[s.key].sort(function (a, b) { return (a.closed - b.closed) || (a.at - b.at); });
            return { key: s.key, title: s.title, rows: rows };
        });
    }

    // How close a date is, for colouring a deadline: "soon" within two weeks
    // (today counts), "near" within 30 days, "" otherwise or once it has passed.
    function urgency(date, today) {
        var n = dayDiff(date, today);
        return n < 0 ? "" : n <= 14 ? "soon" : n <= 30 ? "near" : "";
    }

    var D = {
        NODE_ORDER: NODE_ORDER, nodesOf: nodesOf, lastDue: lastDue, isClosed: isClosed, addDays: addDays, relDays: relDays,
        upcoming: upcoming, overdue: overdue, grantBoard: grantBoard, closeOut: closeOut,
        compactSections: compactSections, urgency: urgency
    };
    if (typeof module === "object" && module.exports) { module.exports = D; } else { root.UXIDDeadlines = D; }
})(typeof window !== "undefined" ? window : globalThis);
