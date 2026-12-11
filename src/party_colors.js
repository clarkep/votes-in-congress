// Party display info, keyed by Voteview party_code. The color scheme was developed by Claude to keep
// like parties roughly colored alike; I can't vouch for its complete accuracy.
const party_info = {
    100: { name: "Democrat", short: "D", yea: "#3214fd", nay: "#d3deff", hue: "D", group: "major" },
    200: { name: "Republican", short: "R", yea: "#ff0030", nay: "#ffd8e9", hue: "R", group: "major" },
    328: { name: "Independent", short: "I", yea: "#40ff00", nay: "#d3ffde", hue: "I", group: "major" },
// Jeffersonian and Jacksonian lineage. Cool hues that lead to Democratic blue: teal, then sky blue.
    4000: { name: "Anti-Administration", short: "AA", yea: "#00a890", nay: "#b1dcd1", hue: "teal", group: "cool" },
    13: { name: "Democrat-Republican", short: "DR", yea: "#00a890", nay: "#b1dcd1", hue: "teal", group: "cool" },
    1346: { name: "Jackson Republican", short: "JR", yea: "#00a8ff", nay: "#b5deff", hue: "sky", group: "cool" },
    555: { name: "Jackson", short: "J", yea: "#00a8ff", nay: "#b5deff", hue: "sky", group: "cool" },
// Federalist, National Republican and Whig lineage. Warm hues that lead to Republican red: orange, then amber, then gold.
    5000: { name: "Pro-Administration", short: "PA", yea: "#ff8a00", nay: "#ffd4b5", hue: "orange", group: "warm" },
    1: { name: "Federalist", short: "F", yea: "#ff8a00", nay: "#ffd4b5", hue: "orange", group: "warm" },
    8888: { name: "Adams-Clay Republican", short: "ACR", yea: "#d95f00", nay: "#f5c1a8", hue: "amber", group: "warm" },
    22: { name: "Adams", short: "A", yea: "#d95f00", nay: "#f5c1a8", hue: "amber", group: "warm" },
    1275: { name: "Anti-Jackson", short: "AJ", yea: "#d95f00", nay: "#f5c1a8", hue: "amber", group: "warm" },
    29: { name: "Whig", short: "W", yea: "#e0a400", nay: "#f4dcb0", hue: "gold", group: "warm" },
// Federalists of the 18th Congress. Split by 1824 presidential candidate. Each takes a dark shade next to its candidate's faction color.
    8000: { name: "Adams-Clay Federalist", short: "ACF", yea: "#8a3c00", nay: "#d3af9d", hue: "amberdk", group: "fed1824" },
    7000: { name: "Jackson Federalist", short: "JF", yea: "#18448c", nay: "#9eb2d3", hue: "navy", group: "fed1824" },
    6000: { name: "Crawford Federalist", short: "CF", yea: "#7d0563", nay: "#cfa1bf", hue: "plum", group: "fed1824" },
    7777: { name: "Crawford Republican", short: "CR", yea: "#9351bd", nay: "#d3bae7", hue: "purple", group: "third" },
// The third force of each era. Purple. No two of these overlap in time.
    26: { name: "Anti Masonic", short: "AM", yea: "#9351bd", nay: "#d3bae7", hue: "purple", group: "third" },
    310: { name: "American", short: "Am", yea: "#9351bd", nay: "#d3bae7", hue: "purple", group: "third" },
    370: { name: "Progressive", short: "P", yea: "#9351bd", nay: "#d3bae7", hue: "purple", group: "third" },
// Anti-slavery, agrarian and farmer-labor parties. Forest green. No two of these overlap in time.
    1111: { name: "Liberty", short: "Lty", yea: "#0f8a3c", nay: "#aad0af", hue: "forest", group: "reform" },
    300: { name: "Free Soil", short: "FS", yea: "#0f8a3c", nay: "#aad0af", hue: "forest", group: "reform" },
    326: { name: "National Greenbacker", short: "G", yea: "#0f8a3c", nay: "#aad0af", hue: "forest", group: "reform" },
    340: { name: "Populist", short: "Pop", yea: "#0f8a3c", nay: "#aad0af", hue: "forest", group: "reform" },
    537: { name: "Farmer-Labor", short: "FL", yea: "#0f8a3c", nay: "#aad0af", hue: "forest", group: "reform" },
// Socialist and labor parties. Rose, a pink that stays clear of Republican red. The second American Labor code sits beside a
// Socialist in the 69th House, so it gets pink.
    380: { name: "Socialist", short: "Soc", yea: "#ff85a8", nay: "#ffd2dc", hue: "rose", group: "left" },
    522: { name: "American Labor", short: "AL", yea: "#ff85a8", nay: "#ffd2dc", hue: "rose", group: "left" },
    523: { name: "American Labor", short: "AL", yea: "#f558ed", nay: "#ffc4f8", hue: "pink", group: "left" },
// Democratic splinters. Sky blue, like Jackson. Navy for a second splinter in the same chamber.
    329: { name: "Independent Democrat", short: "ID", yea: "#00a8ff", nay: "#b5deff", hue: "sky", group: "demfac" },
    108: { name: "Anti-Lecompton Democrat", short: "ALD", yea: "#18448c", nay: "#9eb2d3", hue: "navy", group: "demfac" },
    117: { name: "Readjuster Democrat", short: "RaD", yea: "#18448c", nay: "#9eb2d3", hue: "navy", group: "demfac" },
// Republican splinters. Plum. Pink or peach when plum or sky blue is already taken in that chamber.
    331: { name: "Independent Republican", short: "IR", yea: "#7d0563", nay: "#cfa1bf", hue: "plum", group: "repfac" },
    213: { name: "Progressive Republican", short: "PR", yea: "#7d0563", nay: "#cfa1bf", hue: "plum", group: "repfac" },
    208: { name: "Liberal Republican", short: "LR", yea: "#fba962", nay: "#ffdec3", hue: "peach", group: "repfac" },
    354: { name: "Silver Republican", short: "SvR", yea: "#f558ed", nay: "#ffc4f8", hue: "pink", group: "repfac" },
    1116: { name: "Conservative Republican", short: "ConR", yea: "#f558ed", nay: "#ffc4f8", hue: "pink", group: "repfac" },
// States' rights and Southern conservatives. Dark brown.
    44: { name: "Nullifier", short: "N", yea: "#5c3a1e", nay: "#bcab9f", hue: "cocoa", group: "south" },
    46: { name: "States Rights", short: "StR", yea: "#5c3a1e", nay: "#bcab9f", hue: "cocoa", group: "south" },
    112: { name: "Conservative", short: "Con", yea: "#5c3a1e", nay: "#bcab9f", hue: "cocoa", group: "south" },
// Opposition and Union labels around the Civil War. Slate for the catch-all labels; orange, teal and aqua keep the Unionist
// groups of the 37th to 39th apart.
    3333: { name: "Opposition", short: "Op", yea: "#6b8299", nay: "#c2cbd5", hue: "slate", group: "union" },
    3334: { name: "Opposition", short: "Op", yea: "#6b8299", nay: "#c2cbd5", hue: "slate", group: "union" },
    4444: { name: "Union", short: "U", yea: "#6b8299", nay: "#c2cbd5", hue: "slate", group: "union" },
    355: { name: "Union", short: "U", yea: "#6b8299", nay: "#c2cbd5", hue: "slate", group: "union" },
    206: { name: "Unionist", short: "U", yea: "#ff8a00", nay: "#ffd4b5", hue: "orange", group: "union" },
    203: { name: "Unconditional Unionist", short: "UU", yea: "#00a890", nay: "#b1dcd1", hue: "teal", group: "union" },
    37: { name: "Constitutional Unionist", short: "CU", yea: "#1fc7ad", nay: "#b9e9dd", hue: "aqua", group: "union" },
// Small one-off parties. Whichever color above is free in the congresses where they appear.
    1060: { name: "Silver", short: "S", yea: "#6b8299", nay: "#c2cbd5", hue: "slate", group: "oneoff" },
    403: { name: "Law and Order", short: "LO", yea: "#6b8299", nay: "#c2cbd5", hue: "slate", group: "oneoff" },
    356: { name: "Union Labor", short: "UL", yea: "#5c3a1e", nay: "#bcab9f", hue: "cocoa", group: "oneoff" },
    114: { name: "Readjuster", short: "Ra", yea: "#1fc7ad", nay: "#b9e9dd", hue: "aqua", group: "oneoff" },
    603: { name: "Independent Whig", short: "IW", yea: "#1fc7ad", nay: "#b9e9dd", hue: "aqua", group: "oneoff" },
    347: { name: "Prohibitionist", short: "Proh", yea: "#e0a400", nay: "#f4dcb0", hue: "gold", group: "oneoff" },
    402: { name: "Liberal", short: "Lib", yea: "#e0a400", nay: "#f4dcb0", hue: "gold", group: "oneoff" },
};
