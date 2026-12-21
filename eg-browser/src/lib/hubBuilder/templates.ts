// Bundle the same templates as the guide in the optional spreadsheet panel.
// A mirror can serve them even with no access to external sites.
import xlsx from "../../../../docs/static/downloads/hub-builder/eg3-hub.xlsx?url&inline";
import csv from "../../../../docs/static/downloads/hub-builder/eg3-hub.csv?url&inline";
import tsv from "../../../../docs/static/downloads/hub-builder/eg3-hub.tsv?url&inline";

export const templates = { xlsx, csv, tsv };
