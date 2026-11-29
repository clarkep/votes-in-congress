// app state
var st = {
    congress_selector: null,
    chamber_svg: null,
    // xx raw data, mostly for debugging
    rollcalls: null,
    votes: null,
    members: null,
    // processed: filtered and containing seat assignments
    chamber: null,
    prevent_hover: false,
    over_seat: null,
    cur_button: null,
};

const HOUSE = 0;
const SENATE = 1;
const chamber_str = {
    [HOUSE]: "House",
    [SENATE]: "Senate",
}

const vote_codes = {
    0: "not_member", // Not a member when vote was taken
    1: "yea", // Yea
    2: "skip", // Paired Yea (part of a non-voting pair with an opposing member)
    3: "skip", // Announced Yea (it was announced that this member would have voted yea if present)
    4: "skip", // Announced Nay
    5: "skip", // Paired Nay
    6: "nay", // Nay
    7: "skip", // Present (some Congreses)
    8: "skip", // Present (some Congresses)
    9: "skip", // Not Voting(Abstention)
    100: "skip" // No entry in vote database
};

const vote_colors = {
    yea: {
        100: "#3214fd",
        200: "#ff0030",
        328: "#40ff00",
    },
    nay: {
        100: "#d3deff",
        200: "#ffd8e9",
        328: "#d3ffde",

    },
    skip: {
        100: "#999999",
        200: "#999999",
        328: "#999999",
    },
};

const party_short = {
    100: "D",
    200: "R",
    328: "I",
};

const party_order_scores = {
    100: 10,
    328: 20,
    200: 30,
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
    first_vote: 22,
    last_vote: 23,
    chamber_col_key: 24,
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

/************************************** Chamber ***************************************************/

// Returns: sorted array of svg elements in the proper layout, but not assigned
function chamber_seats(which_chamber, how_many) {
    let svg = document.querySelector("#chamber");
    const scale = svg.clientHeight / 450.0;
    const vb_width = svg.clientWidth / scale;
    console.log(svg.clientWidth, svg.clientHeight, vb_width, scale);
    svg.setAttribute("viewBox", `0 0 ${vb_width} 450`);
    const svgWidth = vb_width;
    const svgHeight = 450;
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
    // My: a y coordinate that points up. Transformed with svgHeight-My
    const origin_x = svgWidth / 2; const origin_My = 22 + c_r;
    let seats = [];
    let seat_i = 0;
    for (var i=0; i<rows.length && seat_i<how_many; i++) {
        let theta = 0;
        let n = rows[i];
        for (let j=0; j<n && seat_i<how_many; j++) {
            let x = origin_x + r*degcos(theta);
            let My = origin_My + r*degsin(theta);
            let circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
            circle.setAttribute("cx", x.toString()); circle.setAttribute("cy", (svgHeight - My).toString());
            circle.setAttribute("r", c_r.toString());
            circle.setAttribute("fill", "#888888");
            circle.setAttribute("stroke", "black");
            circle.setAttribute("class", "seat");
            // XX Spots are ordered by angle, with row as a tie breaker
            circle.order = Math.floor(theta)*rows.length + i;
            circle.setAttribute("order", circle.order.toString());
            // XXX see load_rollcall
            circle.setAttribute("icpsr", "-1");
            seats.push(circle);
            theta += 180. / (n-1);
            seat_i += 1;
        }
        r += d_r;
    }
    seats.sort((a, b) => a.order - b.order)
    return seats;
}

function chamber_order_score(mem) {
    let party_score = party_order_scores[mem[MEM.party_code]];
    party_score = party_score ? party_score : 0;
    return party_score + Number(mem[MEM.nominate_dim1]);
}

function house_seat_groups(members) {
    let districts = {};
    let seat_groups = [];
    let group;
    for (let i=0; i<members.length; i++) {
        if (members[i][1] === "House") {
            let member = members[i];
            if (member[MEM.district_code] == 0) {
                console.assert(["VI", "PR", "MP", "GU", "DC", "AS"].includes(member[MEM.state]));
                continue;
            } else {
                // non voting territories
                if (["VI", "PR", "MP", "GU", "DC", "AS"].includes(member[MEM.state])) {
                    continue;
                }
                let district_code = member[MEM.state]+member[MEM.district_code].toString();
                if (districts[district_code]) {
                    group = districts[district_code];
                    group.push(member);
                    // sort by reverse time served(last vote - first vote)
                    group.sort((a, b) =>
                        (Number(b[MEM.last_vote])-Number(b[MEM.first_vote]))
                        -(Number(a[MEM.last_vote])-Number(a[MEM.first_vote])));
                } else {
                    group = [member];
                    districts[district_code] = group;
                    seat_groups.push(group);
                }
            }
        }
    }
    seat_groups.sort((a, b) => chamber_order_score(b[0])-chamber_order_score(a[0]));
    return seat_groups;
}

function senate_seat_groups(members) {
    let states = {};
    for (let i=0; i<members.length; i++) {
        if (members[i][1] === "Senate") {
            let member = members[i];
            let icpsr = member[MEM.icpsr];
            let state = member[MEM.state];
            if (states[state]) {
                states[state].push(member);
            } else {
                states[state] = [member];
            }
        }
    }
    let states_arr = Object.values(states);
    let seat_groups = [];
    for (let i=0; i<states_arr.length; i++) {
        let state = states_arr[i];
        // sort by start date
        state.sort((b, a) => (Number(b[MEM.first_vote])-Number(a[MEM.first_vote])));
        let groupA = [state[0]];
        let groupA_indices = [0];
        let groupA_i = 0;
        // Add senators who start immediately after the first senator finishes
        // to the same seat group, "group A". Group B is everyone not in group A.
        for (let j=1; j<state.length; j++) {
            if (Number(state[j][MEM.first_vote])>=Number(groupA[groupA_i][MEM.last_vote])) {
                groupA.push(state[j]);
                groupA_indices.push(j);
                groupA_i += 1;
            }
        }
        for (let j=groupA_indices.length-1; j>= 0 ; j--) {
            state.splice(groupA_indices[j], 1);
        }
        // sort by reverse time served(last vote - first vote)
        groupA.sort((b, a) =>
            (Number(a[MEM.last_vote])-Number(a[MEM.first_vote]))
            -(Number(b[MEM.last_vote])-Number(b[MEM.first_vote])));
        state.sort((b, a) =>
            (Number(a[MEM.last_vote])-Number(a[MEM.first_vote]))
            -(Number(b[MEM.last_vote])-Number(b[MEM.first_vote])));
        seat_groups.push(groupA);
        if (state.length) {
            seat_groups.push(state);
        } else {
            // PA only had one senator in the 2nd Congress
            console.log(`No second senator found in ${groupA[0][MEM.state]}`);
        }
    }
    seat_groups.sort((a, b) => chamber_order_score(b[0])-chamber_order_score(a[0]));
    return seat_groups;
}

/*
  Returns: map in the form { [icpsr]: seat }
*/
function assign_seats(seat_groups, chamber_seats) {
    let result = {};
    let seat_i = 0;
    for (let i=0; i<seat_groups.length; i++) {
        let group = seat_groups[i];
        for (let j=0; j<group.length; j++) {
            let mem = group[j];
            result[mem[MEM.icpsr]] = chamber_seats[seat_i];
        }
        seat_i += 1;
    }
    return result;
}

function init_chamber(which_chamber, rollcalls, votes, members) {
    let chamber = { which: which_chamber,
                    rollcall: 1
                };

    let seat_groups;
    if (which_chamber==HOUSE) {
        seat_groups = house_seat_groups(members);
    } else {
        seat_groups = senate_seat_groups(members);
    }

    chamber.seats = chamber_seats(which_chamber, seat_groups.length);

    chamber.members = members;
    chamber.n_members = st.members.length;

    chamber.icpsr_to_member = {};
    for (let i=0; i<members.length; i++) {
        let mem = members[i];
        chamber.icpsr_to_member[mem[MEM.icpsr]] = mem;
    }
    chamber.icpsr_to_seat = assign_seats(seat_groups, chamber.seats);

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
}

function dist(x1, y1, x2, y2) {
    return ((x2-x1)**2 + (y2-y1)**2)**0.5;
}

function close_popup() {
    st.over_seat.setAttribute("stroke-width", "1");
    st.over_seat.setAttribute("stroke", "#000");
    st.over_seat = null;
    const popup = document.getElementById("member-popup");
    popup.setAttribute("persist", "false");
    popup.style.visibility = "hidden";
}

function show_member_popup(seat_el, persist) {
    if (st.over_seat) {
        st.over_seat.setAttribute("stroke-width", "1");
        st.over_seat.setAttribute("stroke", "#000");
    }
    const rect = seat_el.getBoundingClientRect();
    const elem_x = rect.x;
    const elem_y = rect.y;
    const no_hit_r = 0;
    const popup = document.querySelector("#member-popup");
    const parent_rect = popup.parentNode.getBoundingClientRect();
    const parent_x = parent_rect.x;
    const parent_y = parent_rect.y;
    popup.style.visibility = "visible";
    const r = (rect.width / 2);
    const off_x = (r - 2) * Math.cos(Math.PI / 3);
    const off_y = (r - 2) * Math.sin(Math.PI / 3);
    popup.style.left = Math.round(elem_x + r + off_x - parent_x)+"px";
    popup.style.top = Math.round(elem_y + r - off_y - popup.clientHeight-parent_y)+"px";
    const icpsr = seat_el.getAttribute("icpsr");
    const member = st.chamber.icpsr_to_member[icpsr];
    if (persist) {
        popup.setAttribute("persist", "true");
        seat_el.setAttribute("stroke", "#0ff");
        seat_el.setAttribute("stroke-width", "1");
    } else {
        popup.setAttribute("persist", "false");
        seat_el.setAttribute("stroke", "#000");
    }
    if (!member) { // XXX see load_rollcall
        popup.innerHTML = "Vacant";
    } else {
        popup.innerHTML = member[MEM.bioname];
    }
    st.over_seat = seat_el;
}

function reset_vote(chamber) {
    for (var i=0; i<chamber.seats.length; i++) {
        chamber.seats[i].setAttribute("icpsr", "-1");
        chamber.seats[i].setAttribute("fill", "#888888");
    }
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
    // Split the date by hand: new Date("YYYY-MM-DD") parses as UTC, which shows the previous day
    // in US time zones.
    const [year, month, day] = row[RC.date].split("-").map(Number);
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const rc_date = `${months[month-1]} ${day}, ${year}`;
    const trimmed_desc = row[RC.vote_desc].trim();
    const trimmed_dtl = row[RC.dtl_desc].trim();
    const details = trimmed_desc ? trimmed_desc : (trimmed_dtl ? trimmed_dtl : "");

    box.innerHTML = `<div style='color: #000; flex: 0 0 auto; margin-right: 10px;'>${rc_date} </div><div style='min-width: 0; margin-left: auto;'><div class='rc-desc'><span style='font-weight: 600;'>Vote ${row[RC.rollnumber]}. </span>`
        + (trimmed_billnum ?  `<span style='font-weight: normal;'>${trimmed_billnum} </span>` : "")
        + details
        + ` <span style='font-style: italic;'>${row[RC.vote_question]}</span></div></div>`;
}

function update_label(rollcall, vote_cmp) {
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
                if (party_short[e[0]]) {
                    const color = vote_colors[vote_types[i]][e[0]];
                    const badge_color = badge_text_color(color);
                    // const border = badge_color === "black" ? "border: 1px solid #404040;" : "";
                    const border = "border: 1px solid #202020;"
                    parts.push(`<span style="background-color:${color};color:${badge_color};border-radius:4px;${border}padding:0 5px">${party_short[e[0]]}: ${e[1]}</span>`);
                } else {
                    n_others += e[1];
                }
            }
            if (n_others) {
                const color = vote_colors[vote_types[i]][328];
                const badge_color = badge_text_color(color);
                const border = "border: 1px solid #202020;"
                parts.push(`<span style="background-color:${color};color:${badge_color};border-radius:4px;${border}padding:0 5px">O: ${n_others}</span>`);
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
    not_voting_label.innerHTML = `<span style="background-color:#999999;color:black;border-radius:4px;border: 1px solid #202020;padding:0 5px">Not Voting: ${n_not_voting}</span>`;

    reposition_label();
}

function object_sum(obj) {
    let res = 0;
    for ([key, value] of Object.entries(obj)) {
        res += value;
    }
    return res;
}

function load_rollcall(chamber, rollnum) {
    /*
       Sometimes a member is not listed at all on a vote, so we assign ids to
       every seat based on members' first and last votes(I still don't have
       their definitive start and end dates). However, if a member missed the
       *first few* or *last few* votes of their term, they can't be found and
       their seat will be listed as "Vacant".
    */
    const votes = chamber.votes;
    const n_members = chamber.n_members;
    console.log(`${n_members} in chamber table`);
    const chamber_str = chamber.which == HOUSE ? "House" : "Senate";
    let vote_cmp = { yea: { }, nay: { }, skip: { }};
    let misses = 0;
    for(const member of chamber.members) {
        let icpsr = member[MEM.icpsr];
        if (rollnum < member[MEM.first_vote]|| rollnum > member[MEM.last_vote]) {
            // presumably not in office at the time of the vote
            continue;
        }
        let col_key = Number(member[MEM.chamber_col_key]);
        let seat = chamber.icpsr_to_seat[icpsr];
        if (seat) {
            let party_code = member[MEM.party_code];
            let vote = votes[(rollnum-1)*n_members+col_key];
            let vote_code = vote ? vote_codes[vote] : vote_codes[100];
            let fill = vote_colors[vote_code][party_code] ? vote_colors[vote_code][party_code]
                : vote_colors[vote_code][328];
            if (vote_cmp[vote_code][party_code]) {
                vote_cmp[vote_code][party_code] += 1;
            } else {
                vote_cmp[vote_code][party_code] = 1;
            }
            seat.setAttribute("fill", fill);
            seat.setAttribute("icpsr", icpsr);
        } else {
            misses += 1;
        }
    }
    // Find seats that are still unaccounted for
    for (let i=0; i<chamber.seats.length; i++) {
        if (!chamber.icpsr_to_member[chamber.seats[i].getAttribute("icpsr")]) { // unknown member
            if (vote_cmp.skip[328]) {
                vote_cmp.skip[328] += 1;
            } else {
                vote_cmp.skip[328] = 1;
            }
        }
    }
    const rc = chamber.rollcalls[rollnum-1];
    if (object_sum(vote_cmp.yea) !== Number(rc[RC.yea_count])) {
        console.log(`Yea count mismatch: ${object_sum(vote_cmp.yea)} vs ${Number(rc[RC.yea_count])}`);
    }
    if (object_sum(vote_cmp.nay) !== Number(rc[RC.nay_count])) {
        console.log(`Nay count mismatch: ${object_sum(vote_cmp.nay)} vs ${Number(rc[RC.nay_count])}`);
    }
    update_chamber_rollcall_info(rc);
    update_label(rc, vote_cmp);
}

// This handles mouse moves for the whole document. That way it can remove the popup when necessary
// even if the move is outside the chamber rect.
function chamber_mousemove(event) {
    const elem = event.target;
    const popup = document.querySelector("#member-popup");
    if (elem.tagName === "circle" && elem.getAttribute("class") == "seat") {
        const elem_r = Number(elem.getAttribute("r"));
        if (!(elem == st.over_seat) && popup.getAttribute("persist")!=="true" && !st.prevent_hover) {
            show_member_popup(elem, false);
        }
    } else if (elem !== popup) {
        if (st.over_seat && popup.getAttribute("persist")!=="true") {
            close_popup();
        }
    }
}

function chamber_mousedown(event) {
    const popup = document.querySelector("#member-popup");
    const rect = st.chamber_svg.getBoundingClientRect();
    if (event.target !== popup && st.over_seat && xy_in_rect(event.clientX, event.clientY, rect)) {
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

function reposition_label() {
    const summ = document.querySelector("#vote-summary");
    const normal_w = 800;
    const normal_size = 0.85;
    const rect = st.chamber_svg.getBoundingClientRect();
    const svg_w = rect.width;
    const svg_h = rect.height;
    summ.style.fontSize = (normal_size * (svg_w/normal_w)).toString() + "rem";
    const w = summ.clientWidth;
    summ.style.top = (0.77 * svg_h).toString() + "px";
    summ.style.left = (0.5 * svg_w - 0.5*w).toString() + "px";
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

    reposition_label();
}

/******** Member search **********/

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

function select_member_result(el)
{
    const results_box = el.parentNode;
    const old_i = results_box.getAttribute("sel-index");
    if (old_i.length !== 0) {
        old_el = results_box.children[Number(old_i)];
        old_el.style.backgroundColor = "#fff";
    }
    results_box.setAttribute("sel-index", Number(el.getAttribute("i")));
    results_box.setAttribute("sel-icpsr", Number(el.getAttribute("icpsr")));
    el.style.backgroundColor = "#ddd";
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

    show_member_popup(st.chamber.icpsr_to_seat[Number(el.getAttribute("icpsr"))], true);
}

function search_members(ev)
{
    const query = ev.target.value;
    const results_box = document.getElementById("search-members-results");
    let results = [];
    if (query) {
        results_box.innerHTML = "";
        let i = 0;
        for(const member of st.chamber.members) {
            if (member[MEM.bioname].toLowerCase().includes(query.toLowerCase())
                && st.chamber.rollcall >= Number(member[MEM.first_vote])
                && st.chamber.rollcall <= Number(member[MEM.last_vote])) {
                const r = document.createElement("div");
                r.setAttribute("class", "search-members-result");
                r.setAttribute("icpsr", member[MEM.icpsr]);
                r.setAttribute("i", i);
                r.innerHTML = member[MEM.bioname];
                r.addEventListener("mouseenter", (e) => select_member_result(e.target));
                r.addEventListener("mousedown", (e) => member_search_result_chosen(e.target));
                results_box.appendChild(r);
                i++;
            }
        }
        results_box.style.visibility = "visible";
        if (results_box.children.length > 0) {
            results_box.setAttribute("sel-index", "");
            results_box.setAttribute("sel-icpsr", "");
            select_member_result(results_box.children[0]);
        }
    } else {
        results_box.style.visibility = "hidden";
        results_box.setAttribute("sel-index", "");
        results_box.setAttribute("sel-icpsr", "");
    }
}

function search_members_input_keydown(ev) {
    const results_box = document.getElementById("search-members-results");
    const sel_i = results_box.getAttribute("sel-index");
    let next_sel_i = -1;
    if (ev.key === "Enter") {
        if (sel_i && sel_i.length > 0) {
            member_search_result_chosen(results_box.children[Number(sel_i)]);
        }
    } else if (ev.key == "ArrowDown") {
        if (sel_i && sel_i.length > 0) {
            next_sel_i = Number(sel_i) == results_box.children.length - 1? 0 : Number(sel_i) + 1;
        }
    } else if (ev.key == "ArrowUp") {
        if (sel_i && sel_i.length > 0) {
            next_sel_i = Number(sel_i) == 0 ? results_box.children.length - 1: Number(sel_i) - 1;
        }
    }
    if (next_sel_i >= 0) {
        select_member_result(results_box.children[next_sel_i]);
        ev.preventDefault();
    }
}

/************************************** Rollcall table ********************************************/

function rollcall_matches(row, query) {
    if (!query) {
        return true;
    }
    const search_text = row[RC.bill_number] + row[RC.vote_desc] + row[RC.vote_question] + row[RC.dtl_desc];
    return search_text.toLowerCase().includes(query.toLowerCase());
}

function rollcall_list_entry_content(row) {
    const trimmed_billnum = row[RC.bill_number].trim();
    const rc_date = row[RC.date];
    const trimmed_desc = row[RC.vote_desc].trim();
    const trimmed_dtl = row[RC.dtl_desc].trim();
    const details = trimmed_desc ? trimmed_desc : (trimmed_dtl ? trimmed_dtl : "");
    const result_str = row[RC.vote_result] ? `: <span style='font-style: normal;'<span>${row[RC.vote_result]}</span>` : "";

    return "<div style='flex: 0 0 auto; margin-right: 5px; display: flex; flex-direction: column; justify-content: center'>"
        + `<div> ${row[RC.rollnumber].toString()}`
        + (trimmed_billnum ?  ". <span style='color: black;'>" + trimmed_billnum + " </span></div>" : "</div>")
        + `<div style='color: #666;grid-column: 1;grid-row: 2;'>${rc_date}</div>`
        + "</div><div class='rc-info' style='flex: 1 1 auto; display: flex; flex-direction: column; justify-content: center; align-items: center;'>"
        + `<div>${details}</div>`
        + `<div style='color: #666666;'>${row[RC.vote_question]}${result_str}</div>`
        + "</div>";
}

function rollcall_table(rollcalls, which_chamber, query) {
    const chamber_str = which_chamber === HOUSE ? "House" : "Senate";
    const tbl = document.querySelector("#rollcalls");
    tbl.addEventListener("click", rollcall_table_clicked);
    tbl.innerHTML = "";
    for (let i=0; i<rollcalls.length; i++) {
        let row = rollcalls[i];
        if (row[RC.chamber]===chamber_str && rollcall_matches(row, query)) {
            // let tr = tbl.appendChild(document.createElement("tr"));
            // var td = tr.appendChild(document.createElement("td"));
            let button = tbl.appendChild(document.createElement("div"));
            button.style.width = "100%";
            button.className = "vote-button";
            button.setAttribute("vote-number", row[RC.rollnumber].toString());
            button.innerHTML = rollcall_list_entry_content(row);
        }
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
    button.style.userSelect = "auto";
    // const table = document.querySelector("#rollcalls");
    // table.scrollTo(0, button.offsetTop);
    const row = st.chamber.rollcalls[vote_n - 1];
    const voteview = document.createElement("div");
    voteview.style.marginTop = "5px";
    const voteview_link = document.createElement("a");
    voteview.appendChild(voteview_link);
    const vote_code = "R"
                      + (st.chamber.which===HOUSE ? "H"  : "S")
                      + ("00" + st.congress_selector.value).slice(-3)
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
    button.style.userSelect = "";
    const vote_n = Number(button.getAttribute("vote-number"));
    const row = st.chamber.rollcalls[vote_n - 1];
    button.innerHTML = rollcall_list_entry_content(row);
}

function rollcall_clicked(button) {
    if (st.cur_button === button) {
        return;
    }
    reset_vote(st.chamber);
    if (st.cur_button) {
        unexpand_button(st.cur_button);
    }
    let vote_n = Number(button.getAttribute("vote-number"));
    st.chamber.rollcall = vote_n;
    st.cur_button = button;
    load_rollcall(st.chamber, vote_n);
    expand_button(button, vote_n);
}

function rollcall_table_clicked(event) {
    const button = event.target.closest(".vote-button");
    if (button)
        rollcall_clicked(button);
}

/************************************** Selections/main *******************************************/

/* All of this is to prevent hover from being active when chamber/congress selectors are open */
function congress_or_chamber_selector_opened(event) {
    st.prevent_hover = true;
}

function congress_or_chamber_selector_closed(event) {
    st.prevent_hover = false;
}

function congress_or_chamber_selected(event) {
    const select_congress = document.querySelector("#select-congress");
    const select_chamber = document.querySelector("#select-chamber");
    let chamber = select_chamber.value=="House" ? HOUSE : SENATE;
    st.cur_button = null;
    fetch_congress_run_main(Number(select_congress.value), chamber);
}

function setup_congress_selector(initial_congress_n) {
    const selector = document.querySelector("#select-congress")
    const n_congresses = 119;
    for (let i=1; i<n_congresses+1; i++) {
        const c = document.createElement("option");
        c.setAttribute("value", i.toString());
        const normal_endings = [ "th", "st", "nd", "rd", "th", "th", "th", "th", "th", "th"];
        const ordinal = i.toString() + (((i%100) >= 10 && (i%100) < 20 ) ? "th" : normal_endings[i % 10]);
        const start_year = 1789 + 2*(i-1);
        const end_year = start_year + 2;
        c.innerHTML = ordinal + " Congress (" + start_year.toString() + "-" + end_year.toString() + ")";
        selector.appendChild(c);
    }
    st.congress_selector = selector;
    selector.value = initial_congress_n.toString();
    selector.addEventListener("change", congress_or_chamber_selected);
    selector.addEventListener("focus", congress_or_chamber_selector_opened);
    selector.addEventListener("blur", congress_or_chamber_selector_closed);
}

function search_rollcalls(ev)
{
    const query = ev.target.value;
    rollcall_table(st.chamber.rollcalls, st.chamber.which, query);
}

function setup_search_bars()
{
    const search_members_input = document.getElementById("search-members-input");
    search_members_input.addEventListener("input", search_members);
    search_members_input.addEventListener("focus", search_members);
    search_members_input.addEventListener("blur", (event)=>{
        const results_box = document.getElementById("search-members-results");
        results_box.style.visibility = "hidden";
    });
    search_members_input.addEventListener("keydown", search_members_input_keydown);

    const search_rollcalls_input = document.getElementById("search-rollcalls-input");
    search_rollcalls_input.addEventListener("input", search_rollcalls);
}


function congress_main(members_str, rollcalls_str, votes_buf, congress_n, chamber) {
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

    // // Load whichever chamber is selected, on first run this is the House
    draw_chamber(st.chamber);
    // xx load current search-box query?
    rollcall_table(st.chamber.rollcalls, st.chamber.which, "");

    const select_chamber = document.querySelector("#select-chamber");
    select_chamber.addEventListener("change", congress_or_chamber_selected);
    select_chamber.addEventListener("focus", congress_or_chamber_selector_opened);
    select_chamber.addEventListener("blur", congress_or_chamber_selector_closed);

    load_rollcall(st.chamber, st.chamber.rollcall);

    setup_search_bars();

    if (!st.congress_selector) { // first run
        setup_congress_selector(congress_n);
    }
}

function fetch_congress_run_main(congress_n, chamber) {
    const chamber_str = chamber == HOUSE ? "H" : "S";
    const membersPromise = fetch(`data/${chamber_str}${congress_n}_members.csv`).then(response => response.text());
    const rollcallsPromise = fetch(`data/${chamber_str}${congress_n}_rollcalls.csv` ).then(response => response.text());
    const votesPromise = fetch(`data/${chamber_str}${congress_n}_votematrix`).then(response => response.arrayBuffer());

    Promise.all([membersPromise, rollcallsPromise, votesPromise]).then(values => congress_main(...values, congress_n, chamber));
}

function handle_resize(event) {
    const chamber_box = document.getElementById("chamber-box");
    const rollcalls_box = document.getElementById("rollcalls-box");
    const w2 = 1720;
    const w1 = 1300;
    // e.g. 76vw -> .76
    const chamber_p = .70;
    const rollcalls_p = .26;
    console.log(chamber_p, rollcalls_p);
    const both_p = chamber_p + rollcalls_p;
    const padding_p = 1 - chamber_p - rollcalls_p;
    const gap = 10;
    const wprime = window.innerWidth - gap;
    if (wprime > w2) {
        // full padding above w2
        const padding = padding_p * window.innerWidth;
        const chamber_w = (wprime - padding) * (chamber_p / both_p);
        chamber_box.style.width = Math.round(chamber_w).toString() + "px";
        const rollcalls_w = (wprime - padding) * (rollcalls_p / both_p);
        rollcalls_box.style.width = Math.round(rollcalls_w).toString() + "px";
    } else if (wprime > w1) {
        // padding scales down between w2 and w1
        const padding = ((wprime - w1) / (w2 - w1)) * padding_p * window.innerWidth;
        const chamber_w = (wprime - padding) * (chamber_p / both_p);
        chamber_box.style.width = Math.round(chamber_w).toString() + "px";
        const rollcalls_w = (wprime - padding) * (rollcalls_p / both_p);
        rollcalls_box.style.width = Math.round(rollcalls_w).toString() + "px";
    } else {
        // no padding below w1
        chamber_box.style.width = Math.round((chamber_p/both_p)*wprime).toString() + "px";
        rollcalls_box.style.width = Math.round((rollcalls_p/both_p)*wprime).toString() + "px";
    }
    resize_chamber();
}

function main() {
    window.addEventListener("resize", handle_resize);

    fetch_congress_run_main(119, HOUSE);

    // prevent double click from annoyingly selecting text
    document.addEventListener("mousedown", function(event) {
      if (event.detail > 1) {
        event.preventDefault();
      }
    }, false);
}

// do not run when imported from test harness
if (typeof window !== 'undefined') {
    main();
}

/*
Refs:
[1] https://stackoverflow.com/a/14991797/3137916
*/