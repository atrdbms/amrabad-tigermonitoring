// ------------------------------------------------------------------
// Site settings. Edit this file only; app.js reads everything from here.
// ------------------------------------------------------------------
window.ATR_CONFIG = {
  // Branding.
  branding: {
    govLine: "Government of Telangana · Telangana Forest Department",
    titleSmall: "Amrabad Tiger Reserve",
    titleMain: "Tiger Monitoring Management System",
    titleSub: "Camera Trap & Field Monitoring · Nagarkurnool & Nalgonda Districts",
    // Logos are built into index.html, so nothing extra needs uploading.
    // To use different logos, put a file path or link here, e.g. "assets/my-logo.png".
    logoLeft: "",
    logoRight: "",
  },

  // Data + sign-in service (Google Apps Script web app, code in apps-script/Code.gs).
  // The site loads every record through this link, and only for staff registered in ATR-DBMS.
  // The Google Sheet itself must stay private (NOT "Published to the web").
  // Who may edit is kept in the "Users" tab of the sheet. See README → "Sign-in and data protection".
  apiUrl: "https://script.google.com/macros/s/AKfycbz0mBwhC6RFoTsmZHqUkPoS3iHf95bb6-D99nSa-lsgTNh7cXoe2xW4O4Mzy7koC1lFdg/exec",

  // Photo check on the "Tiger photo upload" page (runs on the phone or computer, no photo is sent anywhere).
  photoCheck: {
    tigerMin: 0.5,    // the check must be at least this sure that the photo shows a tiger (0.5 = 50 %)
    blurAsk: 55,      // from this much blur on the tiger, staff are asked "Take it or not?"  (clear photos: about 5–40)
    blurRefuse: 100,  // from this much blur the photo is refused
  },

  // Tiger profile photos (optional). Easiest: add a tab named "Tiger_Profiles" to the
  // sheet with columns  Tiger_ID | Profile_Photo_URL | Name | Remarks ; it is read
  // automatically through the service above. Or list them here directly:
  //   "ATR M 19": "https://drive.google.com/file/d/…/view",
  profilePhotos: {
  },

  // "Verified by" at the foot of the Daily tiger report (the other reports are verified by the Field Director).
  dailyVerifiedBy: { name: "Dr M. Ravikanth", post: "Biologist, Amrabad Tiger Reserve" },

  // Columns ticked by default in the custom report builder.
  customDefaultColumns: ["Sl_No", "Date", "Tiger_ID", "Tiger_evid", "Division", "Range", "Section", "Beat", "Compt_No", "Latitude", "Longitude", "photo_URL"],

  // Boundary layers (KML) shown to everyone. Upload the .kml files to the same GitHub
  // repository (e.g. a folder named kml) and list them here, for example:
  //   { name: "ATR boundary", url: "kml/ATR_boundary.kml" },
  //   { name: "Beats", url: "kml/ATR_beats.kml" },
  // Anyone can also upload a KML/KMZ on the GIS Map page (kept in their browser only).
  // color = line colour, weight = line width, on: false = hidden until ticked on the map,
  // dashboard: true = also drawn on the Dashboard's location overview map.
  // Clicking anywhere on the map shows the Range / Section / Beat / Compartment of that spot.
  kmlLayers: [
    { name: "Range boundary",       url: "kml/ATR_ranges.kml",       color: "#ff1744", weight: 3.5, dashboard: true },
    { name: "Section boundary",     url: "kml/ATR_sections.kml",     color: "#ffea00", weight: 2.2, dashboard: true },
    { name: "Beat boundary",        url: "kml/ATR_beats.kml",        color: "#00e5ff", weight: 1.4 },
    { name: "Compartment boundary", url: "kml/ATR_compartments.kml", color: "#ffffff", weight: 0.8, dash: "3 3", on: false },
  ],

  // Map starts here before the records are plotted (Amrabad TR, Telangana).
  mapCenter: [16.35, 78.85],
  mapZoom: 10,

  // Which sheet column feeds each filter. Each entry lists accepted header
  // names; matching ignores case, spaces, dots, underscores and hyphens.
  // If your header is different, just add it to the list.
  columns: {
    year:     ["Year", "Yr"],
    month:    ["Month", "Mon"],
    tigerId:  ["Tiger_ID", "Tiger ID", "TigerID", "Tiger", "Tiger No", "Tiger Code", "Individual ID"],
    division: ["Division", "Div"],
    range:    ["Range", "Range Name"],
    section:  ["Section", "Section Name"],
    beat:     ["Beat", "Beat Name"],
    block:    ["Block", "Block Name"],
    compt:    ["Compt_No", "Compt No", "Compartment", "Compartment No", "Compt", "Cmpt No"],
    lat:      ["Latitude", "Lat", "Lat (N)", "Latitude (N)", "Y"],
    lon:      ["Longitude", "Long", "Lon", "Lng", "Long (E)", "Longitude (E)", "X"],
    photo:    ["photo_URL", "Photo URL", "Photo Link", "Image URL", "Photo", "Photos", "Photo Link", "Photo URL", "Image", "Image Link", "Image URL", "Photograph", "Picture"],
    photoName: ["Photo", "Photo Name", "Image Name"],
    evidence: ["Tiger_evid", "Tiger Evidence", "Evidence", "Evidence Type"],
    review:   ["Review_Status", "Review Status", "Review"],
    date:     ["Date", "Date of Capture", "Capture Date", "Observation Date", "Date of Observation", "Timestamp"],
    time:     ["Time", "Time of Capture", "Capture Time"],
    location: ["Location", "Location Name", "Place"],
  },

  // Filters shown in the filter bar, in this order.
  filterOrder: ["year", "month", "division", "range", "section", "beat", "compt", "tigerId", "review"],

  labels: {
    year: "Year", month: "Month", tigerId: "Tiger ID", division: "Division",
    range: "Range", section: "Section", beat: "Beat", block: "Block", compt: "Compt. No",
    review: "Review",
  },

  // Review of uploaded photos (column Review_Status, added to the sheet by apps-script/Code.gs).
  // New uploads start as the first one. The two "Pending" names must match those in Code.gs.
  reviewStates: ["Pending with biologist", "Pending with admin", "Reviewed"],
};
