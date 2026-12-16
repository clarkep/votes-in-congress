// app state
var st = {
    // set to true during the first run of congress_main, after callbacks have been set up.
    initialized: false,
    chamber_svg: null,
    // xx raw data, mostly for debugging
    rollcalls: null,
    votes: null,
    members: null,
    // processed: seats are assigned per rollcall, see load_rollcall
    chamber: null,
    // element of seat with the popup open
    over_seat: null,
    // seat whose popup was closed with escape
    closed_seat: null,
    // ICPSR IDs, shared across rollcalls and congresses, and kept in localStorage. Loaded in main:
    // the constants that the loading needs are not defined yet here.
    starred_members: [],
    // currently placed member labels, each is from make_member_label.
    member_labels: [],
    // pointerType of the last press in the chamber: "mouse", "touch" or "pen"
    chamber_pointer_type: null,
    // pending while the mouse is in the popup's safe zone, see chamber_mousemove
    safe_zone_timer: null,
    // counts calls to fetch_congress_run_main, so that a fetch that was overtaken is dropped
    fetch_seq: 0,
    cur_rollcall_button: null,
    // Search indices. null: not loaded (yet), false: failed to load.
    member_index: null,
    rollcall_index: null,
    // The rollcall table shows the search results only while the rollcall search box has the focus
    rollcall_search: false,
    // Search boxes: how many times "more..." was pressed in the active search. Todo: encapsulate
    // this.
    member_more: 0,
    rollcall_more: 0,
};

const HOUSE = 0;
const SENATE = 1;
const N_CONGRESSES = 119;
const SVG_NS = "http://www.w3.org/2000/svg";
const chamber_str = {
    [HOUSE]: "House",
    [SENATE]: "Senate",
}

const cast_codes = {
    0: { name: "Not a Member", action: "not_member" },
    1: { name: "Yea", action: "yea" },
    2: { name: "Paired Yea", action: "skip" }, // Part of a non-voting pair with an opposing member
    3: { name: "Announced Yea", action: "skip" }, // It was announced that this member would have voted yea if present
    4: { name: "Announced Nay", action: "skip" },
    5: { name: "Paired Nay", action: "skip" },
    6: { name: "Nay", action: "nay" },
    7: { name: "Present", action: "skip" },
    8: { name: "Present", action: "skip" },
    9: { name: "Not Voting", action: "skip" }, // Abstention
};

function vote_color(vote_type, party_code) {
    if (vote_type === "skip") {
        return "#999999";
    }
    const info = party_info[party_code] ? party_info[party_code] : party_info[328];
    return info[vote_type];
}

// member columns
const MEM = {
    congress: 0,
    chamber: 1,
    icpsr: 2,
    state_icpsr: 3,
    district_code: 4,
    state: 5,
    party_code: 6,
    occupancy: 7,
    last_means: 8,
    bioname: 9,
    bioguide_id: 10,
    born: 11,
    died: 12,
    nominate_dim1: 13,
    nominate_dim2: 14,
    nominate_log_likelihood: 15,
    nominate_geo_mean_probability: 16,
    nominate_number_of_votes: 17,
    nominate_number_of_errors: 18,
    conditional: 19,
    nokken_pool_dim1: 20,
    nokken_pool_dim2: 21,
    chamber_col_key: 22,
};

// rollcall columns
const RC = {
    congress: 0,
    chamber: 1,
    rollnumber: 2,
    date: 3,
    session: 4,
    clerk_rollnumber: 5,
    majority_requirement: 6,
    yea_count: 7,
    nay_count: 8,
    nominate_mid_1: 9,
    nominate_mid_2: 10,
    nominate_spread_1: 11,
    nominate_spread_2: 12,
    nominate_log_likelihood: 13,
    bill_number: 14,
    vote_result: 15,
    vote_desc: 16,
    vote_question: 17,
    dtl_desc: 18,
};

// vote columns
const VT = {
    congress: 0,
    chamber: 1,
    rollnumber: 2,
    icpsr: 3,
    cast_code: 4,
    prob: 5,
};

const STARRED_MEMBERS_KEY = "starred_members";

/************************************** Utility ***************************************************/

// [1]
function parseCSV(str) {
    const arr = [];
    let quote = false;

    for (let row = 0, col = 0, c = 0; c < str.length; c++) {
        let cc = str[c], nc = str[c+1];  // Current character, next character
        arr[row] = arr[row] || [];
        arr[row][col] = arr[row][col] || '';

        if (cc == '"' && quote && nc == '"') { arr[row][col] += cc; ++c; continue; }

        if (cc == '"') { quote = !quote; continue; }

        if (cc == ',' && !quote) { ++col; continue; }

        if (cc == '\r' && nc == '\n' && !quote) { ++row; col = 0; ++c; continue; }

        if (cc == '\n' && !quote) { ++row; col = 0; continue; }
        if (cc == '\r' && !quote) { ++row; col = 0; continue; }

        arr[row][col] += cc;
    }
    return arr;
}

function degcos(deg) {
  return Math.cos(deg * Math.PI / 180);
}

function degsin(deg) {
    return Math.sin(deg * Math.PI / 180);
}

function degatan2(y, x) {
  return (Math.atan2(y, x)*180) / Math.PI;
}

function xy_in_rect(x, y, rect) {
    return x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
}

function ordinal(i) {
    const normal_endings = [ "th", "st", "nd", "rd", "th", "th", "th", "th", "th", "th"];
    return i.toString() + (((i%100) >= 10 && (i%100) < 20 ) ? "th" : normal_endings[i % 10]);
}

/************************************** Search index **********************************************/

// Search indices are JSON objects of columns:
// { name: [values...], ... } with the most recent congress first.
//   search_members: congress, chamber, icpsr, bioname, party_code, state (one entry per member per
//     congress)
//   search_rollcalls: congress, chamber, rollnumber, date, vote_result, bill_number, vote_question,
//     vote_desc, dtl_desc
//
// Matching is done by uFuzzy (https://github.com/leeoniya/uFuzzy)

const MAX_GLOBAL_MEMBER_RESULTS = 50;
const MAX_GLOBAL_ROLLCALL_RESULTS = 100;

async function fetch_json_gz(url) {
    return JSON.parse(new TextDecoder().decode(await fetch_gz(url)));
}

// Member search may have one typo.
const member_fuzzy = new uFuzzy({ intraMode: 1 });
const rollcall_fuzzy = new uFuzzy();

function fuzzy_filter(uf, hay, needle) {
    // no ranking
    const [idxs] = uf.search(hay, needle, true, 0);
    return idxs ? idxs.sort((a, b) => a - b) : [];
}

// Returns a map: index in hay -> matched ranges, for fuzzy_highlight. The best matches are first.
// idxs: optional result of fuzzy_filter, or a part of it, to get only those matches
function fuzzy_matches(uf, hay, needle, idxs) {
    idxs = idxs ? idxs : fuzzy_filter(uf, hay, needle);
    const matches = new Map();
    if (idxs.length === 0) {
        return matches;
    }
    const [, info, order] = uf.search(hay, needle, true, Infinity, idxs);
    if (info) {
        for (const i of order) {
            matches.set(info.idx[i], info.ranges[i]);
        }
    }
    // uFuzzy gives no ranges for some queries, e.g. with more than 5 terms
    for (const i of idxs) {
        if (!matches.has(i)) {
            matches.set(i, null);
        }
    }
    return matches;
}

// Returns the html of 'text' with ranges marked. The ranges are [start, end, start, end, ...] in
// the searched string, starting at 'offset'.
function fuzzy_highlight(text, ranges, offset=0) {
    const within = [];
    for (let i=0; ranges && i<ranges.length; i+=2) {
        const start = Math.max(ranges[i] - offset, 0);
        const end = Math.min(ranges[i+1] - offset, text.length);
        if (start < end) {
            within.push(start, end);
        }
    }
    return within.length > 0 ? uFuzzy.highlight(text, within) : text;
}

function load_member_index() {
    fetch_json_gz(`${DATA_DIR}/search_members.json.gz`).then(cols => {
        // One entry per member. The first one seen for a member is their last congress.
        const members = new Map();
        for (let i=0; i<cols.icpsr.length; i++) {
            const congress = cols.congress[i], chamber = cols.chamber[i];
            let member = members.get(cols.icpsr[i]);
            if (!member) {
                member = { icpsr: cols.icpsr[i], name: cols.bioname[i],
                           party_code: cols.party_code[i], state: cols.state[i],
                           congress: congress, chamber: chamber,
                           // chamber -> first and last congress there
                           served: {} };
                members.set(member.icpsr, member);
            }
            const served = member.served[chamber];
            if (served) {
                served.first = congress;
            } else {
                member.served[chamber] = { first: congress, last: congress };
            }
        }
        st.member_index = { members: [...members.values()] };
        // the text to search: the names without accents
        st.member_index.hay = st.member_index.members.map(member => uFuzzy.latinize(member.name));
    }).catch(err => {
        console.log(err);
        st.member_index = false;
    }).then(() => {
        // Fill in the results that were waiting for the index
        const input = document.getElementById("search-members-input");
        if (document.activeElement === input && st.chamber) {
            search_members({ target: input });
        }
    });
}

function load_rollcall_index() {
    fetch_json_gz(`${DATA_DIR}/search_rollcalls.json.gz`).then(index => {
        // the text to search: the same text as rollcall_search_text
        index.hay = index.bill_number.map((bill_number, i) =>
            RC_SEARCH_COLS.map(col => index[col][i].trim()).join(" "));
        st.rollcall_index = index;
    }).catch(err => {
        console.log(err);
        st.rollcall_index = false;
    }).then(() => {
        if (rollcall_query() && st.chamber) {
            // the results from the other congresses are added below the ones already showing
            extend_rollcall_table();
        }
    });
}

/************************************** Chamber ***************************************************/

// Returns: sorted array of svg elements in the proper layout, but not assigned.
// Rows fill from the inside out, each starting from the right. If there are more seats than the
// normal layout holds (delegates voting in the House, for example) they wrap onto extra rows at
// the back.
// The seats on the edge of the chamber get edge_dirs: the directions that point straight out of the
// chamber from them, in degrees, for their member labels. That is along the radius for the seats
// with no row behind them, down for the seats at the two ends of a row, and toward the center for
// the seats of the first row, which face the open middle.
function chamber_seats(which_chamber, how_many) {
    let svg = document.querySelector("#chamber");
    let rows, c_r, d_r, r;
    if (which_chamber == HOUSE) {
        rows = [ 22, 25, 31, 34, 38, 41, 43, 45, 47, 53, 56];
        c_r = 7.5;
        d_r = 22;
        r = 130;
    } else {
        rows = [ 16, 18, 20, 22, 24 ];
        c_r = 14;
        d_r = 40;
        r = 170;
    }
    let seats = [];
    let seat_i = 0;
    let capacity = rows.reduce((acc, n) => acc + n, 0);
    while (capacity < how_many) {
        rows.push(rows[rows.length-1] + 3);
        capacity += rows[rows.length-1];
    }
    // Unfilled rows at the back don't count for the size
    while (rows.length > 1 && capacity - rows[rows.length-1] >= how_many) {
        capacity -= rows.pop();
    }
    // The viewBox fits the seats with an even margin. The svg then scales it to fit the smaller
    // of the available width and height, and centers it in the available space.
    const outer_r = r + (rows.length-1)*d_r + c_r;
    const margin = 10;
    const svgWidth = 2*(outer_r + margin);
    const svgHeight = margin + c_r + outer_r + margin;
    svg.setAttribute("viewBox", `0 0 ${svgWidth} ${svgHeight}`);
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    // My: a y coordinate that points up. Transformed with svgHeight-My
    const origin_x = svgWidth / 2; const origin_My = margin + c_r;
    // The last row can stop short of the left end. The row before it has nothing behind it from
    // there on.
    const last_n = how_many - (capacity - rows[rows.length-1]);
    const last_row_end = rows[rows.length-1] > 1 ? (last_n-1) * 180. / (rows[rows.length-1]-1) : 180;
    for (var i=0; i<rows.length && seat_i<how_many; i++) {
        let theta = 0;
        let n = rows[i];
        for (let j=0; j<n && seat_i<how_many; j++) {
            let x = origin_x + r*degcos(theta);
            let My = origin_My + r*degsin(theta);
            let circle = document.createElementNS(SVG_NS, "circle");
            circle.setAttribute("cx", x.toString()); circle.setAttribute("cy", (svgHeight - My).toString());
            circle.setAttribute("r", c_r.toString());
            circle.setAttribute("fill", "#888888");
            circle.setAttribute("stroke", "black");
            circle.setAttribute("class", "seat");
            // XX Spots are ordered by angle, with row as a tie breaker
            circle.order = Math.floor(theta)*rows.length + i;
            circle.setAttribute("order", circle.order.toString());
            const edge_dirs = [];
            if (i === rows.length-1 || (i === rows.length-2 && theta > last_row_end)) {
                edge_dirs.push(theta);
            }
            if (j === 0 || j === n-1) {
                edge_dirs.push(270);
            }
            if (i === 0) {
                edge_dirs.push(theta + 180);
            }
            if (edge_dirs.length) {
                circle.edge_dirs = edge_dirs;
            }
            seats.push(circle);
            theta += 180. / (n-1);
            seat_i += 1;
        }
        r += d_r;
    }
    seats.sort((a, b) => a.order - b.order)
    return seats;
}

// Average first-dimension NOMINATE score of each party's members, keyed by party code. Members
// without a score are left out, and a party with no scored members gets 0.
function party_nominate_means(members) {
    const sums = {};
    for (const mem of members) {
        const party_code = mem[MEM.party_code];
        if (!sums[party_code]) {
            sums[party_code] = { total: 0, n: 0 };
        }
        if (mem[MEM.nominate_dim1] !== "") {
            sums[party_code].total += Number(mem[MEM.nominate_dim1]);
            sums[party_code].n += 1;
        }
    }
    const means = {};
    for (const [party_code, sum] of Object.entries(sums)) {
        means[party_code] = sum.n ? sum.total / sum.n : 0;
    }
    return means;
}

function party_seating_score(chamber, mem) {
    if (Number(mem[MEM.party_code]) === 328) {
        return Number(mem[MEM.nominate_dim1]);
    }
    return chamber.party_nominate[mem[MEM.party_code]];
}

// Seating order: parties by descending average NOMINATE score, then members within a party by
// descending score. Independents are each their own party.
function compare_seating(chamber, a, b) {
    const party_a = a[MEM.party_code];
    const party_b = b[MEM.party_code];
    if (party_a !== party_b) {
        const diff = party_seating_score(chamber, b) - party_seating_score(chamber, a);
        return diff ? diff : Number(party_b) - Number(party_a);
    }
    return Number(b[MEM.nominate_dim1]) - Number(a[MEM.nominate_dim1]);
}

function init_chamber(which_chamber, rollcalls, votes, members) {
    let chamber = { which: which_chamber,
                    rollcall: 1
                };

    chamber.members = members;
    chamber.party_nominate = party_nominate_means(members);
    // width of a vote matrix row
    chamber.n_members = 0;
    for (const mem of members) {
        chamber.n_members = Math.max(chamber.n_members, Number(mem[MEM.chamber_col_key]) + 1);
    }

    // filled in by load_rollcall
    chamber.seats = [];
    chamber.icpsr_to_seat = {};

    chamber.icpsr_to_member = {};
    for (let i=0; i<members.length; i++) {
        let mem = members[i];
        chamber.icpsr_to_member[mem[MEM.icpsr]] = mem;
    }
    chamber.votes = votes;

    chamber.rollcalls = rollcalls;

    return chamber;
}

function draw_chamber(chamber) {
    let svg = document.querySelector("#chamber");
    document.addEventListener("mousemove", chamber_mousemove);
    document.addEventListener("mousedown", chamber_mousedown);
    svg.innerHTML = "";
    for (let i=0; i<chamber.seats.length; i++) {
        svg.appendChild(chamber.seats[i]);
    }
    // filled in by layout_member_labels
    const bars = svg.appendChild(document.createElementNS(SVG_NS, "g"));
    bars.setAttribute("id", "member-label-bars");
}

function dist(x1, y1, x2, y2) {
    return ((x2-x1)**2 + (y2-y1)**2)**0.5;
}

// Back to a seat without a popup. Its size and stroke animate back, see .seat[over] in the css.
function unhighlight_seat(seat_el) {
    seat_el.removeAttribute("over");
}

function close_popup() {
    unhighlight_seat(st.over_seat);
    st.over_seat = null;
    const popup = document.getElementById("member-popup");
    popup.setAttribute("persist", "false");
    popup.style.visibility = "hidden";
}

function show_member_popup(seat_el, persist) {
    if (st.over_seat && st.over_seat !== seat_el) {
        unhighlight_seat(st.over_seat);
    }
    const rect = seat_el.getBoundingClientRect();
    const seat_x = rect.x + rect.width / 2;
    const seat_y = rect.y + rect.height / 2;
    const no_hit_r = 0;
    const popup = document.querySelector("#member-popup");
    const icpsr = seat_el.getAttribute("icpsr");
    const member = st.chamber.icpsr_to_member[icpsr];
    // The content goes in first: the position depends on the popup's height
    update_member_popup_content(popup, member);
    document.getElementById("member-star").setAttribute("aria-pressed", seat_el.hasAttribute("starred"));
    popup.style.setProperty("--party-color", vote_color("yea", member[MEM.party_code]));
    const popup_rect = popup.getBoundingClientRect();
    const parent_rect = popup.parentNode.getBoundingClientRect();
    const parent_x = parent_rect.x;
    const parent_y = parent_rect.y;
    popup.style.visibility = "visible";
    const r = Number(seat_el.getAttribute("r")) * st.chamber_svg.getScreenCTM().a;
    const gap = 12;
    // Viewport coordinates. Centered above the seat, moved over to stay on screen, and below the
    // seat if there is no room above.
    const margin = 4;
    const max_left = document.documentElement.clientWidth - margin - popup_rect.width;
    const left = Math.max(margin, Math.min(seat_x - popup_rect.width / 2.0, max_left));
    let top = seat_y - r - gap - popup.clientHeight;
    if (top < margin) {
        top = seat_y + r + gap;
    }
    popup.style.left = Math.round(left - parent_x)+"px";
    popup.style.top = Math.round(top - parent_y)+"px";
    popup.setAttribute("persist", persist ? "true" : "false");
    // The css lightens the seat's colors from these. It can't read the fill attribute itself.
    seat_el.style.setProperty("--fill", seat_el.getAttribute("fill"));
    seat_el.setAttribute("over", persist ? "persist" : "hover");
    st.over_seat = seat_el;
}

function load_starred_members() {
    // localStorage throws if the browser blocks it, and the value could be anything
    try {
        const ids = JSON.parse(localStorage.getItem(STARRED_MEMBERS_KEY));
        return Array.isArray(ids) ? ids.filter(Number.isInteger) : [];
    } catch (e) {
        return [];
    }
}

function save_starred_members() {
    try {
        localStorage.setItem(STARRED_MEMBERS_KEY, JSON.stringify(st.starred_members));
    } catch (e) {
        // the stars still work for this page load
    }
}

function toggle_seat_star(seat) {
    const icpsr = Number(seat.getAttribute("icpsr"));
    const i = st.starred_members.indexOf(icpsr);
    const starred = i === -1;
    if (starred) {
        st.starred_members.push(icpsr);
    } else {
        st.starred_members.splice(i, 1);
    }
    save_starred_members();
    seat.toggleAttribute("starred", starred);
    if (seat === st.over_seat) {
        document.getElementById("member-star").setAttribute("aria-pressed", starred);
    }
    if (starred) {
        add_member_label(seat);
    } else {
        remove_member_label(seat);
    }
}

// The star button in the popup
function member_star_clicked(event) {
    if (st.over_seat) {
        toggle_seat_star(st.over_seat);
    }
}

function chamber_pointerdown(event) {
    st.chamber_pointer_type = event.pointerType;
}

// Clicking a seat stars or unstars its member. Except for touch, where the tap is what opens the
// popup.
function chamber_clicked(event) {
    if (st.chamber_pointer_type === "touch") {
        return;
    }
    if (event.target.getAttribute("class") === "seat") {
        toggle_seat_star(event.target);
    }
}

// e.g. "AL-3", or just the state for senators, delegates and at-large seats
function member_constituency(member) {
    const district = Number(member[MEM.district_code]);
    const numbered = member[MEM.chamber] === "House" && district >= 1 && district < 98;
    return numbered ? `${member[MEM.state]}-${district}` : member[MEM.state];
}

function update_member_popup_content(popup, member) {
    const party_code = member[MEM.party_code];
    const info = party_info[party_code];
    let party = "";
    if (info) {
        party = `${info.name}<span class="mp-sep"> · </span>`;
    }
    const cast_code = st.chamber.votes[(st.chamber.rollcall-1)*st.chamber.n_members + Number(member[MEM.chamber_col_key])];
    const vote = cast_codes[cast_code].name ? cast_codes[cast_code].name : "Not Voting";
    popup.querySelector(".mp-name").textContent = member[MEM.bioname];
    popup.querySelector(".mp-party").innerHTML = party + member_constituency(member);
    popup.querySelector(".mp-vote").textContent = vote;
}

function result_short(result) {
    if (result.slice(-9)==="Agreed to") {
        return "Agreed to";
    } else if (result.slice(-8)==="Rejected") {
        return "Rejected";
    } else if (result.slice(-6)==="Passed") {
        return "Passed";
    } else if (result.slice(-8)==="Defeated") {
        return "Defeated";
    } else if (result.slice(-9)==="Confirmed") {
        return "Confirmed";
    } else if (result.slice(-13)==="Not Sustained") {
        return "Not Sustained";
    } else if (result.slice(-9)==="Sustained") {
        return "Sustained";
    }
    return null;
}

function badge_text_color(hex) {
    const r = parseInt(hex.slice(1,3), 16);
    const g = parseInt(hex.slice(3,5), 16);
    const b = parseInt(hex.slice(5,7), 16);
    return (r*0.299 + g*0.587 + b*0.114) > 150 ? "black" : "white";
}

function update_chamber_rollcall_info(row) {
    const box = document.getElementById("chamber-rollcall-info");
    const trimmed_billnum = row[RC.bill_number].trim();
    const [year, month, day] = row[RC.date].split("-").map(Number);
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const rc_date = `${months[month-1]} ${day}, ${year}`;
    const trimmed_desc = row[RC.vote_desc].trim();
    const trimmed_dtl = row[RC.dtl_desc].trim();
    // some rollcalls have both descriptions
    const details = [trimmed_desc, trimmed_dtl].filter(Boolean).join(" ");

    box.innerHTML = `<div style='color: #000; flex: 0 0 auto; margin-right: 25px;'>${rc_date} </div><div style='min-width: 0; margin-left: auto;'><div class='rc-desc'><span style='font-weight: 600;'>Vote ${row[RC.rollnumber]}. </span>`
        + (trimmed_billnum ?  `<span style='font-weight: normal;'>${trimmed_billnum} </span>` : "")
        + details
        + ` <span style='font-style: italic;'>${row[RC.vote_question]}</span></div></div>`;
}

function update_vote_summary(rollcall, vote_cmp) {
    const count = document.querySelector("#vote-result");
    let result_str = result_short(rollcall[RC.vote_result]);
    result_str = result_str ? result_str : rollcall[RC.vote_result];
    let result = document.querySelector("#vote-result");
    result.innerHTML = result_str;

    let yea_count = document.querySelector("#yea-count");
    const yea_num = Number(rollcall[RC.yea_count]);
    let maybe_colon = yea_num === 0 ? "" : ":";
    yea_count.innerHTML = `Yea: ${yea_num}`;

    let nay_count = document.querySelector("#nay-count");
    const nay_num = Number(rollcall[RC.nay_count]);
    maybe_colon = nay_num === 0 ? "" : ":";
    nay_count.innerHTML = `Nay: ${nay_num}`;

    const vote_types = ["yea", "nay"];
    const sides = [Object.entries(vote_cmp.yea), Object.entries(vote_cmp.nay)];
    // Breakdowns of the sides
    for (let i=0; i<2; i++) {
        let good_guys = sides[i];
        let text;
        if (good_guys.length) {
            good_guys.sort((e1, e2)=>(e2[1] - e1[1]));
            let parts = [];
            let n_others = 0; // Unknown party, hence "Other"
            for (let j=0; j<good_guys.length; j++) {
                let e = good_guys[j];
                const info = party_info[e[0]];
                if (info) {
                    const color = vote_color(vote_types[i], e[0]);
                    const badge_color = badge_text_color(color);
                    // const border = badge_color === "black" ? "border: 1px solid #404040;" : "";
                    const border = "border: 1px solid #202020;"
                    parts.push(`<span style="background-color:${color};color:${badge_color};border-radius:4px;${border}padding:0 5px" title="${info.name}: ${e[1]}">${info.short}: ${e[1]}</span>`);
                } else {
                    n_others += e[1];
                }
            }
            if (n_others) {
                const color = vote_color(vote_types[i], 328);
                const badge_color = badge_text_color(color);
                const border = "border: 1px solid #202020;"
                parts.push(`<span style="background-color:${color};color:${badge_color};border-radius:4px;${border}padding:0 5px" title="Other: ${n_others}">O: ${n_others}</span>`);
            }
            text =  "(" + parts.join(", ") + ")";
        } else {
            text = "";
        }
        if (i===0) {
            const yea_breakdown = document.querySelector("#yea-breakdown");
            yea_breakdown.innerHTML = text;
        } else {
            const nay_breakdown = document.querySelector("#nay-breakdown");
            nay_breakdown.innerHTML = text;
        }
    }

    const n_not_voting = Object.entries(vote_cmp.skip).reduce((acc, e)=>acc+Number(e[1]), 0);
    const not_voting_label = document.querySelector("#not-voting-label");
    not_voting_label.innerHTML = `<span style="background-color:#999999;color:black;border-radius:4px;border: 1px solid #202020;padding:0 5px;" title="Not Voting: ${n_not_voting}">Not Voting: ${n_not_voting}</span>`;

    reposition_vote_summary();
}

function object_sum(obj) {
    let res = 0;
    for ([key, value] of Object.entries(obj)) {
        res += value;
    }
    return res;
}

// from_url: the rollcall came from a URL, so a history entry won't be pushed.
function load_rollcall(chamber, rollnum, from_url) {
    // The chamber is rebuilt for every rollcall from the members who have a row
    // in the vote data for it. Nobody is assumed to be in office between their rows.
    if (st.over_seat) {
        close_popup();
    }
    const votes = chamber.votes;
    const row_start = (rollnum-1)*chamber.n_members;
    let present = [];
    for (const member of chamber.members) {
        if (votes[row_start+Number(member[MEM.chamber_col_key])]) {
            present.push(member);
        }
    }
    present.sort((a, b) => compare_seating(chamber, a, b));

    chamber.seats = chamber_seats(chamber.which, present.length);
    chamber.icpsr_to_seat = {};
    let vote_cmp = { yea: { }, nay: { }, skip: { }};
    for (let i=0; i<present.length; i++) {
        const member = present[i];
        const seat = chamber.seats[i];
        const icpsr = member[MEM.icpsr];
        const party_code = member[MEM.party_code];
        const vote = votes[row_start+Number(member[MEM.chamber_col_key])];
        const vote_code = cast_codes[vote].action ? cast_codes[vote].action : "skip";
        const fill = vote_color(vote_code, party_code);
        if (vote_cmp[vote_code][party_code]) {
            vote_cmp[vote_code][party_code] += 1;
        } else {
            vote_cmp[vote_code][party_code] = 1;
        }
        seat.setAttribute("fill", fill);
        seat.setAttribute("icpsr", icpsr);
        if (st.starred_members.includes(Number(icpsr))) {
            seat.setAttribute("starred", "");
        }
        chamber.icpsr_to_seat[icpsr] = seat;
    }
    draw_chamber(chamber);

    const rc = chamber.rollcalls[rollnum-1];
    if (object_sum(vote_cmp.yea) !== Number(rc[RC.yea_count])) {
        console.log(`Yea count mismatch: ${object_sum(vote_cmp.yea)} vs ${Number(rc[RC.yea_count])}`);
    }
    if (object_sum(vote_cmp.nay) !== Number(rc[RC.nay_count])) {
        console.log(`Nay count mismatch: ${object_sum(vote_cmp.nay)} vs ${Number(rc[RC.nay_count])}`);
    }
    update_chamber_rollcall_info(rc);
    update_vote_summary(rc, vote_cmp);
    fit_rollcall_info();
    // after the summary, which the labels avoid
    layout_member_labels();
    update_route(from_url);
    // after the URL, so that a history entry left behind keeps its own title
    const chamber_name = chamber.which === HOUSE ? "House" : "Senate";
    document.title = `${ordinal(st.congress_n)} ${chamber_name}, vote ${rollnum} | Votearama`;
}

// This handles mouse moves for the whole document. That way it can remove the popup when necessary
// even if the move is outside the chamber rect.
function chamber_mousemove(event) {
    clearTimeout(st.safe_zone_timer);
    const x = event.clientX, y = event.clientY;
    update_hover(event.target, () => {
        // In the safe zone, drop hover if cursor pauses for 250 ms.
        const safe_zone_stop_ms = 250;
        st.safe_zone_timer = setTimeout(
            () => update_hover(document.elementFromPoint(x, y), null), safe_zone_stop_ms);
    }, x, y);
}

// Shows, keeps or closes the hover popup for the element under the mouse. safe_zone_cb, if given,
// is called instead when the mouse at x, y is in the open popup's safe zone.
function update_hover(elem, safe_zone_cb, x, y) {
    const popup = document.querySelector("#member-popup");
    if (!elem || popup.getAttribute("persist") === "true" || elem === st.over_seat
        || elem === st.closed_seat || popup.contains(elem)) {
        return;
    }
    st.closed_seat = null;
    if (safe_zone_cb && st.over_seat && in_popup_safe_zone(x, y, popup)) {
        safe_zone_cb();
        return;
    }
    if (elem.tagName === "circle" && elem.getAttribute("class") == "seat") {
        show_member_popup(elem, false);
    } else if (st.over_seat) {
        close_popup();
    }
}

// Whether the point (viewport coordinates) is in the triangle between the center of the popup's seat
// and the edge of the popup that faces it. The mouse can cross it to reach the popup.
function in_popup_safe_zone(x, y, popup) {
    const p = popup.getBoundingClientRect();
    const s = st.over_seat.getBoundingClientRect();
    const seat_x = s.x + s.width / 2, seat_y = s.y + s.height / 2;
    const edge_y = p.bottom <= seat_y ? p.bottom : p.top;
    // 0 at the seat, 1 at the popup
    const t = (y - seat_y) / (edge_y - seat_y);
    if (t > 1) {
        // The popup box, with a pixel to spare, counts as safe zone, otherwise its border can be lost.
        return x >= p.left - 1 && x <= p.right + 1 && y >= p.top - 1 && y <= p.bottom + 1;
    }
    if (!(t >= 0)) {
        return false;
    }
    return x >= seat_x + t*(p.left - seat_x) && x <= seat_x + t*(p.right - seat_x);
}

function chamber_mousedown(event) {
    if (event.button !== 0) {
        // only left clicks
        return;
    }
    const popup = document.querySelector("#member-popup");
    const rect = st.chamber_svg.getBoundingClientRect();
    if (!popup.contains(event.target) && st.over_seat) {
        const cls = event.target.getAttribute("class");
        // prevent immediately closing after the click that opens a popup with
        // member_search_result_chosen
        if (cls==="search-members-result" || cls==="seat") {
            const icpsr = event.target.getAttribute("icpsr");
            if (icpsr && st.over_seat && icpsr === st.over_seat.getAttribute("icpsr")) {
                return;
            }
        }
        close_popup();
    }
}

function document_keydown(event) {
    if (event.key === "Escape" && st.over_seat) {
        // otherwise a mouse resting in the safe zone could open another popup
        clearTimeout(st.safe_zone_timer);
        st.closed_seat = st.over_seat;
        close_popup();
    }
}

function reposition_vote_summary() {
    const summ = document.querySelector("#vote-summary");
    const ctm = st.chamber_svg.getScreenCTM();
    if (!ctm) {
        return;
    }
    const vb = st.chamber_svg.viewBox.baseVal;
    // #vote-summary is positioned relative to the inside of the chamber box's border
    const box_el = document.getElementById("chamber-box");
    const box_rect = box_el.getBoundingClientRect();
    const box = { left: box_rect.left + box_el.clientLeft, top: box_rect.top + box_el.clientTop };
    const scale = ctm.a;
    summ.style.fontSize = (0.93 * scale).toString() + "rem";
    const w = summ.clientWidth;
    const center_x = ctm.e + scale*(vb.x + vb.width/2) - box.left;
    // In the open middle of the hemicycle, with its bottom level with the bottom of the seats
    // (the viewBox has a margin of 10 below them)
    const top_y = ctm.f + scale*(vb.y + vb.height - 10) - summ.offsetHeight - box.top;
    summ.style.top = top_y.toString() + "px";
    summ.style.left = (center_x - 0.5*w).toString() + "px";
}

// Let the rollcall description use extra lines as long as they remain above the seats.
function fit_rollcall_info() {
    const desc = document.querySelector("#chamber-rollcall-info .rc-desc");
    const ctm = st.chamber_svg.getScreenCTM();
    if (!desc || !ctm) {
        return;
    }
    const vb = st.chamber_svg.viewBox.baseVal;
    // the viewBox has a margin of 10 above the seats
    const seats_top = ctm.f + ctm.d*(vb.y + 10);
    const line_h = parseFloat(getComputedStyle(desc).lineHeight);
    const lines = Math.floor((seats_top - desc.getBoundingClientRect().top) / line_h);
    desc.style.webkitLineClamp = Math.max(1, lines).toString();
}

function resize_chamber() {
    const search_members_input = document.getElementById("search-members-input");
    const remain = document.getElementById("chamber-box").getBoundingClientRect().right
        - document.getElementById("select-chamber").getBoundingClientRect().right;
    if (remain < 300) {
        search_members_input.style.width = Math.round(remain).toString() + "px";
    } else {
        search_members_input.style.width = "300px";
    }

    reposition_vote_summary();
    fit_rollcall_info();
    // the labels keep their font size, so they take a different share of the chamber
    layout_member_labels();
}

/*********************************** Member labels ************************************************/

// Member labels contain last name only, and appear on starred members.

// Placement: seats on the edges get labels pointing out, and for everything else, short bars
// are preferred, then labels directly on the seat, then longer bars.

function member_last_name(member) {
    return member[MEM.bioname].split(",")[0].trim();
}

function rects_overlap(a, b, pad=0) {
    return a.x < b.x + b.w + pad && b.x < a.x + a.w + pad
        && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
}

// bar: { x1, y1, x2, y2 }. Checked at points along it, which is enough for these sizes.
function bar_overlaps_rect(bar, rect) {
    const n = 8;
    for (let i=0; i<=n; i++) {
        const x = bar.x1 + (bar.x2 - bar.x1)*i/n, y = bar.y1 + (bar.y2 - bar.y1)*i/n;
        if (x > rect.x && x < rect.x + rect.w && y > rect.y && y < rect.y + rect.h) {
            return true;
        }
    }
    return false;
}

// The vote summary's rect in the chamber svg's coordinates, or null
function vote_summary_svg_rect() {
    const ctm = st.chamber_svg.getScreenCTM();
    if (!ctm) {
        return null;
    }
    const r = document.getElementById("vote-summary").getBoundingClientRect();
    return { x: (r.left - ctm.e)/ctm.a, y: (r.top - ctm.f)/ctm.d, w: r.width/ctm.a, h: r.height/ctm.d };
}

// Given an angle and length for a member label relative to a seat, the explicit positions of the
// box and bar.
// Returns { box: { x, y, w, h }, bar: { x1, y1, x2, y2 } }
function member_label_position(seat, size, angle, bar_len) {
    const ux = degcos(angle), uy = -degsin(angle);
    const d = seat.r + bar_len;
    // from the end of the bar to the label's center
    const m = Math.max(Math.abs(ux), Math.abs(uy));
    const cx = seat.x + ux*d + (ux/m)*size.w/2, cy = seat.y + uy*d + (uy/m)*size.h/2;
    return {
        box: { x: cx - size.w/2, y: cy - size.h/2, w: size.w, h: size.h },
        bar: { x1: seat.x + ux*seat.r, y1: seat.y + uy*seat.r, x2: seat.x + ux*d, y2: seat.y + uy*d },
    };
}

// returns; { labels, page }
function member_label_collisions(pos, placed, obstacles) {
    const box = pos.box, bar = pos.bar, view = obstacles.view;
    let cost = 0;
    if (box.x < view.x || box.y < view.y || box.x + box.w > view.x + view.w
        || box.y + box.h > view.y + view.h) {
        cost += 2000;
    }
    for (const other of placed) {
        if (rects_overlap(box, other.box, 2)) {
            cost += 1000;
        }
        if (bar_overlaps_rect(bar, other.box) || bar_overlaps_rect(other.bar, box)) {
            cost += 200;
        }
    }
    if (obstacles.summary && rects_overlap(box, obstacles.summary)) {
        cost += 500;
    }
    return cost;
}

function place_member_label(seat, size, placed, obstacles) {
    const angle_options = [90, 60, 120, 270];
    const angle_cost = 1;
    const length_options = [4, 8, 12, 16, 20, 24, 28, 32 ];
    const length_cost = 20;
    // Explicit directions given to seats on the edges of the chamber; only used if no collisions.
    const edge_dirs = seat.edge_dirs || [];
    for (let dir_i=0; dir_i<edge_dirs.length; dir_i++) {
        let length = length_options[0];
        const pos = member_label_position(seat, size, edge_dirs[dir_i], length);
        if (member_label_collisions(pos, placed, obstacles) === 0) {
            pos.cost = 0;
            return pos;
        }
    }
    let best = null;
    // Centered on the seat, no bar; loses to the shortest bar.
    const on_seat_cost = 5;
    if (on_seat_cost !== null) {
        best = {
            box: { x: seat.x - size.w/2, y: seat.y - size.h/2, w: size.w, h: size.h },
            bar: { x1: seat.x, y1: seat.y, x2: seat.x, y2: seat.y },
        };
        best.cost = on_seat_cost + member_label_collisions(best, placed, obstacles);
    }
    // Successively longer bars
    for (let bar_i=0; bar_i<length_options.length; bar_i++) {
        for (let angle_i=0; angle_i<angle_options.length; angle_i++) {
            const pos = member_label_position(seat, size, angle_options[angle_i],
                                              length_options[bar_i]);
            pos.cost = length_cost*bar_i + angle_cost*angle_i
                + member_label_collisions(pos, placed, obstacles);
            if (!best || pos.cost < best.cost) {
                best = pos;
            }
        }
    }
    return best;
}

// Reusable context for collision detection.
function member_label_context() {
    const svg = st.chamber_svg;
    const layer = document.getElementById("member-labels");
    const bars = svg.querySelector("#member-label-bars");
    const ctm = svg.getScreenCTM();
    if (!bars || !ctm || !(ctm.a > 0)) {
        return null;
    }
    const scale = ctm.a;
    const seats = st.chamber.seats.filter(el => el.hasAttribute("icpsr")).map(el => ({
        el,
        x: Number(el.getAttribute("cx")), y: Number(el.getAttribute("cy")),
        r: Number(el.getAttribute("r")),
        starred: el.hasAttribute("starred"),
        edge_dirs: el.edge_dirs,
    }));
    // The labels can use all of the svg element, which is usually more than the viewBox: the
    // space left over beside or above the seats
    const svg_rect = svg.getBoundingClientRect();
    const obstacles = {
        view: { x: (svg_rect.left - ctm.e)/scale, y: (svg_rect.top - ctm.f)/scale,
                w: svg_rect.width/scale, h: svg_rect.height/scale },
        summary: vote_summary_svg_rect(),
    };
    // #member-labels covers the inside of the chamber box's border
    return { layer, bars, ctm, scale, layer_rect: layer.getBoundingClientRect(), seats, obstacles };
}

// Returns { seat_el, label, line, size, box, bar, cost }
function make_member_label(ctx, seat, placed) {
    const icpsr = seat.el.getAttribute("icpsr");
    const label = ctx.layer.appendChild(document.createElement("div"));
    label.className = "member-label";
    label.textContent = member_last_name(st.chamber.icpsr_to_member[icpsr]);
    const label_rect = label.getBoundingClientRect();
    const size = { w: label_rect.width / ctx.scale, h: label_rect.height / ctx.scale };
    const pos = place_member_label(seat, size, placed, ctx.obstacles);
    label.style.left = (ctx.ctm.e + ctx.scale*pos.box.x - ctx.layer_rect.left).toString() + "px";
    label.style.top = (ctx.ctm.f + ctx.scale*pos.box.y - ctx.layer_rect.top).toString() + "px";
    const line = ctx.bars.appendChild(document.createElementNS(SVG_NS, "line"));
    for (const attr of ["x1", "y1", "x2", "y2"]) {
        line.setAttribute(attr, pos.bar[attr].toString());
    }
    return { seat_el: seat.el, label, line, size, box: pos.box, bar: pos.bar, cost: pos.cost };
}

// Rebuilds the labels of all the starred members. They are placed one at a time, in the order of
// the seats, each around the ones before it.
function layout_member_labels() {
    st.member_labels = [];
    const ctx = member_label_context();
    if (!ctx) {
        return;
    }
    ctx.layer.innerHTML = "";
    ctx.bars.innerHTML = "";
    for (const seat of ctx.seats) {
        if (seat.starred) {
            st.member_labels.push(make_member_label(ctx, seat, st.member_labels));
        }
    }
}

function add_member_label(seat_el) {
    const ctx = member_label_context();
    if (!ctx) {
        return;
    }
    const seat = ctx.seats.find(s => s.el === seat_el);
    const entry = make_member_label(ctx, seat, st.member_labels);
    // Todo: Layout once without *any* obstacles, including other labels, to detect whether other labels
    // are causing a high cost. If so, relayout everything using a smarter iterative algorithm.
    st.member_labels.push(entry);
}

function remove_member_label(seat_el) {
    const i = st.member_labels.findIndex(entry => entry.seat_el === seat_el);
    if (i !== -1) {
        st.member_labels[i].label.remove();
        st.member_labels[i].line.remove();
        st.member_labels.splice(i, 1);
    }
}

/************************************** Member search *********************************************/

function my_scroll_into_view(el, container)
{
    let er = el.getBoundingClientRect();
    let cr = container.getBoundingClientRect();
    if (er.top < cr.top) {
        container.scrollTo({ top: er.top - cr.top + container.scrollTop, left: 0, behavior: "instant"});
    } else if (er.bottom > cr.bottom) {
        container.scrollTo({ top: er.bottom - cr.bottom + container.scrollTop, left: 0, behavior: "instant"});
    }
}

// The results box also holds section headers, so results are indexed among themselves
function member_result_els(results_box) {
    return results_box.querySelectorAll(".search-members-result");
}

function unselect_member_result(results_box) {
    const old_i = results_box.getAttribute("sel-index");
    if (old_i) {
        const old_el = member_result_els(results_box)[Number(old_i)];
        old_el.style.backgroundColor = "var(--search-results)";
    }
    results_box.setAttribute("sel-index", "");
    results_box.setAttribute("sel-icpsr", "");
}

function select_member_result(el)
{
    const results_box = el.parentNode;
    unselect_member_result(results_box);
    results_box.setAttribute("sel-index", Number(el.getAttribute("i")));
    results_box.setAttribute("sel-icpsr", Number(el.getAttribute("icpsr")));
    const rootStyle = getComputedStyle(document.documentElement);
    const color = rootStyle.getPropertyValue('--rollcall-selected').trim();
    el.style.backgroundColor = color;
    my_scroll_into_view(el, results_box);
}

function member_search_result_chosen(el) {
    const input_box = document.getElementById("search-members-input");
    input_box.value = "";
    input_box.blur();
    /*
    const results_box = document.getElementById("search-members-results");
    results_box.style.visibility = "hidden";
    */

    if (el.hasAttribute("congress")) {
        // a result from another congress or chamber
        fetch_congress_run_main(Number(el.getAttribute("congress")), Number(el.getAttribute("chamber")),
                                { icpsr: Number(el.getAttribute("icpsr")) });
        return;
    }
    if (el.hasAttribute("first-vote")) {
        // a member of this chamber who is not in the current rollcall
        st.chamber.rollcall = Number(el.getAttribute("first-vote"));
        load_rollcall(st.chamber, st.chamber.rollcall);
        refresh_rollcall_table();
    }
    show_member_popup(st.chamber.icpsr_to_seat[Number(el.getAttribute("icpsr"))], true);
}

function add_member_result(results_box, icpsr, html) {
    const r = document.createElement("div");
    r.setAttribute("class", "search-members-result");
    r.setAttribute("icpsr", icpsr);
    r.setAttribute("i", member_result_els(results_box).length);
    r.innerHTML = html;
    r.addEventListener("mouseenter", (e) => select_member_result(e.currentTarget));
    r.addEventListener("click", (e) => member_search_result_chosen(e.currentTarget));
    results_box.appendChild(r);
    return r;
}

// A section header or "more..." in the member results.
function add_member_section(results_box, class_name, text) {
    const el = add_search_section(results_box, class_name, text);
    el.addEventListener("mouseenter", (e) => unselect_member_result(e.currentTarget.parentNode));
    return el;
}

// Shows the next results from the other congresses, without moving the list
function show_more_member_results() {
    const results_box = document.getElementById("search-members-results");
    const scroll_top = results_box.scrollTop;
    const n_before = member_result_els(results_box).length;
    st.member_more += 1;
    search_members({ target: document.getElementById("search-members-input") });
    // the first new result is where "more..." was, under the mouse
    const result_els = member_result_els(results_box);
    if (result_els.length > n_before) {
        select_member_result(result_els[n_before]);
    }
    results_box.scrollTop = scroll_top;
}

function add_search_section(container, class_name, text) {
    const el = document.createElement("div");
    el.className = class_name;
    el.textContent = text;
    container.appendChild(el);
    return el;
}

// e.g. "(D-MA)"
function party_and_state(party_code, state) {
    const party = party_info[party_code] ? party_info[party_code].short + "-" : "";
    return `(${party}${state})`;
}

// e.g. "80-82nd House, 83-86th Senate, (D-MA)", with the last party and state
function member_served_description(member) {
    const chambers = Object.entries(member.served).map(([chamber, s]) => {
        const congresses = s.first === s.last ? ordinal(s.first) : `${s.first}-${ordinal(s.last)}`;
        return `${congresses} ${chamber_str[chamber]}`;
    });
    return `${chambers.join(", ")} ${party_and_state(member.party_code, member.state)}`;
}

// Members from all congresses and chambers, except the ones in shown_icpsrs
function add_global_member_results(results_box, query, shown_icpsrs) {
    const index = st.member_index;
    if (index === false) {
        return;
    }
    const header = add_member_section(results_box, "search-section-header", "All chambers and congresses");
    if (index === null) {
        header.textContent += ": loading...";
        return;
    }
    const limit = MAX_GLOBAL_MEMBER_RESULTS * (1 + st.member_more);
    let n = 0;
    for (const [i, ranges] of fuzzy_matches(member_fuzzy, index.hay, query)) {
        const member = index.members[i];
        if (shown_icpsrs.has(member.icpsr)) {
            continue;
        }
        if (n < limit) {
            let description = member_served_description(member);
            // A member of this chamber who is not in the current rollcall also gets the rollcalls
            // they are in
            const here = st.chamber.icpsr_to_member[member.icpsr];
            const range = here ? member_vote_range(st.chamber, here) : null;
            if (range) {
                description += range.first === range.last ? ` (vote ${range.first}`
                    : ` (votes ${range.first}-${range.last})`;
            }
            const r = add_member_result(results_box, member.icpsr,
                fuzzy_highlight(member.name, ranges)
                + `<span class='search-member-terms'>${description}</span>`);
            if (range) {
                // Choosing the result goes to the first of those rollcalls
                r.setAttribute("first-vote", range.first);
            } else {
                // Choosing the result goes to the member's last congress
                r.setAttribute("congress", member.congress);
                r.setAttribute("chamber", member.chamber);
            }
        }
        n++;
    }
    if (n === 0) {
        header.textContent += ": no matches";
    } else if (n > limit) {
        add_member_section(results_box, "search-more", `${n - limit} more...`)
            .addEventListener("click", show_more_member_results);
    }
}

function search_members(ev)
{
    // names are searched without their accents
    const query = uFuzzy.latinize(ev.target.value);
    const results_box = document.getElementById("search-members-results");
    if (query) {
        results_box.innerHTML = "";
        let header = add_member_section(results_box, "search-section-header", "This chamber");
        let n_matches = 0;
        let shown_icpsrs = new Set();
        // the members in the current rollcall, best match first
        const seated = st.chamber.members.filter(member => st.chamber.icpsr_to_seat[member[MEM.icpsr]]);
        const hay = seated.map(member => uFuzzy.latinize(member[MEM.bioname]));
        for (const [i, ranges] of fuzzy_matches(member_fuzzy, hay, query)) {
            const member = seated[i];
            add_member_result(results_box, member[MEM.icpsr],
                              fuzzy_highlight(member[MEM.bioname], ranges)
                              + "<span class='search-member-terms'>"
                              + party_and_state(member[MEM.party_code], member[MEM.state])
                              + "</span>");
            shown_icpsrs.add(Number(member[MEM.icpsr]));
            n_matches += 1;
        }
        if (n_matches === 0)
            header.textContent += ": no matches";
        add_global_member_results(results_box, query, shown_icpsrs);
        results_box.style.visibility = "visible";
        results_box.scrollTop = 0;
        results_box.setAttribute("sel-index", "");
        results_box.setAttribute("sel-icpsr", "");
        const result_els = member_result_els(results_box);
        if (result_els.length > 0) {
            select_member_result(result_els[0]);
        }
    } else {
        results_box.style.visibility = "hidden";
        results_box.setAttribute("sel-index", "");
        results_box.setAttribute("sel-icpsr", "");
    }
}

function search_members_input_keydown(ev) {
    const results_box = document.getElementById("search-members-results");
    const result_els = member_result_els(results_box);
    const sel_i = results_box.getAttribute("sel-index");
    let next_sel_i = -1;
    if (ev.key === "Enter") {
        if (sel_i && sel_i.length > 0) {
            member_search_result_chosen(result_els[Number(sel_i)]);
        }
    } else if (ev.key == "ArrowDown") {
        if (sel_i && sel_i.length > 0) {
            next_sel_i = Number(sel_i) == result_els.length - 1? 0 : Number(sel_i) + 1;
        } else {
            // nothing is selected after the mouse was over a section header
            next_sel_i = result_els.length > 0 ? 0 : -1;
        }
    } else if (ev.key == "ArrowUp") {
        if (sel_i && sel_i.length > 0) {
            next_sel_i = Number(sel_i) == 0 ? result_els.length - 1: Number(sel_i) - 1;
        } else {
            next_sel_i = result_els.length - 1;
        }
    }
    if (next_sel_i >= 0) {
        select_member_result(result_els[next_sel_i]);
        ev.preventDefault();
    }
}

/************************************** Rollcall table ********************************************/

// The parts of a rollcall that are searched, in the order they are in the searched text
const RC_SEARCH_COLS = ["bill_number", "vote_desc", "vote_question", "dtl_desc"];

function rollcall_search_text(row) {
    return RC_SEARCH_COLS.map(col => row[RC[col]].trim()).join(" ");
}

// label: optional extra line above the vote number
// ranges: optional matched ranges of rollcall_search_text(row) to mark, see fuzzy_matches
function rollcall_list_entry_content(row, label, ranges) {
    // each searched part, with its matches marked
    const marked = {};
    let offset = 0;
    for (const col of RC_SEARCH_COLS) {
        const text = row[RC[col]].trim();
        marked[col] = fuzzy_highlight(text, ranges, offset);
        offset += text.length + 1;
    }
    const trimmed_billnum = marked.bill_number;
    const rc_date = row[RC.date];
    // some rollcalls have both descriptions: each gets its own line
    const details = [marked.vote_desc, marked.dtl_desc].filter(Boolean)
        .map(desc => `<div>${desc}</div>`).join("");
    const result_str = row[RC.vote_result] ? `: <span style='font-style: normal;'>${row[RC.vote_result]}</span>` : "";

    return "<div style='flex: 0 0 auto; margin-right: 5px; display: flex; flex-direction: column; justify-content: center'>"
        + (label ? `<div style='color: black;'>${label}:</div>` : "")
        + `<div> ${row[RC.rollnumber].toString()}`
        + (trimmed_billnum ?  ". <span style='color: black;'>" + trimmed_billnum + " </span></div>" : "</div>")
        + `<div style='color: #666;grid-column: 1;grid-row: 2;'>${rc_date}</div>`
        + "</div><div class='rc-info' style='flex: 1 1 auto; display: flex; flex-direction: column; justify-content: center; align-items: center;'>"
        + details
        + `<div style='color: #666666;'>${marked.vote_question}${result_str}</div>`
        + "</div>";
}

// Rollcalls from all the other congresses and chambers
function add_global_rollcall_results(tbl, query) {
    const index = st.rollcall_index;
    if (index === false) {
        return;
    }
    const header = add_search_section(tbl, "search-section-header", "All chambers and congresses");
    if (index === null) {
        header.textContent += ": loading...";
        return;
    }
    // Most recent first. Only the ones shown need their matched ranges.
    const idxs = fuzzy_filter(rollcall_fuzzy, index.hay, query).filter(i =>
        !(index.congress[i] === st.congress_n && index.chamber[i] === st.chamber.which));
    const limit = MAX_GLOBAL_ROLLCALL_RESULTS * (1 + st.rollcall_more);
    const shown = idxs.slice(0, limit);
    const matches = fuzzy_matches(rollcall_fuzzy, index.hay, query, shown);
    const n = idxs.length;
    for (const i of shown) {
        const congress = index.congress[i], chamber = index.chamber[i];
        // as a rollcall row
        let row = [];
        for (const col of ["rollnumber", "date", "vote_result", "bill_number", "vote_question",
                           "vote_desc", "dtl_desc"]) {
            row[RC[col]] = index[col][i];
        }
        let button = tbl.appendChild(document.createElement("div"));
        button.className = "rollcall-button";
        button.setAttribute("vote-number", index.rollnumber[i]);
        button.setAttribute("congress", congress);
        button.setAttribute("chamber", chamber);
        button.innerHTML = rollcall_list_entry_content(row,
            `${ordinal(congress)} ${chamber_str[chamber]}`, matches.get(i));
    }
    if (n === 0) {
        header.textContent += ": no matches";
    } else if (n > limit) {
        // see rollcall_table_clicked
        add_search_section(tbl, "search-more", `${n - limit} more...`);
    }
}

function rollcall_table(rollcalls, which_chamber, query) {
    const chamber_str = which_chamber === HOUSE ? "House" : "Senate";
    const tbl = document.querySelector("#rollcalls");
    tbl.addEventListener("click", rollcall_table_clicked);
    tbl.innerHTML = "";
    st.cur_rollcall_button = null;
    let header = null;
    let n_matches = 0;
    // for a search: row index -> matched ranges
    let matches = null;
    if (query) {
        // only a search has sections
        header = add_search_section(tbl, "search-section-header", "This chamber");
        if (!st.chamber.rollcall_hay) {
            st.chamber.rollcall_hay = rollcalls.map(rollcall_search_text);
        }
        matches = fuzzy_matches(rollcall_fuzzy, st.chamber.rollcall_hay, query);
        tbl.style.backgroundColor = "var(--search-results)";
        // document.documentElement.style.setProperty('--rollcall-selected', 'var(--search-result-selected)');
        // document.documentElement.style.setProperty('--rollcall-hovered', 'var(--search-result-hovered)');
    } else {
        tbl.style.backgroundColor = "var(--rollcall-background)";
        // document.documentElement.style.setProperty('--rollcall-selected', 'var(--search-result-selected)');
        // document.documentElement.style.setProperty('--rollcall-hovered', 'var(--search-result-hovered)');
    }
    // in rollcall order, whatever the search
    for (let i=0; i<rollcalls.length; i++) {
        let row = rollcalls[i];
        if (row[RC.chamber]===chamber_str && (!matches || matches.has(i))) {
            n_matches += 1;
            // let tr = tbl.appendChild(document.createElement("tr"));
            // var td = tr.appendChild(document.createElement("td"));
            let button = tbl.appendChild(document.createElement("div"));
            button.style.width = "100%";
            button.className = "rollcall-button";
            button.setAttribute("vote-number", row[RC.rollnumber].toString());
            button.innerHTML = rollcall_list_entry_content(row, null, matches && matches.get(i));
            // Highlight the rollcall in the chamber
            if (Number(row[RC.rollnumber]) === st.chamber.rollcall) {
                st.cur_rollcall_button = button;
                expand_button(button, st.chamber.rollcall);
            }
        }
    }
    if (query) {
        if (n_matches === 0)
            header.textContent += ": no matches";
        add_global_rollcall_results(tbl, query);
    }
}

function rollcall_query() {
    return st.rollcall_search ? document.getElementById("search-rollcalls-input").value : "";
}

// Rebuilds the table for the current query, and sets the scroll.
function refresh_rollcall_table() {
    const query = rollcall_query();
    const tbl = document.querySelector("#rollcalls");
    rollcall_table(st.chamber.rollcalls, st.chamber.which, query);
    if (query) {
        tbl.scrollTop = 0;
    } else if (st.cur_rollcall_button) {
        my_scroll_into_view(st.cur_rollcall_button, tbl);
    }
}

function set_rollcall_search_mode(on) {
    const old_query = rollcall_query();
    st.rollcall_search = on;
    // Skip rebuilding if mode hasn't change or query is empty.
    if (st.chamber && rollcall_query() !== old_query) {
        refresh_rollcall_table();
    }
}

function expand_button(button, vote_n) {
    button.classList.add("active");
    var h = button.clientHeight;
    // button.style.height = (h + 30).toString() + "px";
    /*
    button.parentElement.style.borderWidth = "2px";
    button.parentElement.style.borderColor = "#888888";
    button.style.backgroundColor = "#ffffff";
    */
    // const table = document.querySelector("#rollcalls");
    // table.scrollTo(0, button.offsetTop);
    const row = st.chamber.rollcalls[vote_n - 1];
    const voteview = document.createElement("div");
    voteview.style.marginTop = "5px";
    const voteview_link = document.createElement("a");
    voteview.appendChild(voteview_link);
    const vote_code = "R"
                      + (st.chamber.which===HOUSE ? "H"  : "S")
                      + ("00" + st.congress_n).slice(-3)
                      + ("000" + row[2]).slice(-4);
    const url = "https://voteview.com/rollcall/" + vote_code;
    voteview_link.setAttribute("href", url);
    voteview_link.setAttribute("target", "_blank");
    voteview_link.setAttribute("class", "voteview-link");
    voteview_link.innerHTML = "voteview>";
    info_column = button.querySelector(".rc-info");
    info_column.appendChild(voteview);
}

function unexpand_button(button) {
    button.classList.remove("active");
    button.parentElement.style.borderWidth = "";
    button.parentElement.style.borderColor = "";
    button.style.height = "";
    button.style.backgroundColor = "";
    const vote_n = Number(button.getAttribute("vote-number"));
    const row = st.chamber.rollcalls[vote_n - 1];
    button.innerHTML = rollcall_list_entry_content(row);
}

function rollcall_clicked(button) {
    if (st.cur_rollcall_button === button) {
        return;
    }
    if (st.cur_rollcall_button) {
        unexpand_button(st.cur_rollcall_button);
    }
    let vote_n = Number(button.getAttribute("vote-number"));
    st.chamber.rollcall = vote_n;
    st.cur_rollcall_button = button;
    load_rollcall(st.chamber, vote_n);
    expand_button(button, vote_n);
}

// Rebuilds the table of search results with more of them at the end, without moving it
function extend_rollcall_table() {
    const tbl = document.querySelector("#rollcalls");
    const scroll_top = tbl.scrollTop;
    rollcall_table(st.chamber.rollcalls, st.chamber.which, rollcall_query());
    tbl.scrollTop = scroll_top;
}

function rollcall_table_clicked(event) {
    if (event.target.closest(".search-more")) {
        // the next results from the other congresses
        st.rollcall_more += 1;
        extend_rollcall_table();
        return;
    }
    const button = event.target.closest(".rollcall-button");
    if (!button) {
        return;
    }
    // Choosing a search result leaves search mode. The mode is turned off directly so that the
    // blur doesn't rebuild the table before the choice is loaded.
    const was_search = Boolean(rollcall_query());
    if (was_search) {
        st.rollcall_search = false;
        document.getElementById("search-rollcalls-input").blur();
    }
    const vote_n = Number(button.getAttribute("vote-number"));
    if (button.hasAttribute("congress")) {
        // a result from another congress or chamber
        fetch_congress_run_main(Number(button.getAttribute("congress")), Number(button.getAttribute("chamber")),
                                { rollnum: vote_n });
    } else if (was_search) {
        // back to all the rollcalls, at the chosen one
        if (st.chamber.rollcall !== vote_n) {
            st.chamber.rollcall = vote_n;
            load_rollcall(st.chamber, vote_n);
        }
        refresh_rollcall_table();
    } else {
        rollcall_clicked(button);
    }
}

// Keeps the focus in the search box when the search results are pressed. Otherwise the blur would
// replace them with all the rollcalls before a click arrives.
function rollcall_table_mousedown(ev) {
    if (rollcall_query()) {
        ev.preventDefault();
    }
}

/***************************************** Routing ************************************************/

// The URL hash contains congress, chamber and rollcall, e.g. "#/119/house/12".

function route_hash() {
    const chamber = st.chamber.which === HOUSE ? "house" : "senate";
    return `#/${st.congress_n}/${chamber}/${st.chamber.rollcall}`;
}

// Returns { congress, chamber, rollnum }, or null if the hash is invalid. Rollcall is optional.
function parse_route(hash) {
    const m = /^#\/(\d+)\/(house|senate)(?:\/(\d+))?\/?$/i.exec(hash);
    if (!m) {
        return null;
    }
    const congress = Number(m[1]);
    if (congress < 1 || congress > N_CONGRESSES) {
        return null;
    }
    return { congress: congress,
             chamber: m[2].toLowerCase() === "house" ? HOUSE : SENATE,
             rollnum: Math.max(1, Number(m[3] || 1)) };
}

// Update the URL the current state. If from_url, don't push a history entry, but correct the
// current one in case of e.g. a rollcall number that is too high.
function update_route(from_url) {
    const hash = route_hash();
    if (location.hash === hash) {
        return;
    }
    if (from_url) {
        history.replaceState(null, "", hash);
    } else {
        history.pushState(null, "", hash);
    }
}

// Back, forward, or an edited URL. pushState and replaceState don't fire this.
function route_changed() {
    const route = parse_route(location.hash);
    if (!route) {
        if (st.chamber) {
            history.replaceState(null, "", route_hash());
        }
        return;
    }
    if (st.chamber && route.congress === st.congress_n && route.chamber === st.chamber.which) {
        // drop any fetch still on its way, and put back the selectors it set
        st.fetch_seq += 1;
        set_selectors(route.congress, route.chamber);
        st.chamber.rollcall = Math.max(1, Math.min(route.rollnum, st.chamber.rollcalls.length));
        load_rollcall(st.chamber, st.chamber.rollcall, true);
        refresh_rollcall_table();
    } else {
        fetch_congress_run_main(route.congress, route.chamber,
                                { rollnum: route.rollnum }, true);
    }
}

/************************************** Selectors / main ******************************************/

function set_selectors(congress_n, chamber) {
    document.querySelector("#select-congress").value = congress_n.toString();
    document.querySelector("#select-chamber").value = chamber === HOUSE ? "House" : "Senate";
}

function congress_or_chamber_selected(event) {
    const select_congress = document.querySelector("#select-congress");
    const select_chamber = document.querySelector("#select-chamber");
    let chamber = select_chamber.value=="House" ? HOUSE : SENATE;
    fetch_congress_run_main(Number(select_congress.value), chamber);
}

function setup_congress_selector(initial_congress_n) {
    const selector = document.querySelector("#select-congress")
    for (let i=1; i<N_CONGRESSES+1; i++) {
        const c = document.createElement("option");
        c.setAttribute("value", i.toString());
        const start_year = 1789 + 2*(i-1);
        const end_year = start_year + 2;
        c.innerHTML = ordinal(i) + " Congress ("+ start_year.toString() + "-" + end_year.toString() + ")";
        selector.appendChild(c);
    }
    selector.value = initial_congress_n.toString();
    selector.addEventListener("change", congress_or_chamber_selected);
}

function search_rollcalls(ev)
{
    // typing implies the focus
    st.rollcall_search = true;
    st.rollcall_more = 0;
    refresh_rollcall_table();
}

// Keeps the focus in the search box when the results are pressed, with any button. Otherwise the
// blur would hide them before a click arrives.
function search_members_results_mousedown(ev) {
    ev.preventDefault();
}

function setup_search_bars()
{
    document.getElementById("search-members-results")
        .addEventListener("mousedown", search_members_results_mousedown);
    const search_members_input = document.getElementById("search-members-input");
    search_members_input.addEventListener("input", (ev) => {
        // a new query
        st.member_more = 0;
        search_members(ev);
    });
    search_members_input.addEventListener("focus", (ev) => {
        // The results stay up while the window is inactive, so don't rebuild them when it returns.
        const results_box = document.getElementById("search-members-results");
        if (results_box.style.visibility !== "visible") {
            search_members(ev);
        }
    });
    search_members_input.addEventListener("blur", (event)=>{
        if (document.hasFocus()) {
            const results_box = document.getElementById("search-members-results");
            results_box.style.visibility = "hidden";
        }
    });
    search_members_input.addEventListener("keydown", search_members_input_keydown);

    const search_rollcalls_input = document.getElementById("search-rollcalls-input");
    search_rollcalls_input.addEventListener("input", search_rollcalls);
    search_rollcalls_input.addEventListener("focus", (ev) => set_rollcall_search_mode(true));
    search_rollcalls_input.addEventListener("blur", (ev) => {
        if (document.hasFocus()) {
            set_rollcall_search_mode(false);
        }
    });
    document.getElementById("rollcalls").addEventListener("mousedown", rollcall_table_mousedown);
}

// The first and last rollcalls the member has a row in the vote data for, or null if there are none
function member_vote_range(chamber, member) {
    const col = Number(member[MEM.chamber_col_key]);
    let first = 0, last = 0;
    for (let i=0; i<chamber.rollcalls.length; i++) {
        if (chamber.votes[i*chamber.n_members + col]) {
            first = first ? first : i + 1;
            last = i + 1;
        }
    }
    return first ? { first: first, last: last } : null;
}

// target: optional rollcall or member to show, see fetch_congress_run_main
function congress_main(members_str, rollcalls_str, votes_buf, congress_n, chamber, target, from_url) {
    if (st.over_seat) {
        close_popup();
    }

    st.congress_n = congress_n;
    st.members = parseCSV(members_str);
    st.members.splice(0, 1);
    st.rollcalls = parseCSV(rollcalls_str);
    st.rollcalls.splice(0, 1);
    st.votes = new Uint8Array(votes_buf, 0, votes_buf.byteLength);

    st.chamber_svg = document.querySelector("#chamber");
    st.chamber = init_chamber(chamber, st.rollcalls, st.votes, st.members);

    let target_member = null;
    if (target && target.latest) {
        st.chamber.rollcall = Math.max(1, st.chamber.rollcalls.length);
    } else if (target && target.rollnum) {
        // a rollcall number from the URL can be too high
        st.chamber.rollcall = Math.max(1, Math.min(target.rollnum, st.chamber.rollcalls.length));
    } else if (target && target.icpsr) {
        target_member = st.members.find(mem => Number(mem[MEM.icpsr]) === target.icpsr);
        const range = target_member ? member_vote_range(st.chamber, target_member) : null;
        if (range) {
            st.chamber.rollcall = range.first;
        }
    }

    // The list keeps the search if the search box has the focus, and highlights the loaded rollcall
    refresh_rollcall_table();

    const select_chamber = document.querySelector("#select-chamber");
    select_chamber.addEventListener("change", congress_or_chamber_selected);

    load_rollcall(st.chamber, st.chamber.rollcall, from_url);

    if (!st.initialized) {
        setup_search_bars();
        setup_resize_handles();
        setup_congress_selector(congress_n);
        // the URL can start the page in the Senate
        set_selectors(congress_n, chamber);
        document.getElementById("member-star").addEventListener("click", member_star_clicked);
        st.chamber_svg.addEventListener("pointerdown", chamber_pointerdown);
        st.chamber_svg.addEventListener("click", chamber_clicked);
        document.addEventListener("keydown", document_keydown);
        st.initialized = true;
    }

    if (target_member) {
        const seat = st.chamber.icpsr_to_seat[target_member[MEM.icpsr]];
        if (seat) {
            show_member_popup(seat, true);
        }
    }
}

const DATA_DIR = "data";

// Fetches a gzipped file and returns its decompressed contents as an ArrayBuffer.
async function fetch_gz(url) {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`${url}: ${response.status} ${response.statusText}`);
    }
    const buf = await response.arrayBuffer();
    const head = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
    // Some servers send .gz files with "Content-Encoding: gzip", and then the browser has already
    // decompressed the body. Only decompress if the gzip magic number is still there.
    if (head[0] !== 0x1f || head[1] !== 0x8b) {
        return buf;
    }
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).arrayBuffer();
}

// Optional target is { rollnum } to show a rollcall, { latest: true } to show the last rollcall,
// or { icpsr } to show a member in the first rollcall they have a vote for. from_url is true if the target came from the URL, so a history
// entry won't be pushed.
function fetch_congress_run_main(congress_n, chamber, target, from_url=false) {
    if (st.initialized) {
        set_selectors(congress_n, chamber);
    }
    st.cur_rollcall_button = null;
    st.fetch_seq += 1;
    const seq = st.fetch_seq;

    const chamber_str = chamber == HOUSE ? "H" : "S";
    const prefix = `${DATA_DIR}/${chamber_str}${congress_n}`;
    const utf8 = new TextDecoder();
    const membersPromise = fetch_gz(`${prefix}_members.csv.gz`).then(buf => utf8.decode(buf));
    const rollcallsPromise = fetch_gz(`${prefix}_rollcalls.csv.gz`).then(buf => utf8.decode(buf));
    const votesPromise = fetch_gz(`${prefix}_votematrix.gz`);

    Promise.all([membersPromise, rollcallsPromise, votesPromise]).then(values => {
        // only the latest request is shown.
        if (seq === st.fetch_seq) {
            congress_main(...values, congress_n, chamber, target, from_url);
        }
    });
}

function handle_resize(event) {
    // const chamber_box = document.getElementById("chamber-box");
    // const rollcalls_box = document.getElementById("rollcalls-box");
    // const w2 = 1720;
    // const w1 = 1300;
    // // e.g. 76vw -> .76
    // const chamber_p = .70;
    // const rollcalls_p = .26;
    // console.log(chamber_p, rollcalls_p);
    // const both_p = chamber_p + rollcalls_p;
    // const padding_p = 1 - chamber_p - rollcalls_p;
    // const gap = 10;
    // const wprime = window.innerWidth - gap;
    // if (wprime > w2) {
    //     // full padding above w2
    //     const padding = padding_p * window.innerWidth;
    //     const chamber_w = (wprime - padding) * (chamber_p / both_p);
    //     chamber_box.style.width = Math.round(chamber_w).toString() + "px";
    //     const rollcalls_w = (wprime - padding) * (rollcalls_p / both_p);
    //     rollcalls_box.style.width = Math.round(rollcalls_w).toString() + "px";
    // } else if (wprime > w1) {
    //     // padding scales down between w2 and w1
    //     const padding = ((wprime - w1) / (w2 - w1)) * padding_p * window.innerWidth;
    //     const chamber_w = (wprime - padding) * (chamber_p / both_p);
    //     chamber_box.style.width = Math.round(chamber_w).toString() + "px";
    //     const rollcalls_w = (wprime - padding) * (rollcalls_p / both_p);
    //     rollcalls_box.style.width = Math.round(rollcalls_w).toString() + "px";
    // } else {
    //     // no padding below w1
    //     chamber_box.style.width = Math.round((chamber_p/both_p)*wprime).toString() + "px";
    //     rollcalls_box.style.width = Math.round((rollcalls_p/both_p)*wprime).toString() + "px";
    // }
    resize_chamber();
}

const MIN_CHAMBER_WIDTH = 400;
const MIN_ROLLCALLS_WIDTH = 150;

function setup_resize_handles() {
    const chamber_box = document.getElementById("chamber-box");
    const rollcalls_box = document.getElementById("rollcalls-box");
    for (const id of ["chamber-resize", "rollcalls-resize"]) {
        const handle = document.getElementById(id);
        let drag = null;
        // Keeps the focus where it is, and no text selection starts
        handle.addEventListener("mousedown", (ev) => ev.preventDefault());
        handle.addEventListener("pointerdown", (ev) => {
            if (ev.button !== 0) {
                return;
            }
            const chamber_w = parseFloat(getComputedStyle(chamber_box).width);
            const rollcalls_w = parseFloat(getComputedStyle(rollcalls_box).width);
            drag = {
                x: ev.clientX, chamber_w: chamber_w, rollcalls_w: rollcalls_w,
                // limits of the movement: a box already under its minimum is not forced up to it
                min_dx: Math.min(0, MIN_CHAMBER_WIDTH - chamber_w),
                max_dx: Math.max(0, rollcalls_w - MIN_ROLLCALLS_WIDTH),
            };
            handle.setPointerCapture(ev.pointerId);
        });
        handle.addEventListener("pointermove", (ev) => {
            if (!drag) {
                return;
            }
            const dx = Math.max(drag.min_dx, Math.min(ev.clientX - drag.x, drag.max_dx));
            // in vw, as in the stylesheet, so the boxes still scale with the window
            const to_vw = (w) => (100 * w / window.innerWidth).toString() + "vw";
            chamber_box.style.width = to_vw(drag.chamber_w + dx);
            rollcalls_box.style.width = to_vw(drag.rollcalls_w - dx);
            resize_chamber();
        });
        const end_drag = (ev) => { drag = null; };
        handle.addEventListener("pointerup", end_drag);
        handle.addEventListener("pointercancel", end_drag);
    }
}

function main() {
    st.starred_members = load_starred_members();
    window.addEventListener("resize", handle_resize);

    window.addEventListener("hashchange", route_changed);
    // Start from the URL if it names a vote, so that a reload stays on it
    const route = parse_route(location.hash);
    if (route) {
        fetch_congress_run_main(route.congress, route.chamber,
                                { rollnum: route.rollnum }, true);
    } else {
        // The default URL shows the latest House vote
        fetch_congress_run_main(N_CONGRESSES, HOUSE, { latest: true }, true);
    }
    load_member_index();
    load_rollcall_index();
}

// do not run when imported from test harness
if (typeof window !== 'undefined') {
    main();
}

/*
Refs:
[1] https://stackoverflow.com/a/14991797/3137916
*/