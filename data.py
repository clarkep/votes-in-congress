#!/usr/bin/env python3

import csv
import os
import pdb
import gzip
import json
import glob
import shutil
import time
import argparse
import http.client
import urllib.request

CURRENT_CONGRESS = 119

VOTEVIEW_URL = "https://voteview.com/static/data/out"

MEM_congress = 0
MEM_chamber = 1
MEM_icpsr = 2
MEM_state_icpsr = 3
MEM_district_code = 4
MEM_state_abbrev = 5
MEM_party_code = 6
MEM_occupancy = 7
MEM_last_means = 8
MEM_bioname = 9
MEM_bioguide_id = 10
MEM_born = 11
MEM_died = 12
MEM_nominate_dim1 = 13
MEM_nominate_dim2 = 14
MEM_nominate_log_likelihood = 15
MEM_nominate_geo_mean_probability = 16
MEM_nominate_number_of_votes = 17
MEM_nominate_number_of_errors = 18
MEM_conditional = 19
MEM_nokken_poole_dim1 = 20
MEM_nokken_poole_dim2 = 21
MEM_chamber_col_key = 22

RC_congress = 0
RC_chamber = 1
RC_rollnumber = 2
RC_date = 3
RC_session = 4
RC_clerk_rollnumber = 5
RC_majority_requirement = 6
RC_yea_count = 7
RC_nay_count = 8
RC_nominate_mid_1 = 9
RC_nominate_mid_2 = 10
RC_nominate_spread_1 = 11
RC_nominate_spread_2 = 12
RC_nominate_log_likelihood = 13
RC_bill_number = 14
RC_vote_result = 15
RC_vote_desc = 16
RC_vote_question = 17
RC_dtl_desc = 18

VT_congress = 0
VT_chamber = 1
VT_rollnumber = 2
VT_icpsr = 3
VT_cast_code = 4
VT_prob = 5

ALL_congress = 0
ALL_chamber = 1

# The header of each kind of raw file. The pipeline and the site both find columns by position
# (the constants above, and their copies in src/graph.js), so the order matters.
RAW_FILES = ["members", "rollcalls", "votes"]
RAW_COLUMNS = {
    "members": ["congress", "chamber", "icpsr", "state_icpsr", "district_code", "state_abbrev",
                "party_code", "occupancy", "last_means", "bioname", "bioguide_id", "born", "died",
                "nominate_dim1", "nominate_dim2", "nominate_log_likelihood",
                "nominate_geo_mean_probability", "nominate_number_of_votes",
                "nominate_number_of_errors", "conditional", "nokken_poole_dim1",
                "nokken_poole_dim2"],
    "rollcalls": ["congress", "chamber", "rollnumber", "date", "session", "clerk_rollnumber",
                  "majority_requirement", "yea_count", "nay_count", "nominate_mid_1",
                  "nominate_mid_2", "nominate_spread_1", "nominate_spread_2",
                  "nominate_log_likelihood", "bill_number", "vote_result", "vote_desc",
                  "vote_question", "dtl_desc"],
    "votes": ["congress", "chamber", "rollnumber", "icpsr", "cast_code", "prob"],
}

####################################################################################################

def download_raw(name, raw_dir="raw", tries=3):
    # name is "HSall" or "HS<congress>". Downloads the members, rollcalls and votes files.
    os.makedirs(raw_dir, exist_ok=True)
    for kind in ["members", "rollcalls", "votes"]:
        fn = f"{name}_{kind}.csv"
        url = f"{VOTEVIEW_URL}/{kind}/{fn}"
        path = f"{raw_dir}/{fn}"
        # Download to a temporary file so that a failed download doesn't overwrite the existing one
        tmp_path = path + ".part"
        for attempt in range(1, tries+1):
            try:
                with urllib.request.urlopen(url, timeout=60) as resp, open(tmp_path, "wb") as f:
                    expected = resp.headers.get("Content-Length")
                    shutil.copyfileobj(resp, f, 1 << 20)
                size = os.path.getsize(tmp_path)
                if expected is not None and size != int(expected):
                    raise OSError(f"got {size} of {expected} bytes")
                with open(tmp_path, "rb") as f:
                    if f.read(9) != b"congress,":
                        raise OSError("doesn't look like a voteview csv")
                break
            except (OSError, http.client.HTTPException) as e:
                print(f"Downloading {fn} failed (attempt {attempt}/{tries}): {e}")
                if os.path.exists(tmp_path):
                    os.remove(tmp_path)
                if attempt == tries:
                    raise SystemExit(f"Could not download {url}")
                time.sleep(10)
        os.replace(tmp_path, path)
        print(f"Downloaded {fn} ({size/1e6:.1f} MB)")

def check_raw_columns(path, kind):
    # Stops the pipeline if a raw file doesn't have exactly the expected columns.
    expected = RAW_COLUMNS[kind]
    with open(path, "r", newline="", encoding="utf-8") as f:
        header = next(csv.reader(f), [])
    if header == expected:
        return
    problems = []
    missing = [col for col in expected if col not in header]
    unexpected = [col for col in header if col not in expected]
    if missing:
        problems.append("missing " + ", ".join(missing))
    if unexpected:
        problems.append("unexpected " + ", ".join(unexpected))
    if not problems:
        problems.append("columns are in a different order: " + ", ".join(header))
    raise SystemExit(f"{path}: not the expected {kind} columns ({'; '.join(problems)})")

def split_file_by_congress_and_chamber(fn, out_format, include_current=False):
    f = open(fn, "r", newline="", encoding="utf-8")
    chamber = None
    chamber_short = None
    congress = 1
    reader = csv.reader(f)
    header = next(reader)
    current = [header]
    party_col = header.index("party_code") if "party_code" in header else None
    for row in reader:
        # Congresses 115-117 have float-formatted party codes
        if party_col is not None and row[party_col]:
            row[party_col] = str(int(float(row[party_col])))
        if row[ALL_chamber] != chamber:
            if chamber:
                out = open(out_format.format(chamber_short, congress), mode="w+", newline="",\
                    encoding="utf-8")
                writer = csv.writer(out, lineterminator="\n")
                writer.writerows(current)
                out.close()
                congress = None
                chamber = None
            if row[ALL_chamber] == "House":
                chamber_short = "H"
            elif row[ALL_chamber] == "Senate":
                chamber_short = "S"
            else:
                # "President" is also a chamber
                continue
            if not include_current and int(row[ALL_congress]) == CURRENT_CONGRESS:
                continue
            chamber = row[ALL_chamber]
            congress = int(row[ALL_congress])
            print(congress, chamber)
            current = [header, row]
        else:
            current.append(row)
    if chamber:
        out = open(out_format.format(chamber_short, congress), mode="w+", newline="",\
            encoding="utf-8")
        writer = csv.writer(out, lineterminator="\n")
        writer.writerows(current)
        out.close()

# Useful for analysis, but no longer part of the pipeline.
def findFL(members_path, votes_path, out_path):
    f_members = open(members_path, "r", newline="", encoding="utf-8")
    f_votes = open(votes_path, "r", newline="", encoding="utf-8")
    members = {}
    r_members = csv.reader(f_members)
    result = []
    result.append(next(r_members))
    for row in r_members:
        # Some congresses (115-117) have float-formatted party codes, e.g. "200.0"
        if row[MEM_party_code]:
            row[MEM_party_code] = str(int(float(row[MEM_party_code])))
        result.append(row)
        members[row[MEM_icpsr]] = [9999999, -1]
    r_votes = csv.reader(f_votes)
    next(r_votes)
    not_found_members = []
    for row in r_votes:
        icpsr = str(int(float(row[VT_icpsr])))
        try:
            member_fl = members[icpsr]
        except KeyError:
            # 99869-99913 are the presidents so far. 999999 is actually a random House member.
            if not(99869 <= int(icpsr) < 999999) and (not icpsr in not_found_members):
                print("FindFL {}: member {} not found".format(members_path, icpsr))
                not_found_members.append(icpsr)
            continue
        if int(row[VT_rollnumber]) < member_fl[0]:
            member_fl[0] = int(row[VT_rollnumber])
        if int(row[VT_rollnumber]) > member_fl[1]:
            member_fl[1] = int(row[VT_rollnumber])
    if (len(result[0]) < MEM_last_roll): # not a re-run
        result[0] += [ "first_roll", "last_roll" ]
    for row in result[1:]:
        if (len(row) > MEM_last_roll): # a re-run
            row[MEM_first_roll] = members[row[MEM_icpsr]][0]
            row[MEM_last_roll] = members[row[MEM_icpsr]][1]
        else:
            row += members[row[MEM_icpsr]]
    f_members.close()
    f_votes.close()
    with open(out_path, mode="w+", newline="", encoding="utf-8") as out:
        w = csv.writer(out, lineterminator="\n")
        w.writerows(result)

def build_vote_matrix(members_path, votes_path, matrix_path):
    # augment members with keys
    member_rows = []
    icpsr_to_key = {}
    write_members = True
    key_i = 0
    with open(members_path, "r", newline="", encoding="utf-8") as f:
        r = csv.reader(f)
        header = next(r)
        # assert "first_roll" in header and "last_roll" in header
        if not "chamber_col_key" in header:
            header.append("chamber_col_key")
            member_rows.append(header)
            for row in r:
                icpsr = int(float(row[MEM_icpsr]))
                if not icpsr in icpsr_to_key:
                    icpsr_to_key[icpsr] = key_i
                    key_i += 1
                row.append(icpsr_to_key[icpsr])
                member_rows.append(row)
        else:
            write_members = False
            for row in r:
                icpsr = int(float(row[MEM_icpsr]))
                icpsr_to_key[icpsr] = int(row[MEM_chamber_col_key])
    if write_members:
        with open(members_path, mode="w+", newline="", encoding="utf-8") as out:
            w = csv.writer(out, lineterminator="\n")
            w.writerows(member_rows)
    # rollcall keys are the rollnumber(column 3) - 1.
    not_found_members = []
    vote_matrix_rows = 1
    vote_matrix = bytearray()
    matrix_row = bytearray(len(icpsr_to_key))
    row_i = 0
    with open(votes_path, "r", newline="", encoding="utf-8") as f:
        r = csv.reader(f)
        header = next(r)
        for row in r:
            rollnum = int(row[VT_rollnumber])
            icpsr = int(float(row[VT_icpsr]))
            if rollnum - 1 != row_i:
                row_i += 1
                assert rollnum - 1 == row_i, "Expected votes.csv to have simply increasing rollnum 1->max"
                vote_matrix += matrix_row
                matrix_row = bytearray(len(icpsr_to_key))
            # assert icpsr in icpsr_to_key, "Unexpected member while building vote matrix"
            if icpsr in icpsr_to_key:
                col_i = icpsr_to_key[icpsr]
                matrix_row[col_i] = int(float(row[VT_cast_code]))
            else:
                # 99869-99913 are the presidents so far. 999999 is a House member.
                if not(99869 <= int(icpsr) < 999999) and (not icpsr in not_found_members):
                    print(f"build_vote_matrix {votes_path}: Vote found for member {icpsr} with no member key")
                    not_found_members.append(icpsr)

    vote_matrix += matrix_row
    with open(matrix_path, mode="wb+") as out:
        out.write(vote_matrix)

def write_json_gz(path, obj):
    text = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    # mtime=0 keeps the output identical between runs
    compressed = gzip.compress(text.encode("utf-8"), compresslevel=9, mtime=0)
    with open(path, "wb") as f:
        f.write(compressed)
    return len(compressed)

def build_search_index(data_dir, congresses):
    # Builds the search indices from the split files. Each is a JSON object of columns {
    # name: [values...], ... }, with one entry per member per congress, or per rollcall, most
    # recent congress first. chamber is 0 for the House and 1 for the Senate.
    member_columns = ["congress", "chamber", "icpsr", "bioname", "party_code", "state"]
    rollcall_columns = ["congress", "chamber", "rollnumber", "date", "vote_result", "bill_number",
                        "vote_question", "vote_desc", "dtl_desc"]
    members = []
    rollcalls = []
    for i in sorted(congresses, reverse=True):
        for chamber_i, chamber in enumerate(["H", "S"]):
            with open(f"{data_dir}/{chamber}{i}_members.csv", "r", newline="", encoding="utf-8") as f:
                r = csv.reader(f)
                next(r)
                for row in r:
                    party = int(float(row[MEM_party_code])) if row[MEM_party_code] else 0
                    members.append([i, chamber_i, int(float(row[MEM_icpsr])), row[MEM_bioname],
                                    party, row[MEM_state_abbrev]])
            with open(f"{data_dir}/{chamber}{i}_rollcalls.csv", "r", newline="", encoding="utf-8") as f:
                r = csv.reader(f)
                next(r)
                for row in r:
                    rollcalls.append([i, chamber_i, int(row[RC_rollnumber]), row[RC_date],
                                      row[RC_vote_result], row[RC_bill_number],
                                      row[RC_vote_question], row[RC_vote_desc], row[RC_dtl_desc]])
    # rows to columns
    members_size = write_json_gz(f"{data_dir}/search_members.json.gz",
                                 dict(zip(member_columns, zip(*members))))
    rollcalls_size = write_json_gz(f"{data_dir}/search_rollcalls.json.gz",
                                   dict(zip(rollcall_columns, zip(*rollcalls))))
    print(f"Indexed {len(members)} member terms ({members_size/1e6:.2f} MB)"
          f" and {len(rollcalls)} rollcalls ({rollcalls_size/1e6:.2f} MB)")

def list_sizes(compressed=False):
    members_sum = 0
    rollcalls_sum = 0
    votes_sum = 0
    for i in range(1, CURRENT_CONGRESS+1):
        mem_path = f"data/HS{i}_members.csv.br" if compressed else f"data/HS{i}_members.csv"
        rollcalls_path = f"data/HS{i}_rollcalls.csv.br" if compressed else f"data/HS{i}_rollcalls.csv"
        votes_path = f"data/HS{i}_votes.csv"

        members_size = os.path.getsize(mem_path)
        rollcalls_size = os.path.getsize(rollcalls_path)
        votes_size = os.path.getsize(votes_path)
        print(f"{i}, {members_size/1e6}, {rollcalls_size/1e6}, {votes_size/1e6}")

        members_sum += members_size
        rollcalls_sum += rollcalls_size
        votes_sum += votes_size

    print(f"Totals: {members_sum/1e6}, {rollcalls_sum/1e6}, {votes_sum/1e6}")

def compress_data(in_dir, out_dir, congresses):
    os.makedirs(out_dir, exist_ok=True)
    in_sum = 0
    out_sum = 0
    for i in congresses:
        for chamber in ["H", "S"]:
            for suffix in ["members.csv", "rollcalls.csv", "votematrix"]:
                path = f"{in_dir}/{chamber}{i}_{suffix}"
                out_path = f"{out_dir}/{chamber}{i}_{suffix}.gz"
                with open(path, "rb") as f:
                    data = f.read()
                # mtime=0 keeps the output identical between runs
                compressed = gzip.compress(data, compresslevel=9, mtime=0)
                with open(out_path, "wb") as out_f:
                    out_f.write(compressed)
                in_sum += len(data)
                out_sum += len(compressed)
    print(f"Compressed {in_sum/1e6:.1f} MB to {out_sum/1e6:.1f} MB")

def build_site(src_dir, data_dir, site_dir):
    site_data_dir = f"{site_dir}/data"
    os.makedirs(site_data_dir, exist_ok=True)
    n_src = 0
    for name in sorted(os.listdir(src_dir)):
        path = f"{src_dir}/{name}"
        if os.path.isfile(path):
            shutil.copyfile(path, f"{site_dir}/{name}")
            n_src += 1
    data_paths = sorted(glob.glob(f"{data_dir}/*.gz"))
    for path in data_paths:
        shutil.copyfile(path, f"{site_data_dir}/{os.path.basename(path)}")
    # Tells GitHub Pages to serve the files as they are instead of running Jekyll on them
    open(f"{site_dir}/.nojekyll", "w").close()

def main():
    parser = argparse.ArgumentParser(prog='data.py')
    parser.add_argument("phase", type=int, default=0, nargs="?")
    parser.add_argument("-c", "--congress", type=int, default=0)
    parser.add_argument("-d", "--scratch", default="data")
    parser.add_argument("-s", "--site", default="_site")
    parser.add_argument("--refresh", action="store_true")
    parser.add_argument("--current", action="store_true")
    args = parser.parse_args()

    if args.current:
        args.congress = CURRENT_CONGRESS

    out = args.scratch
    os.makedirs(out, exist_ok=True)
    congresses = list(range(1, CURRENT_CONGRESS+1)) if args.congress==0 else [args.congress]

    if args.refresh:
        print("Downloading from voteview....")
        if args.congress != CURRENT_CONGRESS:
            download_raw("HSall")
        if args.congress == 0 or args.congress == CURRENT_CONGRESS:
            download_raw(f"HS{CURRENT_CONGRESS}")

    if args.phase == 1 or args.phase == 0:
        print("Splitting files....")
        sources = []
        if args.congress != CURRENT_CONGRESS:
            sources.append(("HSall", False))
        if args.congress == 0 or args.congress == CURRENT_CONGRESS:
            sources.append((f"HS{CURRENT_CONGRESS}", True))
        for name, include_current in sources:
            for kind in RAW_FILES:
                check_raw_columns(f"raw/{name}_{kind}.csv", kind)
        for name, include_current in sources:
            for kind in RAW_FILES:
                split_file_by_congress_and_chamber(f"raw/{name}_{kind}.csv",
                                                   f"{out}/{{}}{{}}_{kind}.csv",
                                                   include_current=include_current)
    if args.phase == 2 or args.phase == 0:
        # The indices cover every congress, whatever --congress says
        print("Building search indices")
        build_search_index(out, range(1, CURRENT_CONGRESS+1))
    if args.phase == 3 or args.phase == 0:
        print("Building vote matrices")
        for i in congresses:
            build_vote_matrix(f"{out}/H{i}_members.csv", f"{out}/H{i}_votes.csv", f"{out}/H{i}_votematrix")
            build_vote_matrix(f"{out}/S{i}_members.csv", f"{out}/S{i}_votes.csv", f"{out}/S{i}_votematrix")
    if args.phase == 4 or args.phase == 0:
        print("Compressing data")
        compress_data(out, out, congresses)
    if args.phase == 5 or args.phase == 0:
        print(f"Moving site data to {args.site}")
        build_site("src", out, args.site)

main()
