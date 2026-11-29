// planner-shared.js
// Shared data model + business logic between roseberry-planner.html (browser, classic <script>,
// window.PlannerShared) and any Node-side consumer (CommonJS require, module.exports) — e.g. an
// MCP server. Keeping this in one file means the "what counts as this week / overdue" rule and
// the milestone-status stepper rule can't silently diverge between the app and anything else that
// reads/writes the same Airtable base.
//
// Deliberately NOT included here (kept in roseberry-planner.html only, since they're DOM/UI
// concerns, not data/business rules): rendering, drag-and-drop, dialogs, the farm/crop map layout,
// UI state persistence. The Airtable CRUD wrapper (atFetch/atPatch/atCreate/atDelete) is also kept
// duplicated rather than shared — it's generic HTTP boilerplate with no business rule inside it,
// and the browser side needs it closed over a mutable, re-enterable `PAT` global that a shared
// factory would only complicate.
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PlannerShared = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const CFG = {
    farmBase: "appkAem0klgcen8X2",
    planBase: "applc11x0y6F4CTdx",
    tables: {
      blocks:    "tblhf95DwXV9TkUw0",
      beds:      "tbl6hWfUDGKx3i7Tx",   // "Location"
      plantings: "tblCKqtYSJ79Ugs7j",
      crops:     "tblNrC1WTS6Z4cIeZ",
      varieties: "tblVJfY6CMoGA3TOf",   // "Crop Varieties" — variety-level overrides of the Crop defaults
      trayTypes: "tblBtWkrGPsw1N4Hc",   // "Tray Types" — farm-wide tray name -> cell count list (Misc tab)
      tasks:     "tbliAKSvDB8ToYDTC",   // "Tasks" — master library of cultural tasks + default schedule
      cropTasks: "tblFH4TyHWlwBKtUY",   // "Crop Tasks" — assigns a task to a crop/variety, overriding the default
      plantingTasks: "tblah0KRCPdFK3BPv", // "Planting Tasks" — dated task instances for one planting (Add-planting dialog's Tasks tab)
      salesOutlets:  "tblzQhATkdpOGbpBh", // "Sales Outlets" — where produce is sold (Harvest → Sales outlets page)
      harvestRecords:"tblmh2KDsRkgWnA70", // "Harvest Records" — planned/actual harvest per planting × outlet × week (Harvest planner)
      tarpings:  "tblMiHkcM5GM68J2R", // "Tarpings" — a bed-and-date-range tarp used as crop termination; optionally linked to the planting it terminates
      bedIssues: "tbl3z7PMcqLruxGFF", // "Bed Issues" — persistent problems with a bed (nutrition, weeds, disease) that flag, but never block, a matching crop
      // Bed zones — the coarse planning layer above plantings: a crop type reserved on a bed for a
      // date window, with a metre budget. Supabase-only, placeholder id like the field walk tables.
      bedZones:  "tblBZzones",        // "Bed Zones"
      // Bed prep — Supabase-only, placeholder ids (same convention as the field walk tables below).
      // Events are the record of which cultivation was done to which beds when. Targets is the
      // operation registry: the list of operations and, per operation, its implement, its place in
      // the pass order, its minutes per bed and its overdue interval. Plan is the forward-looking
      // half: which passes a given bed needs in a given week.
      bedPrepEvents:  "tblBPevents",   // "Bed Prep Events"
      bedPrepTargets: "tblBPtargets",  // "Bed Prep Targets" (the operation registry)
      bedPrepPlan:    "tblBPplan",     // "Bed Prep Plan"
      // Spray log (Fert & Foliar base). The app-native replacement for the old wide Spray Data /
      // Ferti Data entry form. Products is the shared catalog; Mixes are saved recipes; Applications
      // are the actual log. Mix Items / Application Items are the product-and-rate lines of each.
      sprayProducts:     "tblFO5bRfGA4n7Pxc", // "Spray Products"
      sprayMixes:        "tblMYw5eg9lW7cyMF", // "Spray Mixes"
      sprayMixItems:     "tblodwnFCwjbYatej", // "Spray Mix Items"
      sprayApplications: "tblRjipt1eRDu1sZ9", // "Spray Applications"
      sprayApplicationItems: "tblHq9TVFc5zQDwnc", // "Spray Application Items"
      // Field walk — Supabase-only; these tables have no Airtable origin. The ids below are
      // placeholders that exist purely so AT_ID_TO_PG can zip CFG.tables against PG_TABLES (an
      // entry missing from either side silently maps to undefined). The Airtable branch of
      // atFetch/atCreate would 404 on them, which loadAll deliberately tolerates.
      fieldWalks:       "tblFWfieldWalks",   // "Field Walks" — one dated walk session
      walkObservations: "tblFWobservations",  // "Walk Observations" — a note taken on a walk, optionally bed/planting-linked
      walkLists:        "tblFWlists",         // "Walk Lists" — standing rolling lists (Bed prep, Spray, …)
      walkListItems:    "tblFWlistItems",     // "Walk List Items" — a bed / planting / free-text line on one of those lists
      fieldWalkTags:    "tblFWtags",          // "Field Walk Tags" — user-added sub-pills layered onto FW_TAGS
      // Farm info — reference material (SOPs, soil reports, certification, supplier contacts).
      // Supabase-only, same placeholder-id convention as the field walk tables above.
      farmInfo:         "tblFIfarmInfo",      // "Farm Info"
      // Fertiliser programs — the NTS amendment/fertigation recommendations, drilled
      // Program -> Block -> Round in the shed view. Supabase-only, placeholder ids as above.
      fertPrograms:     "tblFPprograms",      // "Fert Programs"
      fertRounds:       "tblFProunds",        // "Fert Rounds"
      fertItems:        "tblFPitems",         // "Fert Items"
      fertApplications: "tblFAapps",          // "Fert Applications" — the log; also the beds-done record
      fertApplicationItems: "tblFAitems",     // "Fert Application Items"
      // Fert product price catalog. Separate from the programs because a price changes on the
      // supplier's schedule, not the season's. Matched to the free-text `product` on Fert Items /
      // Fert Application Items by normalised name — deliberately NOT a link field, so pricing a
      // product can never rewrite the agronomy rows it prices.
      fertProducts:     "tblFPDproducts",     // "Fert Products"
      // Irrigation — Supabase-only, placeholder ids as above. weather_observations is written only
      // by the Ecowitt ingest job (weather/ingest.js); the app reads it and never writes it, which
      // is what keeps the station's API keys off every phone. irrigation_events is the other half
      // of the soil-water balance: without a record of what was applied, the deficit never resets.
      weatherObs:       "tblWXobs",           // "Weather Observations" — one row per day per station
      irrigEvents:      "tblIRevents",        // "Irrigation Events"
      irrigSettings:    "tblIRsettings",      // "Irrigation Settings" — one row, id 'farm'
      // Overhead zones — one solenoid each: a run of wobbler heads on risers, described by its
      // hardware so the precipitation rate can be worked out rather than guessed. Supabase-only.
      irrigZones:       "tblIRzones",         // "Irrigation Zones"
      // Seeders (the farm's own: Jang JP-1, by hand, ...), the rollers each one owns, and one
      // record per direct sowing of what was actually used. Supabase-only.
      seeders:          "tblSeeders",
      seederRollers:    "tblSeederRollers",
      sowingRecords:    "tblSowingRecords",
      // Farm Map overlay — irrigation polylines and point markers (pumps, risers, valves, tanks,
      // sheds, dams, ...) drawn on top of the block/bed layout. Supabase-only, placeholder id as
      // above. `map_features` already existed (unused) from the redesign migration — Shape is
      // "point" or "line"; Points is a jsonb array of {x,y} in the same world-metres space the
      // bed/block frames use, so a line's on-screen length is already its real length.
      mapFeatures:      "tblMFfeatures",      // "Map Features"
      boardNotes:       "tblBNnotes",         // Whiteboard — Supabase only (no Airtable base behind these)
      boardReplies:     "tblBRreplies",
      boardTallies:     "tblBTtallies",
      farmSettings:     "tblFSsettings",      // "Farm Settings" — one row, id 'farm
      sprayZones:       "tblSZzones",         // named spray areas (supabase-migration-spray-fert-log.sql)
      cropPlans:        "tblCPplans",         // regimes pasted from a Claude chat, tied to a planting
    },
    f: { // field names (readable; rename in Airtable => update here)
      blk_name:"Name", blk_x:"Map X", blk_y:"Map Y", blk_orient:"Orientation", blk_prefTypes:"Preferred Crop Types",
      // A block is the irrigation valve — one tap, everything under it — so it is also the middle
      // tier of the dripline inheritance. Same five fields as the bed, meaning the same thing.
      blk_method:"Irrigation method", blk_precip:"Precipitation rate mm/hr",
      blk_emitSpacing:"Emitter spacing cm", blk_emitFlow:"Emitter flow L/hr",
      blk_lines:"Dripline count", blk_wetWidth:"Wetted width m", blk_soil:"Soil type",
      blk_irrigNotes:"Irrigation notes",
      // Drip and overhead are separate systems that can both be on a block or bed (overhead taken
      // out of a swath and tape put down for zucchini, say). null = inherit, like everything else.
      blk_drip:"Drip", blk_overhead:"Overhead", blk_zone:"Overhead zone",
      // Farm map's free-angle tilt (degrees) and the block-name label's {dx,dy,locked} offset. Both
      // used to live in each device's localStorage, so a phone never saw the tilt set on the desktop.
      blk_rot:"Map rotation", blk_label:"Map label",
      bed_name:"Bed", bed_block:"Block", bed_len:"Length m", bed_wid:"Width m", bed_order:"Order in block",
      bed_category:"Bed category", bed_tunnel:"Under tunnel", bed_notes:"Bed notes",
      // Irrigation — the dripline lying on this bed, and what the soil under it holds. Every one of
      // these is nullable and null means "inherit": bed -> its block -> the farm defaults in
      // irrigation_settings. See irrigSpecFor().
      // "Irrigation method" is 'Drip' or 'Overhead'; blank inherits the same way as everything else
      // here. Overhead uses `bed_precip` (a catch-can-measured mm/hr) instead of the dripline
      // fields below -- the two methods wet a bed differently enough that one number can't serve
      // both.
      bed_method:"Irrigation method", bed_precip:"Precipitation rate mm/hr",
      bed_emitSpacing:"Emitter spacing cm", bed_emitFlow:"Emitter flow L/hr",
      bed_lines:"Dripline count", bed_wetWidth:"Wetted width m", bed_soil:"Soil type",
      bed_drip:"Drip", bed_overhead:"Overhead", bed_zone:"Overhead zone",
      iz_name:"Name", iz_block:"Block", iz_head:"Head model", iz_nozzle:"Nozzle", iz_pressure:"Pressure bar",
      iz_headFlow:"Head flow L/hr", iz_heads:"Heads", iz_laterals:"Laterals", iz_risers:"Risers per lateral",
      iz_latSpacing:"Lateral spacing m", iz_risSpacing:"Riser spacing m", iz_areaW:"Area width m",
      iz_areaL:"Area length m", iz_throw:"Throw diameter m", iz_latPipe:"Lateral pipe mm",
      iz_headerPipe:"Header pipe mm", iz_supply:"Supply", iz_measured:"Measured precipitation mm/hr",
      iz_order:"Order", iz_notes:"Notes",
      // Bed Issues — what's wrong with a bed and which crops that rules out. `bi_types` is the
      // rotation family (matches Crop.Type), `bi_crops` names individual crops; an issue with both
      // empty is a note on the bed and flags nothing. Blank from/until = unbounded on that side.
      bi_name:"Name", bi_bed:"Bed", bi_type:"Issue type", bi_severity:"Severity",
      bi_types:"Excluded crop types", bi_crops:"Excluded crops",
      bi_from:"Active from", bi_until:"Active until", bi_notes:"Notes",
      // Bed prep. `bpe_ops` holds the operation names straight out of BP_OPS; `bpe_task` links back
      // to the planting_tasks row when the event was logged by ticking a Bed prep task.
      bpe_name:"Name", bpe_date:"Date", bpe_bed:"Bed", bpe_ops:"Operations",
      bpe_by:"Done by", bpe_notes:"Notes", bpe_task:"Task", bpe_created:"Created at",
      // The operation registry. `bpt_seq` orders the passes; `bpt_attach` groups operations that
      // share one implement so a single hitch-up covers all of them.
      bpt_op:"Operation", bpt_days:"Interval days", bpt_attach:"Attachment", bpt_seq:"Sequence",
      bpt_mins:"Minutes per bed", bpt_default:"In default set", bpt_archived:"Archived",
      // The weekly plan. One row per bed per week; `bpp_ops` is what that bed still needs doing.
      // There is no done flag — see parseBedPrepPlan.
      bpp_name:"Name", bpp_bed:"Bed", bpp_week:"Week", bpp_ops:"Operations", bpp_notes:"Notes",
      bpp_planting:"Planting", bpp_task:"Task", bpp_created:"Created at", bpp_startMin:"Start minute",
      bpp_day:"Day", bpp_minutesOverride:"Minutes override",
      tt_name:"Name", tt_cells:"Cell count",
      tk_name:"Name", tk_desc:"Description",
      tk_anchor:"Anchor", tk_offset:"Offset days", tk_repeat:"Repeat every (days)", tk_until:"Repeat until",
      tk_duration:"Minutes per 15m bed",
      tk_need:"Need", tk_walk:"Show on walk", tk_walkLabel:"Walk label",
      // Which fertiliser program this task carries out ("Bed Prep" -> the amendment program,
      // "Side-dress"/"Foliar feed" -> a fertigation program). Set on the LIBRARY task only; the
      // round is never stored, it's resolved per instance from the planting's position in its bed.
      tk_fertProgram:"Fert program",
      ct_label:"Label", ct_task:"Task", ct_crop:"Crop", ct_variety:"Variety",
      ct_anchor:"Anchor", ct_offset:"Offset days", ct_repeat:"Repeat every (days)", ct_until:"Repeat until",
      ct_duration:"Minutes per 15m bed",
      pt_label:"Label", pt_planting:"Planting", pt_task:"Task", pt_anchor:"Anchor", pt_offset:"Offset days",
      sd_name:"Name", sd_kind:"Kind", sd_sprockets:"Has sprockets", sd_wheel:"Wheel circumference cm",
      sd_notes:"Notes", sd_active:"Active", sd_order:"Order",
      sr_seeder:"Seeder", sr_name:"Name", sr_holes:"Holes per turn", sr_notes:"Notes", sr_order:"Order",
      so_planting:"Planting", so_date:"Date", so_seeder:"Seeder", so_roller:"Roller", so_front:"Front sprocket",
      so_rear:"Rear sprocket", so_brush:"Brush", so_felt:"Felt", so_lot:"Seed lot", so_result:"Result",
      so_beds:"Beds", so_notes:"Notes", so_created:"Created at",
      pt_due:"Due date", pt_done:"Done", pt_doneDate:"Done date", pt_fertApp:"Fert application", pt_sprayApp:"Spray application", pt_sowRec:"Sowing record", pt_start:"Start minute",
      pt_repeat:"Repeat every (days)", pt_until:"Repeat until", pt_duration:"Minutes per 15m bed",
      pt_assignee:"Assignee", pt_ttid:"TickTick Task ID", pt_gcalid:"Google Cal Event ID",
      // Ops app mirror id — same per-record external-id pattern as pt_ttid/pt_gcalid above.
      pt_opsid:"Ops Task ID",
      pt_block:"Block",   // optional block a task attaches to (whole-block job)
      pt_bed:"Bed",   // optional bed a task attaches to when it isn't tied to a planting
      // Variety mix: optional jsonb list [{name, pct, bedIds}] for one planting holding several
      // varieties (user 2026-11-30). When it has 2+ entries, Variety holds the names joined " / ".
      pl_varMix:"Variety mix",
      pl_crop:"Crop", pl_bed:"Bed", pl_var:"Variety", pl_status:"Status", pl_bm:"Bed metres", pl_notes:"Notes",
      pl_sow:"Sow date", pl_tp:"Transplant date", pl_h1:"First harvest", pl_h2:"Last harvest",
      // Crop failure (drought, disease, pest, etc.) — distinct from Finished, which means it was
      // harvested out normally. "Failed" gates the Timeline bar's strikethrough; the reason itself
      // isn't a separate column — it's appended to Notes so it shows up wherever Notes already does.
      pl_failed:"Failed", pl_failureDate:"Failure date",
      // Skipped from the Catch-up page: the grower decided a slipped planting isn't going in. Kept
      // on record (like Failed) rather than deleted, so a season can show how many sowings of a
      // run actually happened — but every plan, schedule and occupancy read leaves it out.
      pl_skipped:"Skipped", pl_skippedDate:"Skipped date",
      pl_sowTtId:"Sow TickTick Task ID", pl_tpTtId:"Transplant TickTick Task ID",
      pl_sowGcalId:"Sow Google Cal Event ID", pl_tpGcalId:"Transplant Google Cal Event ID",
      pl_sowOpsId:"Sow Ops Task ID", pl_tpOpsId:"Transplant Ops Task ID",
      pl_group:"Succession group",
      pl_sowStart:"Sow start minute", pl_tpStart:"Transplant start minute",
      pl_sowAssignee:"Sow assignee", pl_tpAssignee:"Transplant assignee",
      // Per-planting override for one milestone block's length — same "minutes per 15m bed" unit
      // as a Task's own duration, so wkBlockMin's scaling math (dur*bm/15) applies unchanged. Falls
      // back to the shared library Task's duration (msTask.duration) when unset, same as before.
      pl_sowDuration:"Sow duration", pl_tpDuration:"Transplant duration",
      pl_h1Assignee:"First harvest assignee", pl_h2Assignee:"Last harvest assignee",
      pl_rows:"Number of rows", pl_rowSpacing:"Spacing between rows cm", pl_plantSpacing:"In-row spacing cm",
      pl_seeder:"Seeder type", pl_seederRoller:"Seeder roller", pl_frontSprocket:"Front sprocket", pl_rearSprocket:"Rear sprocket", pl_brush:"Brush", pl_felt:"Felt", pl_seederNotes:"Seeder notes", pl_harvestUnit:"Harvest unit", pl_plantsPerUnit:"Plants per unit",
      pl_price:"Price", pl_yield:"Yield per bed metre", pl_yieldTyped:"Yield typed in", pl_pickEvery:"Pick every days", pl_perPick:"Per plant per pick",
      pl_trayType:"Tray type", pl_seedsPerCell:"Seeds per cell", pl_daysToGerminate:"Days to germinate",
      pl_germTemp:"Optimal germ temp (°C)", pl_pottingUp:"Requires potting up",
      // Written by the Seed book page from a photo of the paper seeding book. `pl_sowActual` is
      // deliberately NOT `pl_sow`: Sow date is the plan every task date anchors to, so the book
      // records what really happened beside it rather than silently reshuffling the schedule.
      // `pl_tpActual` is the same idea for the transplant step — both are also auto-stamped by
      // the milestone-tick stepper (see buildMilestonePatch below) and hand-editable in the
      // Add/Edit Planting dialog.
      pl_seedRef:"Seed ref", pl_traysSown:"Trays sown", pl_sowActual:"Actual sow date", pl_h1Actual:"Actual first harvest", pl_h2Actual:"Actual last harvest",
      pl_tpActual:"Actual transplant date",
      // Wound back into a bed zone. Not a Status value — statusRank() is positional, so adding one
      // would rank as "Planned". A parked planting keeps everything (id, bed link, tasks, harvest
      // records) but is skipped by every read path, so unparking restores it exactly.
      pl_parked:"Parked",
      cr_type:"Type",
      cr_method:"Method", cr_nursery:"Days in nursery", cr_dtm:"Days to maturity",
      cr_window:"Harvest window days", cr_gap:"Succession interval days",
      cr_rows:"Rows per bed", cr_rowSpacing:"Spacing between rows cm", cr_plantSpacing:"In-row spacing cm",
      cr_seeder:"Seeder type", cr_seederRoller:"Seeder roller", cr_frontSprocket:"Front sprocket", cr_rearSprocket:"Rear sprocket", cr_brush:"Brush", cr_felt:"Felt", cr_seederNotes:"Seeder notes", cr_harvestUnit:"Harvest unit", cr_plantsPerUnit:"Plants per unit",
      cr_price:"Price", cr_yield:"Yield per bed metre", cr_yieldTyped:"Yield typed in",
      cr_pickEvery:"Pick every days", cr_perPick:"Per plant per pick",
      cr_trayType:"Tray type", cr_seedsPerCell:"Seeds per cell", cr_daysToGerminate:"Days to germinate",
      cr_germTemp:"Optimal germ temp (°C)", cr_pottingUp:"Requires potting up",
      va_name:"Variety", va_crop:"Crop", va_method:"Method", va_nursery:"Days in nursery",
      va_dtm:"Days to maturity", va_window:"Harvest window days", va_gap:"Succession interval days",
      va_rows:"Rows per bed", va_rowSpacing:"Spacing between rows cm", va_plantSpacing:"In-row spacing cm",
      va_seeder:"Seeder type", va_seederRoller:"Seeder roller", va_frontSprocket:"Front sprocket", va_rearSprocket:"Rear sprocket", va_brush:"Brush", va_felt:"Felt", va_seederNotes:"Seeder notes", va_harvestUnit:"Harvest unit", va_plantsPerUnit:"Plants per unit",
      va_price:"Price", va_yield:"Yield per bed metre", va_pickEvery:"Pick every days", va_perPick:"Per plant per pick",
      va_trayType:"Tray type", va_seedsPerCell:"Seeds per cell", va_daysToGerminate:"Days to germinate",
      va_germTemp:"Optimal germ temp (°C)", va_pottingUp:"Requires potting up",
      so_name:"Name", so_type:"Type", so_active:"Active", so_notes:"Notes", so_order:"Order",
      hr_name:"Name", hr_planting:"Planting", hr_outlet:"Sales Outlet", hr_week:"Week starting",
      hr_planned:"Planned", hr_actual:"Actual", hr_priceOverride:"Price override", hr_notes:"Notes",
      // Tarping — a bed covered for a stretch to kill off crop residue. `tr_planting` is optional:
      // set, it's the termination of that crop; blank, it's a standalone bed tarping. `tr_laidActual`
      // / `tr_pulledActual` sit beside the planned dates rather than replacing them, same reasoning
      // as pl_sowActual above. Note the prefix is `tr_`, not `tp_` — `tp` already means transplant.
      tr_name:"Name", tr_bed:"Bed", tr_planting:"Planting",
      tr_start:"Start date", tr_end:"End date", tr_bm:"Bed metres", tr_status:"Status",
      tr_laidActual:"Actual laid", tr_pulledActual:"Actual pulled", tr_notes:"Notes",
      // A tarp has TWO jobs (lay + pull), so every per-job field is doubled — same shape as
      // Plantings carrying separate Sow…/Transplant… columns for its two milestones. TARP_STEPS
      // below maps each step to its own set, so nothing else has to branch on lay-vs-pull.
      tr_layAssignee:"Lay assignee", tr_pullAssignee:"Pull assignee",
      tr_layStart:"Lay start minute", tr_pullStart:"Pull start minute",
      tr_layMin:"Lay minutes", tr_pullMin:"Pull minutes",   // per-tarp override of the job's length (resized on This week)
      tr_layTtId:"Lay TickTick Task ID", tr_pullTtId:"Pull TickTick Task ID",
      tr_layGcalId:"Lay Google Cal Event ID", tr_pullGcalId:"Pull Google Cal Event ID",
      tr_layOpsId:"Lay Ops Task ID", tr_pullOpsId:"Pull Ops Task ID",
      // Bed zones — the coarse layer above plantings. `zn_type` is the required crop type;
      // `zn_crop` optionally narrows it to one crop. `zn_beds` empty means a bed-less demand row
      // ("60 m of this, somewhere") rather than a reservation on a specific bed. `zn_parked` holds
      // the plantings collapsed into this zone, so Restore knows exactly what to bring back.
      zn_name:"Name", zn_beds:"Bed", zn_type:"Crop type", zn_crop:"Crop",
      zn_start:"Start date", zn_end:"End date", zn_m:"Bed metres",
      zn_parked:"Parked plantings", zn_notes:"Notes", zn_created:"Created at",
      // Spray Products (catalog). `spp_whp` is the per-product withholding period; an application's
      // WHP is the max across its products (see mixWhp below).
      spp_name:"Name", spp_cat:"Category", spp_unit:"Unit", spp_rate:"Default rate",
      spp_basis:"Rate basis", spp_whp:"WHP days", spp_organic:"Organic status",
      spp_active:"Active", spp_notes:"Notes",
      // Pricing, so a planned spray can be costed the same way a fert round is. Same derived
      // cost-per-unit rule as Fert Products (see fpd_* below) — pack price / pack size, ex-GST.
      spp_packSize:"Pack size", spp_packPrice:"Pack price", spp_supplier:"Supplier",
      // Spray Mixes (saved recipes) + their ingredient lines.
      smx_name:"Name", smx_target:"Target / reason", smx_water:"Water volume", smx_waterBasis:"Water basis",
      smx_method:"Method notes", smx_whp:"WHP days", smx_fav:"Favourite", smx_active:"Active",
      smi_name:"Name", smi_mix:"Mix", smi_product:"Product", smi_rate:"Rate", smi_unit:"Unit", smi_order:"Order",
      // Spray Applications (the log) + their product lines. `sap_beds`/`sap_crops` reuse the same
      // Location/Crop tables the planner already links, so map selection and migration link by id.
      sap_name:"Name", sap_date:"Date", sap_by:"Sprayed by", sap_beds:"Beds", sap_crops:"Crops",
      sap_locNote:"Location note", sap_fromMix:"From mix", sap_method:"Application method",
      sap_amount:"Amount sprayed", sap_amountUnit:"Amount unit", sap_reason:"Reason / target",
      sap_whp:"WHP days", sap_photos:"Photos", sap_notes:"Notes", sap_legacy:"Legacy ref",
      // Status: "Planned" (a scheduled spray, shown as a task in the weekly planner) vs "Logged"
      // (actually applied). Blank ⇒ Logged. `sap_followUp` links a scheduled follow-up back to the
      // spray it follows.
      sap_status:"Status", sap_followUp:"Follow-up of",
      sap_duration:"Duration min", sap_start:"Start minute",
      // Ops app mirror id. A planned spray surfaces in Ops as a read-only row —
      // logging it needs product/amount/WHP, so it can only be completed here.
      sap_opsid:"Ops Task ID",
      // Redesigned log (2026-11). Beds stay the record of where it went; Zones/Valves say how the
      // beds were chosen. Tanks × the sprayer's litres = Amount sprayed. Fertigation fills Valves,
      // Run minutes and Mix volume instead of Tanks. Plan + offset tie a planned step to a planting.
      sap_sprayer:"Sprayer", sap_tanks:"Tanks", sap_zones:"Zones", sap_valves:"Valves",
      sap_runMin:"Run minutes", sap_mixVol:"Mix volume L",
      sap_planting:"Planting", sap_plan:"Plan", sap_planOffset:"Plan offset days",
      // Spray zones — tap an area instead of ticking beds. Beds may be empty (an orchard edge).
      sz_name:"Name", sz_beds:"Beds", sz_colour:"Colour", sz_notes:"Notes", sz_order:"Order",
      sz_archived:"Archived",
      // Crop plans — a regime pasted from a Claude chat. Its steps are Planned spray/fert rows.
      cp_name:"Name", cp_planting:"Planting", cp_source:"Source", cp_anchor:"Anchor",
      cp_created:"Created at",
      sai_name:"Name", sai_app:"Application", sai_product:"Product", sai_rate:"Rate",
      sai_unit:"Unit", sai_amountUsed:"Amount used", sai_order:"Order",
      // Field walk. `ob_note` keeps the prose exactly as typed (@tokens included) while
      // ob_bed/ob_planting/ob_crop hold the resolved ids — the text outlives a renamed bed, the
      // ids are what every query and badge actually reads. `wli_convTask` is the convert-once
      // guard: an item with it set has already produced a Planting Task and can only be undone.
      fw_name:"Name", fw_date:"Date", fw_walkers:"Walkers", fw_notes:"Notes",
      fw_weather:"Weather", fw_created:"Created at",
      ob_name:"Name", ob_walk:"Walk", ob_bed:"Bed", ob_planting:"Planting", ob_crop:"Crop",
      ob_note:"Note", ob_tags:"Tags", ob_severity:"Severity", ob_photos:"Photos",
      ob_created:"Created at", ob_resolved:"Resolved", ob_issue:"Bed issue",
      ob_task:"Task", ob_spray:"Spray", ob_noted:"Noted at",
      wl_name:"Name", wl_kind:"Kind", wl_task:"Task", wl_order:"Order", wl_active:"Active",
      wli_name:"Name", wli_list:"List", wli_bed:"Bed", wli_planting:"Planting", wli_note:"Note",
      wli_walk:"Added on walk", wli_added:"Added at", wli_obs:"Observation",
      wli_done:"Done", wli_doneAt:"Done at", wli_convTask:"Converted task",
      wli_convAt:"Converted at", wli_order:"Order",
      fwt_name:"Name", fwt_parent:"Parent",
      fi_name:"Name", fi_cat:"Category", fi_tags:"Tags", fi_body:"Body",
      fi_files:"Files", fi_links:"Links", fi_bed:"Bed", fi_crop:"Crop", fi_block:"Block",
      fi_pinned:"Pinned", fi_created:"Created at", fi_updated:"Updated at", fi_archived:"Archived",
      fp_name:"Name", fp_kind:"Kind", fp_notes:"Notes", fp_area:"Area m2", fp_order:"Order",
      fp_archived:"Archived", fp_created:"Created at", fp_updated:"Updated at",
      fr_program:"Program", fr_name:"Name", fr_notes:"Notes", fr_order:"Order",
      fx_program:"Program", fx_round:"Round", fx_block:"Block", fx_blockLabel:"Block label",
      fx_product:"Product", fx_rate:"Rate", fx_unit:"Rate unit", fx_lPerBed:"L per bed",
      fx_notes:"Notes", fx_order:"Order",
      fa_name:"Name", fa_date:"Date", fa_by:"Applied by", fa_program:"Program", fa_round:"Round",
      fa_block:"Block", fa_beds:"Beds", fa_method:"Method", fa_notes:"Notes", fa_photos:"Photos",
      fa_created:"Created at",
      // Status blank ⇒ logged; "Planned" ⇒ a step from a crop plan. Prep op = the bed-prep
      // operation this fert closed out ("Fertaliser Spread").
      fa_status:"Status", fa_planting:"Planting", fa_plan:"Plan", fa_planOffset:"Plan offset days",
      fa_prepOp:"Prep op",
      fai_app:"Application", fai_product:"Product", fai_rate:"Rate per bed", fai_unit:"Unit",
      fai_total:"Total", fai_order:"Order",
      // Fert Products. `fpd_` (not `fp_`, which is Fert Programs). Cost per unit is derived from
      // pack size + pack price, never stored — a stored copy would go stale the moment either
      // changes. Prices are ex-GST, matching how the bookkeeping side reads supplier invoices.
      fpd_name:"Name", fpd_unit:"Unit", fpd_packSize:"Pack size", fpd_packPrice:"Pack price",
      fpd_supplier:"Supplier", fpd_active:"Active", fpd_notes:"Notes", fpd_order:"Order",
      // Weather observations — one row per day per station, written by the ingest job. `wx_et0` is
      // stored rather than derived on read so that tuning the kernel later can't retroactively
      // change the figure a past irrigation was decided on. `wx_method` says which formula got
      // used: 'pm' (Penman-Monteith, needs solar) or 'hargreaves' (temperature only, the fallback).
      wx_date:"Date", wx_station:"Station", wx_tmax:"Temp max C", wx_tmin:"Temp min C",
      wx_rhmax:"RH max pct", wx_rhmin:"RH min pct", wx_rhmean:"RH mean pct",
      wx_wind:"Wind mean m/s", wx_gust:"Wind gust max m/s",
      wx_solarW:"Solar mean W/m2", wx_solarMJ:"Solar MJ/m2",
      wx_rain:"Rain mm", wx_et0:"ET0 mm", wx_method:"Method", wx_points:"Points",
      wx_raw:"Raw", wx_created:"Created at",
      // Irrigation events — what was actually applied. `ie_beds` empty means the whole block, which
      // is the normal case. `ie_mm` is frozen at log time from the dripline spec then, so
      // re-measuring a dripper next year doesn't rewrite what the soil already received.
      ie_date:"Date", ie_block:"Block", ie_beds:"Bed", ie_minutes:"Minutes",
      ie_mm:"Applied mm", ie_source:"Source", ie_by:"By", ie_notes:"Notes", ie_created:"Created at",
      // Irrigation settings — the single 'farm' row. Shared decisions, deliberately not localStorage.
      is_lat:"Latitude", is_elev:"Elevation m", is_anemHeight:"Anemometer height m",
      is_soil:"Default soil type", is_method:"Default irrigation method",
      is_drip:"Default drip", is_overhead:"Default overhead",
      is_precip:"Default precipitation rate mm/hr",
      is_emitSpacing:"Default emitter spacing cm",
      is_emitFlow:"Default emitter flow L/hr", is_lines:"Default dripline count",
      is_wetWidth:"Default wetted width m", is_percentile:"Block percentile",
      // is_eff keeps the column name "Efficiency" -- it's the live Postgres column and predates the
      // drip/overhead split; only the UI now calls it "Drip efficiency" alongside the new one.
      is_overshoot:"Overshoot fraction", is_eff:"Efficiency",
      is_effOverhead:"Overhead efficiency", is_pumpFlow:"Pump flow L/hr",
      is_start:"Balance start", is_notes:"Notes",
      // Farm settings — the Farm map's satellite underlay {url,x,y,w,h,locked}, shared by every
      // device (opacity/visibility stay per-device, they're a viewing preference).
      fs_sat:"Satellite map",
      // The rest of the one 'farm' row — edited on the Settings page. Market days is text[] of
      // "Sat|<outlet id>": a weekday plus the sales outlet it serves, keyed by id so renaming the
      // outlet doesn't break the link. The Harvest plan groups its "By market" list by these.
      fs_name:"Farm name", fs_location:"Location", fs_season:"Season start", fs_market:"Market days",
      fs_certifier:"Certifier", fs_certNo:"Certification number", fs_certSince:"Certified since",
      fs_notes:"Notes", fs_updated:"Updated at",
      // [{name, litres, default}] — the sprayers the spray log offers. See sprayersFrom().
      fs_sprayers:"Sprayers",
      // Whiteboard — board_notes / board_replies / board_tallies (supabase-migration-redesign.sql).
      bn_name:"Name", bn_note:"Note", bn_kind:"Kind", bn_where:"Where", bn_by:"Raised by",
      bn_created:"Created at", bn_pinned:"Pinned", bn_done:"Done", bn_seen:"Seen by",
      bn_bed:"Bed", bn_planting:"Planting", bn_task:"Task",
      br_note:"Note", br_by:"By", br_text:"Text", br_created:"Created at",
      bt_name:"Name", bt_crop:"Crop", bt_planting:"Planting", bt_bed:"Bed", bt_qty:"Quantity",
      bt_unit:"Unit", bt_note:"Note", bt_by:"By", bt_at:"At", bt_created:"Created at", bt_hr:"Harvest record",
      // Map features — see CFG.tables.mapFeatures above.
      mf_name:"Name", mf_kind:"Kind", mf_shape:"Shape", mf_points:"Points",
      mf_label:"Label", mf_detail:"Detail", mf_colour:"Colour", mf_order:"Order", mf_notes:"Notes",
    }
  };

  // Postgres table names (Supabase migration), keyed identically to CFG.tables so the two stay in
  // lockstep by construction. AT_ID_TO_PG derives Airtable-table-id -> Postgres-table-name from
  // both, which is what lets atFetch/atPatch/atCreate/atDelete switch backend without any call site
  // anywhere in the app (which only ever passes CFG.tables.xxx) needing to change.
  const PG_TABLES = {
    blocks:"blocks", beds:"beds", plantings:"plantings", crops:"crops", varieties:"varieties",
    trayTypes:"tray_types", tasks:"tasks", cropTasks:"crop_tasks", plantingTasks:"planting_tasks",
    salesOutlets:"sales_outlets", harvestRecords:"harvest_records", tarpings:"tarpings",
    bedZones:"bed_zones",
    bedIssues:"bed_issues", bedPrepEvents:"bed_prep_events", bedPrepTargets:"bed_prep_targets",
    bedPrepPlan:"bed_prep_plan",
    sprayProducts:"spray_products", sprayMixes:"spray_mixes",
    sprayMixItems:"spray_mix_items", sprayApplications:"spray_applications",
    sprayApplicationItems:"spray_application_items",
    fieldWalks:"field_walks", walkObservations:"walk_observations",
    walkLists:"walk_lists", walkListItems:"walk_list_items", fieldWalkTags:"field_walk_tags",
    farmInfo:"farm_info",
    fertPrograms:"fert_programs", fertRounds:"fert_rounds", fertItems:"fert_items",
    fertApplications:"fert_applications", fertApplicationItems:"fert_application_items",
    fertProducts:"fert_products",
    weatherObs:"weather_observations", irrigEvents:"irrigation_events",
    irrigSettings:"irrigation_settings", irrigZones:"irrigation_zones",
    seeders:"seeders", seederRollers:"seeder_rollers", sowingRecords:"sowing_records",
    mapFeatures:"map_features", farmSettings:"farm_settings",
    boardNotes:"board_notes", boardReplies:"board_replies", boardTallies:"board_tallies",
    sprayZones:"spray_zones", cropPlans:"crop_plans",
  };
  const AT_ID_TO_PG = Object.fromEntries(
    Object.keys(CFG.tables).map(k => [CFG.tables[k], PG_TABLES[k]])
  );

  const num = v => (v===undefined||v===null||v==="")?null:(+v);

  // fields shared identically by Crop, Crop Varieties and Plantings — see roseberry-planner.html
  // for the long-form rationale (kept only in one place here, not re-explained per call site).
  const DEFAULT_KEYS = ["method","nursery","dtm","window","gap","rows","rowSpacing","plantSpacing","seeder","seederRoller","frontSprocket","rearSprocket","brush","felt","seederNotes","harvestUnit","plantsPerUnit","price","yield","pickEvery","perPick","trayType","seedsPerCell","daysToGerminate","germTemp","pottingUp"];
  const SELECT_DEFAULT_KEYS = new Set(["method","seeder","seederRoller","brush","felt","seederNotes","harvestUnit","trayType","pottingUp"]);
  const PLANTING_DEFAULT_KEYS = ["rows","rowSpacing","plantSpacing","seeder","seederRoller","frontSprocket","rearSprocket","brush","felt","seederNotes","harvestUnit","plantsPerUnit","price","yield","pickEvery","perPick","trayType","seedsPerCell","daysToGerminate","germTemp","pottingUp"];

  // Yield per bed metre from spacing (user's design, 2026-10-17):
  //   plants/m (rows x 100 / in-row spacing) x picks x per plant, per pick
  // picks = 1 for a once-only crop (no "pick every"), else floor(harvest window / pick every), min 1 (user 2026-11-19: a 14 d window picked every 7 d = 2 picks).
  // per plant, per pick = the crop's own figure, else 1 / Number per unit, else 1 / the count in the
  // unit name ("Bunch (6)" -> 1/6). null when there isn't enough to work it out.
  function yieldFromSpacing(d){
    const rows=+d.rows, ps=+d.plantSpacing;
    if(!(rows>0 && ps>0)) return null;
    let per = d.perPick>0 ? +d.perPick : null, perSrc="per pick";
    if(per==null){
      const n = d.plantsPerUnit>0 ? +d.plantsPerUnit
        : (()=>{ const m=String(d.harvestUnit||"").match(/\((\d+(?:\.\d+)?)\)/); return m?+m[1]:null; })();
      if(!(n>0)) return null;
      per=1/n; perSrc="1/"+n;
    }
    const ppm=rows*100/ps;
    const pe=+d.pickEvery, win=+d.window;
    const picks = (pe>0 && win>0) ? Math.max(1,Math.floor(win/pe)) : 1;
    const v=+(ppm*picks*per).toFixed(2);
    const r=x=>+(+x).toFixed(2);
    const text = `${r(ppm)} plants/m` + (picks>1?` × ${picks} picks`:"") + ` × ${perSrc==="per pick"?r(per):perSrc} = ${v}`;
    return {v, ppm, picks, per, text};
  }

  function readDefaultFields(fields, prefix, keys){
    const out={};
    (keys||DEFAULT_KEYS).forEach(k=>{
      const fieldName = CFG.f[prefix+"_"+k];
      const raw = fields[fieldName];
      out[k] = SELECT_DEFAULT_KEYS.has(k) ? (raw||"") : num(raw);
    });
    return out;
  }

  const STATUS_ORDER=["Planned","Seeded","In ground","Harvesting","Finished"];
  function statusRank(s){ const i=STATUS_ORDER.indexOf(s); return i<0?0:i; }

  // A new planting starts "Planned"; each ticked task moves it one stage on.
  function apLifecycle(method){
    return method==="transplant"
      ? [ {label:"Sown in nursery", stage:"Seeded",     df:"sow"},
          {label:"Planted out",     stage:"In ground",  df:"tp"},
          {label:"Harvest started", stage:"Harvesting", df:"h1"},
          {label:"Finished / pulled",stage:"Finished",  df:"h2"} ]
      : [ {label:"Sown",            stage:"In ground",  df:"sow"},
          {label:"Harvest started", stage:"Harvesting", df:"h1"},
          {label:"Finished / pulled",stage:"Finished",  df:"h2"} ];
  }

  // TZ-safe local date helpers — deliberately not `new Date(isoString)` (UTC drift).
  function wkParse(s){ const [y,m,d]=String(s).split("-").map(Number); return new Date(y,(m||1)-1,d||1); }
  function wkISO(dt){ const y=dt.getFullYear(),m=String(dt.getMonth()+1).padStart(2,"0"),d=String(dt.getDate()).padStart(2,"0"); return `${y}-${m}-${d}`; }
  function wkMonday(dt){ const x=new Date(dt.getFullYear(),dt.getMonth(),dt.getDate()); x.setDate(x.getDate()-((x.getDay()+6)%7)); return x; }
  function wkAddDays(dt,n){ const x=new Date(dt); x.setDate(x.getDate()+n); return x; }
  function wkSameDay(a,b){ return a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate(); }

  function ctTaskById(data, id){ return (data.tasks||[]).find(t=>t.id===id); }
  function bedNameOf(data, p){ return (data.beds.find(x=>x.id===p.bedIds[0])||{}).name; }

  // Gather every Planting Task with a due date in the shown week, plus any still-open task
  // overdue from before it. Enriches each with its planting + library task + a minutes estimate.
  // Plus lifecycle milestones (seed/transplant) derived from each planting's own dates + Status.
  // Harvest milestones (h1/h2) are deliberately excluded (handled elsewhere, not built yet).
  // `now` is injectable (defaults to the real clock) so callers/tests can pin "today".
  //
  // ---- Bed prep: the week's plan, and the passes it implies ----------------------------------
  //
  // One derivation feeding both the Bed prep page and This Week, so the two can't disagree about
  // what still needs doing. Pure, so it can be exercised against a backup snapshot in node.
  //
  // Returns:
  //   beds        one entry per planned bed, each op tagged needed/done — the By-bed view
  //   passes      the same data pivoted into attachment > operation > beds — the By-pass view
  //   suggestions beds not yet planned that look like they want prep — the prompt to add them.
  //               Sourced from: a planting due soon, an operation past its target interval, or a
  //               Bed prep task due within lookaheadDays either side of the week (not only inside it)
  //
  // "Done" is never stored. An operation on a bed is done when bedPrepEvents holds a record with
  // that bed and that operation dated on or after the plan's week Monday. That means logging a
  // pass anywhere — this page, the Beds tab, a task tick — closes the plan out, and there is no
  // second copy of the truth to drift.
  function bpPlanForWeek(data, weekISO, now, opts){
    now = now || new Date();
    const o = opts || {};
    const lookaheadDays = o.lookaheadDays != null ? o.lookaheadDays : 21;
    // How far back a planting that should already be in (still Planned/Seeded) keeps asking for
    // its bed — "late". Current week only, same as carried-over plan rows. Older than this and the
    // status has more likely just not been updated than the bed still waiting.
    const lateDays = o.lateDays != null ? o.lateDays : 14;
    // A logged pass counts toward a planting's bed if it's no more than this long before the
    // planting's date — so "Prepped ✓" means prepped FOR this crop, not for the last one.
    const prepWindowDays = o.prepWindowDays != null ? o.prepWindowDays : 14;
    const bpOpsSeed = o.bpOps || [];
    const start = wkParse(weekISO);
    const isCurrent = wkSameDay(start, wkMonday(now));
    const weekEnd = wkISO(wkAddDays(start,7));
    const horizon = wkISO(wkAddDays(start, lookaheadDays));
    const lateFrom = (isCurrent && lateDays>0) ? wkISO(wkAddDays(start,-lateDays)) : weekISO;
    // Which group a bed falls in, by the date it has to be ready for.
    const whenOf = d => !d ? "other" : d<weekISO ? "late" : d<weekEnd ? "this" : d<horizon ? "next" : "other";
    const bedById = {};
    (data.beds||[]).forEach(b=>{ bedById[b.id]=b; });

    const registry = bpOperations(data, bpOpsSeed);
    const regByOp = {};
    registry.forEach(r=>{ regByOp[r.op]=r; });
    const defaultOps = registry.filter(r=>r.isDefault && !r.archived).map(r=>r.op);

    // {bedId: {op: latest ISO}} restricted to events on or after a cutoff. Same pivot as the app's
    // bpLastDone(), but windowed — a bed ripped in March must not read as done for September.
    const doneSince = (cutoffISO) => {
      const map={};
      (data.bedPrepEvents||[]).forEach(e=>{
        if(!e.date || e.date < cutoffISO) return;
        (e.bedIds||[]).forEach(bid=>{
          const per=(map[bid] || (map[bid]={}));
          (e.ops||[]).forEach(op=>{ if(!per[op] || e.date>per[op]) per[op]=e.date; });
        });
      });
      return map;
    };
    // Latest pass logged on a bed within prepWindowDays before `needBy` (or any time after it).
    const preppedFor = (bedId, needBy) => {
      if(!needBy) return null;
      const per = doneSince(wkISO(wkAddDays(wkParse(needBy), -prepWindowDays)))[bedId];
      const dates = per ? Object.values(per).sort() : [];
      return dates.length ? dates[dates.length-1] : null;
    };

    // The planting schedule: every planting going in within the window, soonest per bed. Upcoming
    // ones count unless already in the ground; late ones (date passed) only while still waiting to
    // go in — Planned, or Seeded in the nursery.
    const sched = [], schedByBed = {};
    (data.plantings||[]).forEach(p=>{
      if(p.parked || p.failed || p.skipped) return;
      const d=p.tp||p.sow; if(!d || d<lateFrom || d>=horizon) return;
      if(p.status==="Harvested" || p.status==="Finished") return;
      if(statusRank(p.status) >= statusRank("In ground")) return;
      sched.push({p, d});
      (p.bedIds||[]).forEach(bid=>{
        if(!schedByBed[bid] || d<schedByBed[bid].d) schedByBed[bid]={p, d};
      });
    });

    // Rows for this week, plus — on the current week only — older rows with work still outstanding.
    // Carried rows keep their original Week so the record stays honest; they're flagged instead.
    // Same rule as wkCollect's isCurrent handling of overdue tasks.
    const rows=(data.bedPrepPlan||[]).filter(r=>{
      if(!r.bedId || !r.week) return false;
      if(r.week===weekISO) return true;
      if(!isCurrent || r.week>=weekISO) return false;
      const done=doneSince(r.week)[r.bedId]||{};
      return (r.ops||[]).some(op=>!done[op]);
    });

    const beds=rows.map(r=>{
      const bed=bedById[r.bedId];
      const done=doneSince(r.week)[r.bedId]||{};
      const planting=r.plantingId ? (data.plantings||[]).find(p=>p.id===r.plantingId) : null;
      // A bed planned off a Bed prep task rather than a planting still has a reason to be here —
      // resolve it so the card can say so instead of showing a blank context line.
      const task=r.taskId ? (data.plantingTasks||[]).find(t=>t.id===r.taskId) : null;
      const taskLib=task && task.taskId ? ctTaskById(data, task.taskId) : null;
      const ops=(r.ops||[])
        .map(op=>({ op, reg:regByOp[op]||null, done:!!done[op], doneDate:done[op]||null }))
        .sort((a,b)=>{
          const sa=a.reg?a.reg.seq:9999, sb=b.reg?b.reg.seq:9999;
          return sa!==sb ? sa-sb : a.op.localeCompare(b.op);
        });
      // What the bed has to be ready for: its linked planting, else the soonest one on the
      // schedule for that bed, else the task that asked for it.
      const s=schedByBed[r.bedId];
      const schedPlanting = planting || (s ? s.p : null);
      const needBy = (planting && (planting.tp||planting.sow)) || (s && s.d) || (task && task.due) || null;
      const remaining=ops.filter(x=>!x.done).length;
      const doneDates=ops.map(x=>x.doneDate).filter(Boolean).sort();
      return { planId:r.id, bedId:r.bedId, bed, week:r.week, notes:r.notes,
               carried:r.week!==weekISO, planting, plantingId:r.plantingId, schedPlanting,
               task, taskName:(taskLib&&taskLib.name)||(task&&task.label)||"", taskId:r.taskId,
               ops, remaining, startMin:r.startMin, day:r.day,
               minutesOverride:r.minutesOverride,
               needBy, when:whenOf(needBy),
               preppedDate: (ops.length && !remaining) ? doneDates[doneDates.length-1] : null };
    }).filter(x=>x.bed)                       // a plan row whose bed was deleted is not renderable
      .sort(bpBedOrder);

    // Pivot into pass order. Beds within an operation sort in driving order — block, then position
    // in the block — because the whole point of this view is doing them in one run up the field.
    const byOp={};
    beds.forEach(b=>b.ops.forEach(x=>{
      const g=(byOp[x.op] || (byOp[x.op]={op:x.op, reg:x.reg, beds:[], done:[]}));
      (x.done ? g.done : g.beds).push(b);
    }));
    const byAttach={};
    Object.values(byOp).forEach(g=>{
      g.beds.sort(bpBedOrder); g.done.sort(bpBedOrder);
      const withMinOverride=g.beds.find(b=>b.minutesOverride!=null);
      g.minutes = withMinOverride ? withMinOverride.minutesOverride
        : (g.reg && g.reg.minutes!=null ? g.reg.minutes*g.beds.length : null);
      // One bed_prep_plan row per bed per week, but a pass is scheduled as one job — the beds
      // share a single start time once any of them has one set (see wkMoveOneRow's write-back,
      // which patches every bed row in the group together).
      const withStart=g.beds.find(b=>b.startMin!=null);
      g.startMin = withStart ? withStart.startMin : null;
      const withDay=g.beds.find(b=>b.day!=null);
      g.day = withDay ? withDay.day : null;
      const key=(g.reg&&g.reg.attachment)||"";
      const a=(byAttach[key] || (byAttach[key]={attachment:key, ops:[], seq:g.reg?g.reg.seq:9999}));
      a.ops.push(g);
      if(g.reg && g.reg.seq<a.seq) a.seq=g.reg.seq;   // an attachment sorts by its earliest pass
    });
    const passes=Object.values(byAttach).map(a=>{
      a.ops.sort((x,y)=>{
        const sx=x.reg?x.reg.seq:9999, sy=y.reg?y.reg.seq:9999;
        return sx!==sy ? sx-sy : x.op.localeCompare(y.op);
      });
      a.name = a.attachment || a.ops.map(g=>g.op).join(" / ");
      a.bedCount = a.ops.reduce((n,g)=>n+g.beds.length, 0);
      a.doneCount = a.ops.reduce((n,g)=>n+g.done.length, 0);
      // A finished pass is kept rather than dropped, so a mis-tick can be undone from the view it
      // was made in — it just sorts to the bottom and renders collapsed.
      a.complete = a.bedCount===0;
      const mins=a.ops.map(g=>g.minutes).filter(m=>m!=null);
      a.minutes = mins.length ? mins.reduce((s,m)=>s+m,0) : null;
      return a;
    }).sort((a,b)=> (a.complete?1:0)-(b.complete?1:0) || a.seq-b.seq);

    // ---- Suggestions: beds that look like they want prep but aren't planned yet ----
    const planned=new Set(beds.map(b=>b.bedId));
    const sugg={};                                   // bedId -> {bed, reasons:[], sources:Set}
    // `ref` carries the planting or task that prompted the suggestion, so adding the bed can link
    // it on the plan row — that link is what lets the bed card keep saying WHY it's being prepped
    // ("Lettuce Cos · TP 14 Sep") once it's no longer a suggestion.
    const add=(bedId, reason, source, ref)=>{
      if(!bedId || planned.has(bedId)) return;
      const bed=bedById[bedId]; if(!bed) return;
      const s=(sugg[bedId] || (sugg[bedId]={bedId, bed, reasons:[], sources:new Set(), defaultOps}));
      if(!s.reasons.includes(reason)) s.reasons.push(reason);
      s.sources.add(source);
      if(ref && ref.plantingId && !s.plantingId) s.plantingId=ref.plantingId;
      if(ref && ref.taskId && !s.taskId) s.taskId=ref.taskId;
      // The soonest date anything needs this bed ready by decides its group.
      if(ref && ref.date && (!s.needBy || ref.date<s.needBy)){
        s.needBy=ref.date;
        if(ref.planting) s.planting=ref.planting;
      }
    };

    // 1. Plantings on the schedule — a bed with a crop going in soon (or late going in) needs to
    //    be ready for it.
    sched.forEach(({p,d})=>{
      const what=p.tp?"TP":"Sow";
      const label=(p.crop||"Crop")+(p.variety?" "+p.variety:"")+" · "+what+" "+d;
      (p.bedIds||[]).forEach(bid=>add(bid, label, "planting", {plantingId:p.id, date:d, planting:p}));
    });

    // 2. Overdue on its target interval. Yields nothing until intervals are set, and a never-done
    //    operation is deliberately not overdue — same rule as the app's bpOverdueOps.
    const lastEver=doneSince("");
    const todayStr=wkISO(now);
    (data.beds||[]).forEach(bed=>{
      const per=lastEver[bed.id]||{};
      registry.forEach(r=>{
        if(r.days==null || r.archived) return;
        const last=per[r.op]; if(!last) return;
        const days=Math.round((wkParse(todayStr)-wkParse(last))/86400000);
        if(days>r.days) add(bed.id, "overdue: "+r.op+" ("+days+"d)", "overdue");
      });
    });

    // 3. Bed prep tasks close to this week, not only inside it. A task due a few days into next
    //    week still means the bed should be ready now, and one overdue from just before this week
    //    hasn't stopped needing doing just because the week turned over — so both sides of the week
    //    are in play here, using the same lookaheadDays dial as the plantings source above (source
    //    1) so "close" means one distance across every source, not a different window per rule.
    const taskBack=wkISO(wkAddDays(start, -lookaheadDays));
    (data.plantingTasks||[]).forEach(t=>{
      if(t.done || !t.due || !t.bedId) return;
      if(t.due<taskBack || t.due>horizon) return;
      const lib=t.taskId ? ctTaskById(data,t.taskId) : null;
      if(!lib || lib.category!=="Bed prep") return;
      const when = t.due<weekISO ? "overdue since "+t.due
                 : t.due<weekEnd ? "due "+t.due
                 : "due "+t.due+" (next)";
      add(t.bedId, "task: "+(lib.name||t.label||"Bed prep")+" · "+when, "task",
          {taskId:t.id, plantingId:t.plantingId||null, date:t.due});
    });

    const suggestions=Object.values(sugg)
      .map(s=>Object.assign({}, s, {sources:[...s.sources], reason:s.reasons[0],
        needBy:s.needBy||null, when:whenOf(s.needBy), planting:s.planting||null,
        preppedDate:preppedFor(s.bedId, s.needBy)}))
      .sort((a,b)=>bpBedOrder({bed:a.bed},{bed:b.bed}));

    return { weekISO, isCurrent, beds, passes, suggestions, registry, defaultOps };
  }

  // wkCollect only derives bed prep rows when the caller supplies the operation seed list, so a
  // consumer that doesn't know about bed prep (or doesn't want it) gets the old row set unchanged.
  function o_bpOps(opts){ return opts && opts.bpOps && opts.bpOps.length ? opts.bpOps : null; }

  // Driving order: up one block at a time, in bed order within it. Mirrors bedGroups()' sort.
  function bpBedOrder(a,b){
    const x=a.bed||{}, y=b.bed||{};
    const xb=String(x.block||""), yb=String(y.block||""), bp=v=>/^back paddock/i.test(v.trim())?1:0;
    const bl=bp(xb)-bp(yb) || xb.localeCompare(yb, undefined, {numeric:true});   // Back Paddock blocks last
    if(bl) return bl;
    if(x.order!=null && y.order!=null && x.order!==y.order) return x.order-y.order;
    return String(x.name||"").localeCompare(String(y.name||""), undefined, {numeric:true});
  }

  // A Planting Task with no linked Planting is a "manual" task (added via the weekly planner's
  // + Add task button — a one-off job, not tied to a crop/bed). Rather than threading a nullable
  // `p` through every renderer, it gets a synthetic zero-bed planting-shaped object (`crop` = its
  // own label, `bm:0` so the bed-metres-scaled minutes estimate below can't apply to it) so every
  // existing consumer of `row.p` (block rendering, By-crop&bed grouping, drag/assign/delete) keeps
  // working unchanged. `row.manual` flags it for the few call sites that DO want to tell the
  // difference (skip the redundant crop/bed context line, word the group-modal title correctly).
  function wkCollect(data, wkStartISO, now, opts){
    now = now || new Date();
    const start=wkParse(wkStartISO), end=wkAddDays(start,7), rows=[];
    // Overdue (still-open tasks due before the window) only surface on the *current* week.
    const isCurrent=wkSameDay(start, wkMonday(now));
    // A Bed prep task that a bed_prep_plan row was built from is represented by that plan's pass
    // rows below, so showing the task as well would double-count the same work. Bed prep tasks
    // with no plan row keep rendering exactly as they always have.
    const bpPlannedTaskIds=new Set();
    (data.bedPrepPlan||[]).forEach(r=>{ if(r.taskId) bpPlannedTaskIds.add(r.taskId); });
    (data.plantingTasks||[]).forEach(t=>{
      if(!t.due) return;
      if(bpPlannedTaskIds.has(t.id)) return;
      const manual=!t.plantingId;
      let p=null;
      if(manual){
        // A manual task may still name a Bed (added via the enhanced Add-task dialog) — carry it on
        // the synthetic planting so bedNameOf() and the By-bed grouping give it real context.
        // A block task covers every bed in that block (beds link to blocks by name).
        const blk=t.blockId?(data.blocks||[]).find(b=>b.id===t.blockId):null;
        const blkBeds=blk?(data.beds||[]).filter(b=>String(b.block||"").trim()===String(blk.name).trim()).map(b=>b.id):null;
        p={id:`manual:${t.id}`, crop:t.label||"Task", variety:blk?`Block ${blk.name}`:"", bedIds:blkBeds||(t.bedId?[t.bedId]:[]), bm:0, cropId:null};
      }else{
        p=(data.plantings||[]).find(x=>x.id===t.plantingId); if(!p) return;
      }
      // A task that references a library Task (whether placed on a bed/no-link, or on a planting)
      // shows that task's name/category rather than the bare label. One with neither a library link
      // nor a planting-derived name (a free-typed "quick" task, whether or not it's tied to a
      // planting — e.g. one raised from a Field walk note) falls back to its own Label; "(task)" is
      // reserved for the genuinely unnamed case, which shouldn't happen but must render as *something*.
      const libTask = t.taskId ? ctTaskById(data,t.taskId) : null;
      const task = libTask ? {name:libTask.name, category:libTask.category, duration:t.duration}
        : {name:t.label||"(task)", category:"Other", duration:t.duration};
      const due=wkParse(t.due), overdue=isCurrent && !t.done && due<start, inWeek=due>=start && due<end;
      if(!overdue && !inWeek) return;
      const dur=t.duration||task.duration||0;
      // manual tasks have no bed to scale against — their duration IS the minutes estimate.
      // No bed length on record → read the duration as plain minutes (the resize handle on This week
      // writes it that way — see wkResizeCommitOne). Multiplying by a zero length used to make
      // every such job 0 minutes, so a resize saved fine and then snapped straight back.
      const minutes = (manual || !(p.bm>0)) ? dur : dur*p.bm/15;
      rows.push({ id:t.id, t, p, task, due, overdue, inWeek, minutes, manual });
    });
    (data.plantings||[]).forEach(p=>{
      // Parked (wound into a zone) and skipped plantings aren't going in, so they have no sow or
      // plant-out to do — every other schedule read leaves them out too.
      if(p.parked || p.skipped) return;
      apLifecycle(p.tp?"transplant":"direct").forEach(step=>{
        if(step.df!=="sow" && step.df!=="tp") return;          // pre-harvest milestones only
        const dstr=p[step.df]; if(!dstr) return;               // no date set → nothing to schedule
        const due=wkParse(dstr), sr=statusRank(step.stage), cur=statusRank(p.status), done=cur>=sr;
        const overdue=isCurrent && !done && due<start, inWeek=due>=start && due<end;
        if(!overdue && !inWeek) return;
        const msName = step.df==="tp" ? "Transplant" : (p.tp ? "Sow (trays)" : "Direct sow");
        const msTask = (data.tasks||[]).find(x=>x.name===msName);
        // A per-planting override (dragged on this one block) beats the shared library Task's
        // default — same unit (minutes per 15m bed) either way, so the scaling below is unchanged.
        const msDurOverride = step.df==="tp" ? p.tpDuration : p.sowDuration;
        const msDur = msDurOverride!=null ? msDurOverride : (msTask && msTask.duration!=null ? msTask.duration : null);
        const msMinutes = msDur==null ? null : p.bm>0 ? msDur*p.bm/15 : msDur;   // no bed length: plain minutes, as above
        const msStart = step.df==="tp" ? p.tpStart : p.sowStart;
        rows.push({
          id:`ms:${p.id}:${step.df}`, kind:"milestone", msDf:step.df, msLocked:cur>sr,
          t:{done, repeat:0, start:msStart??null}, p, task:msTask||{name:msName, category:""},
          due, overdue, inWeek, minutes:msMinutes,
        });
      });
    });
    // Tarps contribute two synthetic jobs each — lay on the start date, pull on the end date.
    // Deliberately derived rather than materialised as Planting Task records: a tarp's dates move
    // whenever its planting's harvest dates move, and derived rows can't drift out of step with
    // them. Same synthetic-planting trick as the manual branch above, so every downstream renderer
    // (blocks, grouping, drag) keeps working — but with a real bed, so bedNameOf() and the
    // bed-metre-scaled minutes estimate both resolve.
    (data.tarps||[]).forEach(tarp=>{
      if(!tarp.bedId) return;                                  // a tarp with no bed isn't schedulable
      const linked = tarp.plantingId ? (data.plantings||[]).find(x=>x.id===tarp.plantingId) : null;
      const bed = (data.beds||[]).find(b=>b.id===tarp.bedId);
      const bm = tarp.bm != null ? tarp.bm : (bed && bed.len != null ? bed.len : 0);
      const cur = tarpRank(tarp.status);
      TARP_STEPS.forEach((s,i)=>{
        const dstr = tarp[s.df]; if(!dstr) return;
        const due=wkParse(dstr), done=cur>=tarpRank(s.stage);
        const overdue=isCurrent && !done && due<start, inWeek=due>=start && due<end;
        if(!overdue && !inWeek) return;
        const task=(data.tasks||[]).find(x=>x.name===s.label);
        rows.push({
          id:`tarp:${tarp.id}:${s.step}`, kind:"tarp", tarpStep:s.step, tarp, step:s,
          msLocked: cur>tarpRank(s.stage),                     // already past it — same lock as milestones
          // start = this job's own pinned clock time (null until dragged), so the calendar can
          // honour it exactly as it does a task's Start minute or a milestone's Sow start minute
          t:{done, repeat:0, start:tarp[s.startMin] ?? null, assignee:tarp[s.assignee]||""},
          p:{ id:`tarp:${tarp.id}`, crop:linked?`Tarp · after ${linked.crop}`:"Tarp",
              variety:"", bedIds:[tarp.bedId], bm, cropId:null },
          task: task || {name:s.label, category:"Bed prep"},
          due, overdue, inWeek,
          minutes: tarp[s.minutes]!=null ? tarp[s.minutes]
            : task && task.duration!=null ? (bm>0 ? task.duration*bm/15 : task.duration) : null,
        });
      });
    });
    // Scheduled sprays (Status "Planned") surface as one synthetic "spray" task each — the whole
    // spray is one job (unlike tarps, which split per bed), so a single row covers all its beds.
    // Same synthetic-planting trick as the branches above; ticking it done is handled app-side by
    // opening the log prefilled, which flips the record to Logged and drops it back out of here.
    (data.sprayApplications||[]).forEach(a=>{
      if(a.status!=="Planned" || !a.date) return;
      const due=wkParse(a.date), overdue=isCurrent && due<start, inWeek=due>=start && due<end;
      if(!overdue && !inWeek) return;
      const crops=(a.cropIds||[]).map(id=>(data.crops||{})[id]).filter(Boolean).join(", ");
      rows.push({
        id:`spray:${a.id}`, kind:"spray", app:a,
        t:{done:false, repeat:0, start:a.startMin!=null?a.startMin:null, assignee:a.sprayedBy||""},
        p:{ id:`spray:${a.id}`, crop:crops||"Spray", variety:"", bedIds:(a.bedIds||[]).slice(), bm:0, cropId:null },
        task:{name:"Spray", category:"Spray"},
        due, overdue, inWeek, minutes:a.durationMin!=null?a.durationMin:null,
      });
    });
    // Bed prep passes. One row per operation, covering every bed still needing it — a pass with one
    // attachment over six beds is one job, not six, which is the same reasoning as the
    // bed_prep_events shape. Derived rather than materialised as Planting Tasks: the plan changes
    // every time a chip is tapped on the Bed prep page, and derived rows can't drift out of step
    // with it. Beds already logged are subtracted, so the row shrinks as the run progresses and
    // drops out entirely once the last bed is ticked — the same lifecycle as a planned spray.
    //
    // `bpOps` has to be passed in: the seed list lives in the app, not here.
    if(o_bpOps(opts)){
      const bp=bpPlanForWeek(data, wkStartISO, now, {bpOps:o_bpOps(opts)});
      bp.passes.forEach(a=>a.ops.forEach(g=>{
        if(!g.beds.length) return;
        rows.push({
          id:`bprep:${g.op}:${wkStartISO}`, kind:"bedprep", bpOp:g.op, bpAttach:a.name,
          bpBeds:g.beds.map(b=>b.bedId), bpPlanIds:g.beds.map(b=>b.planId),
          t:{done:false, repeat:0, start:g.startMin, assignee:""},
          p:{ id:`bprep:${a.name}`, crop:a.name, variety:"",
              bedIds:g.beds.map(b=>b.bedId), bm:0, cropId:null },
          task:{name:g.op, category:"Bed prep"},
          // No day chosen yet — or a day carried in from a stale/previous week's plan row, now
          // outside the 7 columns actually on screen — defaults to the week's Monday, same as
          // always; a day genuinely within the browsed week (dragged here) shows there instead.
          due:(g.day && g.day>=wkStartISO && g.day<wkISO(end)) ? wkParse(g.day) : start,
          overdue:false, inWeek:true, minutes:g.minutes,
        });
      }));
    }
    return {rows,start};
  }

  // Pure "what should ticking/unticking this milestone checkbox do" rule, factored out of the
  // app's wkToggleMilestone so both the app (optimistic UI + rollback) and anything else that
  // wants to advance a planting's status (e.g. an MCP tool) apply the exact same stepper.
  // Linear stepper (mirrors the Add-planting dialog's Progress checklist): ticking advances Status
  // to that stage; unticking the frontier steps back one; already-past-it is a locked no-op (null).
  function nextMilestoneStep(planting, df){
    const lc = apLifecycle(planting.tp ? "transplant" : "direct");
    const i = lc.findIndex(s=>s.df===df);
    if(i<0) return null;
    const cur=statusRank(planting.status), sr=statusRank(lc[i].stage);
    if(cur<sr) return {status: lc[i].stage};
    if(cur===sr) return {status: i===0?"Planned":lc[i-1].stage};
    return null; // already past this stage — locked, no-op
  }

  // sow/tp are the only milestones with an "actual date" counterpart (h1/h2 don't — see the
  // pl_tpActual comment above); maps a milestone df to the app-side planting property to stamp.
  const MILESTONE_ACTUAL_KEY = {sow:"sowActual", tp:"tpActual", h1:"h1Actual", h2:"h2Actual"};

  // Wraps nextMilestoneStep with the actual-date side effect: ticking a milestone forward stamps
  // today's date into its actual-date field (only if that field is still blank — never clobbers a
  // hand-entered or previously-stamped value); unticking the frontier clears it again, since that
  // reverses the whole "this happened" event, not just the Status label. Shared so the app and the
  // MCP server's advance_milestone tool can't diverge on this either.
  function buildMilestonePatch(planting, df, todayISO){
    const lc = apLifecycle(planting.tp ? "transplant" : "direct");
    const i = lc.findIndex(s=>s.df===df);
    if(i<0) return null;
    const cur=statusRank(planting.status), sr=statusRank(lc[i].stage);
    const actualKey = MILESTONE_ACTUAL_KEY[df];
    if(cur<sr){
      const patch={status: lc[i].stage};
      if(actualKey) patch[actualKey]=todayISO;
      return patch;
    }
    if(cur===sr){
      const patch={status: i===0?"Planned":lc[i-1].stage};
      if(actualKey) patch[actualKey]=null;
      return patch;
    }
    return null; // already past this stage — locked, no-op
  }

  // ---- Catch-up: plantings that slipped ----------------------------------------------------
  //
  // A planting has slipped when the step it's waiting on is dated in the past: still Planned with
  // its sow date gone, or Seeded in the nursery with its plant-out date gone. A crop still in the
  // ground after its last harvest date turns up too — but only while it blocks the next crop due
  // in one of its beds, because picking a few weeks over is normal until something needs the bed.
  //
  // Nothing in here picks a fix. The page asks two questions — what slipped, and what would this
  // change run into — and the grower decides. All pure (data in, plain objects out) so
  // scripts/test-catchup.mjs can run it against a backup snapshot.
  const CU_MS = ["sow","tp","h1","h2"];
  const CU_MS_LABEL = {sow:"Sow", tp:"Plant out", h1:"First harvest", h2:"Last harvest"};
  // A planting task's Anchor names one of the four milestones; its position here decides whether
  // moving a milestone carries the task (moving the plant-out leaves sow-anchored jobs alone).
  const CU_ANCHOR_IDX = {"Sow":0, "Transplant":1, "First harvest":2, "Last harvest":3};
  const CU_LOOKAHEAD_DAYS = 14;
  const CU_BED_SLACK_M = 2;   // same tolerance as the app's BED_FIT_SLACK
  const cuAdd  = (iso,n) => wkISO(wkAddDays(wkParse(iso), n));
  const cuDiff = (a,b) => Math.round((wkParse(b) - wkParse(a)) / 86400000);

  // Still on the plan: not wound into a zone, not failed, not skipped.
  function cuLive(p){ return !!p && !p.parked && !p.failed && !p.skipped; }
  // Status tests spelled out rather than via statusRank, which ranks any unknown status (blank,
  // or a stray "Harvested") as Planned.
  function cuNotIn(p){ return !p.status || p.status==="Planned"; }
  function cuInGround(p){ return p.status==="In ground" || p.status==="Harvesting"; }
  function cuDone(p){ return p.status==="Finished" || p.status==="Harvested"; }
  // When the planting needs its bed (plant-out for a transplant, the sowing for a direct crop) and
  // when it gives it back. One with no harvest dates yet holds the bed from its start only.
  function cuGroundStart(p){ return p.tp || p.sow || ""; }
  function cuGroundEnd(p){ return p.h2 || p.h1 || p.tp || p.sow || ""; }
  // The milestone a push moves. Not sown yet: the whole planting moves, from its sow date. Already
  // in the nursery: only the plant-out moves. In the ground: there is nothing left to push.
  function cuMovable(p){
    if(cuNotIn(p)) return p.sow ? "sow" : null;
    if(p.status==="Seeded") return p.tp ? "tp" : null;
    return null;
  }

  // How a planting's metres sit across its beds. bm is the TOTAL across them.
  // - A RUN-ON (more metres than the beds before the last can hold — what the crop map's "run it on
  //   into the next bed" makes) fills in the order the beds are listed: each takes up to its own
  //   length, the last takes what's left. 20m on G13 then G14 is 15m + 5m, not 10m + 10m.
  // - Anything else is spread evenly, the way a planting entered on several beds is meant: 30m on
  //   two 30m beds is 15m each, not 30m in the first and an empty second.
  // One bed just holds bm (even past its length — the over-length case, flagged elsewhere). No bm,
  // or a bed of unknown length: null / even. Returns {bedId: metres}.
  function bedShares(data, p){
    const ids=p.bedIds||[], out={};
    if(!(p.bm>0) || !ids.length){ ids.forEach(id=>{ out[id]=null; }); return out; }
    if(ids.length===1){ out[ids[0]]=p.bm; return out; }
    const lens=ids.map(id=>{ const b=(data.beds||[]).find(x=>x.id===id); return b && b.len>0 ? Number(b.len) : null; });
    const even=()=>{ ids.forEach(id=>{ out[id]=Math.round(p.bm/ids.length*10)/10; }); return out; };
    if(lens.some(l=>l==null)) return even();
    const beforeLast=lens.slice(0,-1).reduce((s,l)=>s+l,0);
    if(!(p.bm>beforeLast+0.001)) return even();
    let left=Number(p.bm);
    ids.forEach((id,i)=>{
      const take = i===ids.length-1 ? left : Math.min(lens[i], left);
      out[id]=Math.round(Math.max(0,take)*10)/10; left-=take;
    });
    return out;
  }
  function bedShare(data, p, bedId){ const s=bedShares(data,p)[bedId]; return s==null ? null : s; }

  // Beds p and o both sit on, minus any where their lengths fit side by side — two half-bed
  // plantings sharing a bed are a layout, not a clash. bm is the planting's total across its beds.
  function cuSharedBeds(data, p, o){
    const mine=p.bedIds||[];
    return (o.bedIds||[]).filter(b=>{
      if(!mine.includes(b)) return false;
      const bed=(data.beds||[]).find(x=>x.id===b), a=bedShare(data,p,b), c=bedShare(data,o,b);
      if(bed && bed.len>0 && a!=null && c!=null && a+c<=bed.len+CU_BED_SLACK_M) return false;
      return true;
    });
  }
  // The next crop due in any of p's beds after p itself goes in.
  function cuBedAfter(data, p){
    const s=cuGroundStart(p); let best=null;
    (data.plantings||[]).forEach(o=>{
      if(o.id===p.id || !cuLive(o) || cuDone(o)) return;
      const os=cuGroundStart(o); if(!os || (s && os<=s)) return;
      const beds=cuSharedBeds(data,p,o); if(!beds.length) return;
      if(!best || os<best.start) best={p:o, start:os, bedIds:beds};
    });
    return best;
  }
  // The next sowing in p's succession group.
  function cuNextSowing(data, p){
    if(!p.group || !p.sow) return null;
    let best=null;
    (data.plantings||[]).forEach(o=>{
      if(o.id===p.id || o.group!==p.group || !cuLive(o) || !o.sow || o.sow<=p.sow) return;
      if(!best || o.sow<best.sow) best={p:o, sow:o.sow};
    });
    return best;
  }
  // "4 of 6": p's place in its succession group by sow date. Skipped sowings keep their number.
  function cuGroupPos(data, p){
    if(!p.group) return null;
    const all=(data.plantings||[]).filter(o=>o.group===p.group && !o.parked && o.sow)
      .sort((a,b)=>a.sow.localeCompare(b.sow) || String(a.id).localeCompare(String(b.id)));
    const i=all.findIndex(o=>o.id===p.id);
    return i<0 ? null : {n:i+1, of:all.length};
  }

  // Every date and open task that moves when milestone `ms` moves by `delta` days. includeSelf
  // false (a step done late) leaves that step's planned date as history — the actual date goes
  // beside it — and moves only what comes after. Done tasks never move. A task anchored to an
  // earlier milestone stays put; one with no anchor follows a sow or plant-out move but not a
  // harvest change.
  function cuShift(data, p, ms, delta, includeSelf){
    const i=CU_MS.indexOf(ms);
    if(!delta || i<0) return {moves:[], tasks:[]};
    const moves=CU_MS.slice(includeSelf===false ? i+1 : i).filter(k=>p[k])
      .map(k=>({key:k, label:CU_MS_LABEL[k], from:p[k], to:cuAdd(p[k],delta)}));
    const tasks=(data.plantingTasks||[]).filter(t=>{
      if(t.plantingId!==p.id || t.done || !t.due) return false;
      const a=t.anchor ? CU_ANCHOR_IDX[t.anchor] : null;
      return a==null ? i<=1 : a>=i;
    }).map(t=>({t, from:t.due, to:cuAdd(t.due,delta)}));
    return {moves, tasks};
  }

  // Crops later in p's beds that `after` (p with the change applied) now runs into: they start on
  // or before p's new last day but were clear of p as planned. An overlap already in the plan is a
  // deliberate relay, not something this change caused, so it isn't raised.
  function cuClashes(data, before, after){
    const s0=cuGroundStart(before), e0=cuGroundEnd(before), e1=cuGroundEnd(after);
    if(!e1) return [];
    const out=[];
    (data.plantings||[]).forEach(o=>{
      if(o.id===before.id || !cuLive(o) || cuDone(o)) return;
      const os=cuGroundStart(o); if(!os) return;
      if(s0 && os<=s0) return;        // it's in the bed before p
      if(os>e1) return;               // still clear
      if(e0 && os<=e0) return;        // overlapped already, as planned
      const beds=cuSharedBeds(data, after, o); if(!beds.length) return;
      out.push({p:o, start:os, bedIds:beds});
    });
    return out.sort((a,b)=>a.start.localeCompare(b.start));
  }

  // What happens if p's milestone `ms` lands on `toISO`. mode "push" moves the plan's own date;
  // "done" records the step as happened and moves only what follows. Same number of days either way.
  function cuPlanChange(data, p, ms, toISO, mode){
    const from=p[ms]||"";
    const delta=(from && toISO) ? cuDiff(from, toISO) : 0;
    const sh=cuShift(data, p, ms, delta, mode!=="done");
    const after={...p}; sh.moves.forEach(m=>{ after[m.key]=m.to; });
    const clashes=cuClashes(data, p, after);
    // Succession spacing: flagged when this now lands within half the planned gap of the next one.
    let gap=null;
    const next=cuNextSowing(data, p);
    if(next && next.p[ms] && from && toISO){
      const planned=cuDiff(from, next.p[ms]), now=cuDiff(toISO, next.p[ms]);
      if(planned>0 && now<=planned/2) gap={next:next.p, planned, now};
    }
    return {p, ms, mode, from, to:toISO, delta, moves:sh.moves, tasks:sh.tasks, after, clashes, gap};
  }

  // The date-only ways out of a change's clashes. Moving to another bed needs the bed suggester,
  // so the app adds that one itself.
  //   pushNext: every crop it runs into moves to the day after this one finishes
  //   endEarly: this one stops picking the day before the first of them goes in, if that still
  //             leaves some harvest
  function cuClashFixes(data, change){
    const fixes=[];
    if(!change.clashes.length) return fixes;
    const end=cuGroundEnd(change.after);
    const pushes=change.clashes.map(c=>{
      const ms=cuMovable(c.p); if(!ms) return null;
      const d=cuDiff(cuGroundStart(c.p), cuAdd(end,1));
      return cuPlanChange(data, c.p, ms, cuAdd(c.p[ms], d), "push");
    });
    if(pushes.every(Boolean)) fixes.push({kind:"pushNext", changes:pushes});
    const stop=cuAdd(change.clashes[0].start, -1), a=change.after;
    if(a.h2 && a.h1 && stop>=a.h1 && stop<a.h2)
      fixes.push({kind:"endEarly", h2:stop, lostDays:cuDiff(stop, a.h2)});
    return fixes;
  }

  // Sets p's last harvest to newH2 inside a write set, carrying its Last-harvest jobs and its tarp
  // (a tarp follows the crop it terminates) by the same number of days.
  function cuSetH2(data, w, p, fromH2, newH2){
    if(!fromH2 || !newH2 || fromH2===newH2) return w;
    const d=cuDiff(fromH2, newH2);
    (w.plantings[p.id] ||= {}).h2=newH2;
    (data.plantingTasks||[]).forEach(t=>{
      if(t.plantingId!==p.id || t.done || !t.due || t.anchor!=="Last harvest") return;
      w.tasks[t.id]=cuAdd(w.tasks[t.id]||t.due, d);
    });
    w.tarps[p.id]=(w.tarps[p.id]||0)+d;
    return w;
  }

  // Everything to write for a change plus the grower's pick of fix, as plain maps:
  //   plantings {id: {sow|tp|h1|h2|status|sowActual|tpActual|bedIds: value}}
  //   tasks     {taskId: newDue}
  //   tarps     {plantingId: days its tarp moves}
  // `extra` is merged into the changed planting's own writes (status, actual date).
  function cuWrites(data, change, fix, extra){
    const w={plantings:{}, tasks:{}, tarps:{}};
    const add=c=>{
      c.moves.forEach(m=>{ (w.plantings[c.p.id] ||= {})[m.key]=m.to; });
      c.tasks.forEach(s=>{ w.tasks[s.t.id]=s.to; });
      const h2=c.moves.find(m=>m.key==="h2");
      if(h2) w.tarps[c.p.id]=(w.tarps[c.p.id]||0)+cuDiff(h2.from, h2.to);
    };
    add(change);
    if(extra) Object.assign((w.plantings[change.p.id] ||= {}), extra);
    if(fix && fix.kind==="pushNext") fix.changes.forEach(add);
    if(fix && fix.kind==="endEarly") cuSetH2(data, w, change.p, change.after.h2, fix.h2);
    if(fix && fix.kind==="moveBed") (w.plantings[change.p.id] ||= {}).bedIds=[fix.bedId];
    return w;
  }

  // Plantings whose next step falls in the week starting weekISO and hasn't happened — what a
  // "too wet, push the week" works through.
  function cuWeekDue(data, weekISO){
    const end=cuAdd(weekISO,7), out=[];
    (data.plantings||[]).forEach(p=>{
      if(!cuLive(p)) return;
      const ms=cuMovable(p); if(!ms) return;
      const d=p[ms]; if(!d || d<weekISO || d>=end) return;
      out.push({p, ms, due:d});
    });
    return out.sort((a,b)=>a.due.localeCompare(b.due));
  }

  // The Catch-up list. No age cut-off on purpose: Bed prep drops a planting after two weeks late
  // as probably-just-not-ticked, but here staying until decided is the point.
  //   kind notin    still Planned, sow date passed
  //        nursery  Seeded, plant-out passed; carries how old the seedlings are against the plan
  //        over     in the ground past its last harvest, and the next crop in a bed is due within
  //                 the lookahead (or already waiting)
  function cuCollect(data, todayISO, opts){
    const o=opts||{}, look=o.lookaheadDays!=null ? o.lookaheadDays : CU_LOOKAHEAD_DAYS;
    const horizon=cuAdd(todayISO, look);
    const items=[];
    (data.plantings||[]).forEach(p=>{
      if(!cuLive(p) || cuDone(p)) return;
      let it=null;
      if(cuNotIn(p) && p.sow && p.sow<todayISO){
        it={kind:"notin", ms:"sow", due:p.sow};
      }else if(p.status==="Seeded" && p.tp && p.tp<todayISO){
        const sown=p.sowActual||p.sow;
        it={kind:"nursery", ms:"tp", due:p.tp,
            seedlingDays: sown ? cuDiff(sown, todayISO) : null,
            nurseryDays: (p.sow && p.tp) ? cuDiff(p.sow, p.tp) : null};
      }else if(cuInGround(p) && p.h2 && p.h2<todayISO){
        const nx=cuBedAfter(data, p);
        if(!nx || nx.start>horizon) return;
        it={kind:"over", ms:"h2", due:p.h2, waitDays:cuDiff(todayISO, nx.start)};
      }
      if(!it) return;
      items.push({id:p.id, p, ...it, lateDays:cuDiff(it.due, todayISO),
        bedAfter:cuBedAfter(data,p), next:cuNextSowing(data,p), pos:cuGroupPos(data,p)});
    });
    const late=new Set(items.filter(x=>x.kind!=="over").map(x=>x.id));
    items.forEach(x=>{ x.nextLate=!!(x.next && late.has(x.next.p.id)); });
    const order={notin:0, nursery:1, over:2};
    items.sort((a,b)=>(order[a.kind]-order[b.kind]) || (b.lateDays-a.lateDays)
      || String(a.p.crop).localeCompare(String(b.p.crop)));
    return items;
  }

  // Shared by loadAll() (browser) and any Node-side loader so both parse Planting Tasks identically.
  function parsePlantingTaskRecord(r){
    const F=CFG.f;
    return {
      id:r.id,
      plantingId:(r.fields[F.pt_planting]||[])[0] || null,
      taskId:(r.fields[F.pt_task]||[])[0] || null,
      label:r.fields[F.pt_label] || "",
      anchor:r.fields[F.pt_anchor] || "",
      offset:num(r.fields[F.pt_offset]),
      due:r.fields[F.pt_due] || "",
      done:!!r.fields[F.pt_done],
      doneDate:r.fields[F.pt_doneDate] || "",
      fertAppId:r.fields[F.pt_fertApp] || null,
      sowRecId:r.fields[F.pt_sowRec] || null,
      sprayAppId:r.fields[F.pt_sprayApp] || null,
      start: r.fields[F.pt_start]==null ? null : Number(r.fields[F.pt_start]),
      repeat:num(r.fields[F.pt_repeat]),
      until:r.fields[F.pt_until] || "",
      duration:num(r.fields[F.pt_duration]),
      assignee:r.fields[F.pt_assignee] || "",
      ttId:r.fields[F.pt_ttid] || "",
      gcalId:r.fields[F.pt_gcalid] || "",
      opsId:r.fields[F.pt_opsid] || "",
      bedId:(r.fields[F.pt_bed]||[])[0] || null,
      blockId:(r.fields[F.pt_block]||[])[0] || null,
    };
  }

  // The following parse* functions mirror loadAll()'s inline mapping in roseberry-planner.html.
  // They're additive (the app keeps its own inline copy — see planner-shared.js's header comment
  // for why: low drift risk, since both sides key off the single CFG.f above) and exist so a
  // Node-side loader (e.g. an MCP server) can build the same shape of `data` without hand-copying
  // the mapping a second time.
  function parseCropsAndDefs(cropRecords){
    const crops={}, cropDefs={};
    cropRecords.forEach(c => {
      crops[c.id] = c.fields["Crop"] ?? "Crop";
      cropDefs[c.id] = readDefaultFields(c.fields, "cr");
      cropDefs[c.id].type = c.fields[CFG.f.cr_type] || "";
    });
    return {crops, cropDefs};
  }

  // true / false / null — null meaning "not set here, inherit".
  function triBool(v){ return v===true ? true : v===false ? false : null; }

  function parseBeds(bedRecords){
    const F=CFG.f;
    return bedRecords.map(b => ({
      id:b.id, name:b.fields[F.bed_name] ?? "?",
      block:(b.fields[F.bed_block]||"").trim(),
      len:num(b.fields[F.bed_len]), wid:num(b.fields[F.bed_wid]),
      order:num(b.fields[F.bed_order]),
      category:b.fields[F.bed_category]||"",
      tunnel:!!b.fields[F.bed_tunnel],
      notes:b.fields[F.bed_notes]||"",
      // Irrigation. null (not 0) means "not set here, inherit" — irrigSpecFor() walks bed -> block
      // -> farm. num() already turns "" and undefined into null, which is the whole trick.
      method:b.fields[F.bed_method]||"", precipRate:num(b.fields[F.bed_precip]),
      emitSpacing:num(b.fields[F.bed_emitSpacing]), emitFlow:num(b.fields[F.bed_emitFlow]),
      lines:num(b.fields[F.bed_lines]), wetWidth:num(b.fields[F.bed_wetWidth]),
      soil:b.fields[F.bed_soil]||"",
      drip:triBool(b.fields[F.bed_drip]), overhead:triBool(b.fields[F.bed_overhead]),
      zoneId:b.fields[F.bed_zone]||"",
    }));
  }

  // Blocks. The app has always parsed these inline in roseberry-planner.html; this is the same
  // shape, here so the ingest job and the irrigation kernel can read a block's dripline defaults
  // without pulling in the page.
  function parseBlocks(blockRecords){
    const F=CFG.f;
    return blockRecords.map(b => ({
      id:b.id, name:b.fields[F.blk_name] ?? "?",
      x:num(b.fields[F.blk_x]), y:num(b.fields[F.blk_y]),
      orient:b.fields[F.blk_orient] || "Beds run vertical",
      preferredCropTypes:(b.fields[F.blk_prefTypes]||[]).slice(),
      method:b.fields[F.blk_method]||"", precipRate:num(b.fields[F.blk_precip]),
      emitSpacing:num(b.fields[F.blk_emitSpacing]), emitFlow:num(b.fields[F.blk_emitFlow]),
      lines:num(b.fields[F.blk_lines]), wetWidth:num(b.fields[F.blk_wetWidth]),
      soil:b.fields[F.blk_soil]||"", irrigNotes:b.fields[F.blk_irrigNotes]||"",
      drip:triBool(b.fields[F.blk_drip]), overhead:triBool(b.fields[F.blk_overhead]),
      zoneId:b.fields[F.blk_zone]||"",
      rot:num(b.fields[F.blk_rot]), label:b.fields[F.blk_label]||null,
    }));
  }

  // Bed Issues. `bedId` is the only required link. `types`/`crops` are the two exclusion lists —
  // both empty means the issue is informational and bedConflicts() will never return it.
  function parseBedIssues(issueRecords){
    const F=CFG.f;
    return issueRecords.map(i=>({
      id:i.id,
      bedId:(i.fields[F.bi_bed]||[])[0] || null,
      type:i.fields[F.bi_type]||"",
      severity:i.fields[F.bi_severity]||"Advisory",
      types:(i.fields[F.bi_types]||[]).slice(),
      cropIds:(i.fields[F.bi_crops]||[]).slice(),
      from:i.fields[F.bi_from]||"", until:i.fields[F.bi_until]||"",
      notes:i.fields[F.bi_notes]||"",
    }));
  }

  // Bed prep events. Unlike most parsers here, `bedIds` stays an array: one pass of the power
  // harrow across four beds is deliberately one record, so flattening to a single bed would lose
  // the other three. `ops` are raw BP_OPS strings — an operation renamed in code leaves old events
  // carrying the old name, which reads as "never done" for the new one rather than corrupting.
  function parseBedPrepEvents(records){
    const F=CFG.f;
    return records.map(e=>({
      id:e.id,
      date:e.fields[F.bpe_date]||"",
      bedIds:(e.fields[F.bpe_bed]||[]).slice(),
      ops:(e.fields[F.bpe_ops]||[]).slice(),
      by:e.fields[F.bpe_by]||"",
      notes:e.fields[F.bpe_notes]||"",
      taskId:(e.fields[F.bpe_task]||[])[0] || null,
    }));
  }

  // The bed prep operation registry. A null `days` means the operation has no overdue target and
  // is never flagged. `seq` is null for a row that predates the registry columns — bpOperations()
  // falls back to BP_OPS order for those rather than sorting them all to the front.
  function parseBedPrepTargets(records){
    const F=CFG.f;
    return records.map(t=>({
      id:t.id,
      op:t.fields[F.bpt_op]||"",
      days:num(t.fields[F.bpt_days]),
      attachment:t.fields[F.bpt_attach]||"",
      seq:num(t.fields[F.bpt_seq]),
      minutes:num(t.fields[F.bpt_mins]),
      isDefault:!!t.fields[F.bpt_default],
      archived:!!t.fields[F.bpt_archived],
    }));
  }

  // The weekly bed prep plan: one row per bed per week, listing the passes that bed needs.
  // `week` is the Monday of the target week.
  //
  // There is deliberately no done flag here. An operation counts as done when bedPrepEvents holds
  // a record with that bed + operation dated on or after `week` (see bpPlanForWeek), which keeps
  // the event log the single source of truth for what actually happened — the same table that
  // feeds bpLastDone(), the overdue flags and the Beds tab history. Log a pass from the Beds tab,
  // from a task tick or from the Bed prep page and the plan closes itself out either way.
  function parseBedPrepPlan(records){
    const F=CFG.f;
    return records.map(r=>({
      id:r.id,
      bedId:(r.fields[F.bpp_bed]||[])[0] || null,
      week:r.fields[F.bpp_week]||"",
      ops:(r.fields[F.bpp_ops]||[]).slice(),
      notes:r.fields[F.bpp_notes]||"",
      plantingId:(r.fields[F.bpp_planting]||[])[0] || null,
      taskId:(r.fields[F.bpp_task]||[])[0] || null,
      // One row per bed per week — a pass covering several beds carries the same start time/day on
      // each of their rows (see bpPlanForWeek's grouping and wkMoveOneRow's write-back). `day`
      // defaults to unset (shows on the week's Monday, per bpPlanForWeek/wkCollect) until dragged
      // to a specific day in Calendar; `week` still governs which WEEK the pass belongs to.
      startMin: num(r.fields[F.bpp_startMin]),
      day: r.fields[F.bpp_day]||null,
      // Overrides the computed reg.minutes*bedCount estimate once a pass's block has been resized
      // in Calendar — same shared-across-the-pass's-beds convention as startMin/day.
      minutesOverride: num(r.fields[F.bpp_minutesOverride]),
    }));
  }

  // The ordered operation registry, which is what every operation list in the app renders from.
  //
  // Four tiers, kept apart by disjoint `seq` bands so a seed name can never collide with a real
  // Sequence value and jump the queue:
  //   0-3999   registry rows with an explicit Sequence — the order the grower set
  //   4000+    registry rows predating the Sequence column, in BP_OPS order
  //   5000+    BP_OPS seed names, ONLY while the registry is still empty
  //   9000+    names found only in old events
  //
  // The seed tier fills a blank slate and then gets out of the way. Once the registry has any row
  // at all, the hardcoded list has done its job: continuing to inject it would resurrect names the
  // grower has deliberately renamed or deleted, which is how "Single Tine Ripped" came back as an
  // unsaved row immediately after being renamed to "S-tine Ripped".
  //
  // The history tier never gets out of the way, because that one is an integrity need rather than a
  // convenience: an operation named by an existing event has to render somewhere, or that event
  // silently stops counting. Those come back flagged `orphan` and archived.
  //
  // `archived` rows are returned too. Callers showing a picker filter them out; callers showing
  // history keep them, which is the whole point of archiving rather than deleting.
  function bpOperations(data, bpOpsSeed){
    const rows=(data && data.bedPrepTargets)||[], seed=bpOpsSeed||[];
    const seedIndex={}; seed.forEach((op,i)=>{ seedIndex[op]=i; });
    const out=[], seen=new Set();
    rows.filter(r=>r.op).forEach(r=>{
      if(seen.has(r.op)) return;                       // a duplicate row for one op: first wins
      seen.add(r.op);
      out.push({ id:r.id, op:r.op, attachment:r.attachment||"", days:r.days,
                 minutes:r.minutes, isDefault:!!r.isDefault, archived:!!r.archived,
                 seq: r.seq!=null ? r.seq
                    : 4000 + (seedIndex[r.op]!=null ? seedIndex[r.op] : 999) });
    });
    if(!out.length) seed.forEach((op,i)=>{
      if(seen.has(op)) return;
      seen.add(op);
      out.push({ id:null, op, attachment:"", days:null, minutes:null,
                 isDefault:false, archived:false, seq:5000+i });
    });
    ((data && data.bedPrepEvents)||[]).forEach(e=>(e.ops||[]).forEach(op=>{
      if(!op || seen.has(op)) return;
      seen.add(op);
      out.push({ id:null, op, attachment:"", days:null, minutes:null,
                 isDefault:false, archived:true, seq:9000, orphan:true });
    }));
    return out.sort((a,b)=> a.seq!==b.seq ? a.seq-b.seq : a.op.localeCompare(b.op));
  }

  // Do two date ranges overlap? A null/blank end of a range means unbounded that way, so an issue
  // with no dates at all overlaps everything. Deliberately more permissive than the app's
  // windowsOverlap(): there, missing dates mean "unknown, assume a clash"; here they mean
  // "always applies", which is what a blank Active from/until on an issue actually says.
  function rangesOverlap(aStart, aEnd, bStart, bEnd){
    const d=v=>{ if(!v) return null; const t=new Date(v); return isNaN(t)?null:t; };
    const as=d(aStart), ae=d(aEnd), bs=d(bStart), be=d(bEnd);
    if(ae && bs && ae < bs) return false;
    if(be && as && be < as) return false;
    return true;
  }

  // Which of this bed's issues does this crop hit, during this window?
  // Returns [] when there's nothing to say — callers decide how loudly to render the result, and
  // no caller may treat a non-empty result as a reason to refuse the planting (see the Bed Issues
  // table description: flagging is advisory, always). `win` is planWindow()'s {s,e} shape.
  // A blank cropType matches nothing rather than everything — Crop.Type is often unset, and
  // flagging every typeless crop would train people to ignore the warning.
  function bedConflicts({ issues, bedId, cropId, cropType, win }){
    if(!bedId || !Array.isArray(issues)) return [];
    const w=win||{};
    return issues.filter(i=>{
      if(i.bedId!==bedId) return false;
      const byCrop = !!cropId && (i.cropIds||[]).includes(cropId);
      const byType = !!cropType && (i.types||[]).includes(cropType);
      if(!byCrop && !byType) return false;
      return rangesOverlap(i.from, i.until, w.s, w.e);
    });
  }

  // ---- Field walk -----------------------------------------------------------------------
  // A walk is just a dated session — no status, no lifecycle. `created` is a client-stamped ISO
  // string rather than a server default because these rows are written through an offline queue
  // and may not reach Postgres for hours (see supabase-schema.sql).

  function parseFieldWalks(recs){
    const F=CFG.f;
    return recs.map(r=>({
      id:r.id, date:r.fields[F.fw_date]||"", walkers:r.fields[F.fw_walkers]||"",
      notes:r.fields[F.fw_notes]||"", weather:r.fields[F.fw_weather]||"",
      created:r.fields[F.fw_created]||"",
    })).sort((a,b)=>String(b.date).localeCompare(String(a.date)));   // newest walk first
  }

  // `note` is the prose as typed; bedIds/plantingIds/cropIds are the resolved @tokens. Both are
  // kept: the text has to survive a bed being renamed or a planting deleted, and the ids are what
  // the bed panel, map badges and any future "all pest sightings" query actually read.
  function parseWalkObservations(recs){
    const F=CFG.f;
    return recs.map(r=>({
      id:r.id,
      walkId:(r.fields[F.ob_walk]||[])[0] || null,
      bedIds:(r.fields[F.ob_bed]||[]).slice(),
      plantingIds:(r.fields[F.ob_planting]||[]).slice(),
      cropIds:(r.fields[F.ob_crop]||[]).slice(),
      note:r.fields[F.ob_note]||"",
      tags:(r.fields[F.ob_tags]||[]).slice(),
      severity:r.fields[F.ob_severity]||"",
      photos:(r.fields[F.ob_photos]||[]).slice(),
      created:r.fields[F.ob_created]||"",
      resolved:!!r.fields[F.ob_resolved],
      issueId:(r.fields[F.ob_issue]||[])[0] || null,
      taskId:(r.fields[F.ob_task]||[])[0] || null,
      sprayId:(r.fields[F.ob_spray]||[])[0] || null,
      notedAt:r.fields[F.ob_noted]||"",
    })).sort((a,b)=>String(a.created).localeCompare(String(b.created)));
  }

  function parseWalkLists(recs){
    const F=CFG.f;
    return recs.map(r=>({
      id:r.id, name:r.fields[F.wl_name]||"", kind:r.fields[F.wl_kind]||"General",
      taskId:(r.fields[F.wl_task]||[])[0] || null,
      order:num(r.fields[F.wl_order]),
      active:r.fields[F.wl_active]!==false,        // default-on, same as spray products
    })).sort((a,b)=>((a.order??1e9)-(b.order??1e9))||a.name.localeCompare(b.name));
  }

  function parseWalkListItems(recs){
    const F=CFG.f;
    return recs.map(r=>({
      id:r.id,
      listId:(r.fields[F.wli_list]||[])[0] || null,
      bedId:(r.fields[F.wli_bed]||[])[0] || null,
      plantingId:(r.fields[F.wli_planting]||[])[0] || null,
      note:r.fields[F.wli_note]||"",
      walkId:(r.fields[F.wli_walk]||[])[0] || null,
      added:r.fields[F.wli_added]||"",
      obsId:(r.fields[F.wli_obs]||[])[0] || null,
      done:!!r.fields[F.wli_done], doneAt:r.fields[F.wli_doneAt]||"",
      convertedTaskId:(r.fields[F.wli_convTask]||[])[0] || null,
      convertedAt:r.fields[F.wli_convAt]||"",
      order:num(r.fields[F.wli_order]),
    }));
  }

  // Nest items onto their list — same shape as attachSprayItems. Done items sort last so a long
  // list still opens on the things that haven't been dealt with.
  function attachWalkItems(lists, items){
    const byList={};
    (items||[]).forEach(it=>{ if(it.listId) (byList[it.listId] ||= []).push(it); });
    lists.forEach(l=>{
      l.items=(byList[l.id]||[]).slice().sort((a,b)=>
        (a.done-b.done) || ((a.order??1e9)-(b.order??1e9)) || String(a.added).localeCompare(String(b.added)));
    });
    return lists;
  }

  function parseFieldWalkTags(recs){
    const F=CFG.f;
    return (recs||[]).map(r=>({
      id:r.id, name:r.fields[F.fwt_name]||"", parent:r.fields[F.fwt_parent]||"",
    })).filter(t=>t.name && t.parent);
  }

  // Farm info — the reference library. Categories are a fixed taxonomy rather than a table because
  // they're navigation (the filter chips are the tab's spine), not data anyone needs to edit; free
  // tags carry everything the seven categories don't. "Files" and "Links" arrive as jsonb arrays,
  // so unlike every other parse* here they need a guard against a non-array landing in the column.
  const FARM_INFO_CATS = ["SOP","Soil report","Certification","Supplier","Equipment","Note","Reference"];

  function parseFarmInfo(recs){
    const F=CFG.f;
    const arr = v => Array.isArray(v) ? v : [];
    return (recs||[]).map(r=>({
      id:r.id,
      name:r.fields[F.fi_name]||"",
      category:r.fields[F.fi_cat]||"Note",
      tags:arr(r.fields[F.fi_tags]).slice(),
      body:r.fields[F.fi_body]||"",
      files:arr(r.fields[F.fi_files]).slice(),
      links:arr(r.fields[F.fi_links]).slice(),
      bedIds:arr(r.fields[F.fi_bed]).slice(),
      cropIds:arr(r.fields[F.fi_crop]).slice(),
      // Block/plot NAMES (not ids) — a bed's own `block` field is already a plain name string
      // everywhere else in the app, so this matches that rather than introducing a second way to
      // identify a block. Covers a whole plot without enumerating its beds, and — unlike a beds
      // snapshot — automatically includes any bed added to that block later.
      blockKeys:arr(r.fields[F.fi_block]).slice(),
      pinned:!!r.fields[F.fi_pinned],
      created:r.fields[F.fi_created]||"",
      updated:r.fields[F.fi_updated]||"",
      archived:!!r.fields[F.fi_archived],
    })).sort(farmInfoSort);
  }

  // Pinned first, then most-recently-touched. Falls back to "Created at" for rows that have never
  // been edited since creation, and finally to the title so the order is stable rather than
  // whatever PostgREST happened to return.
  function farmInfoSort(a,b){
    if(a.pinned!==b.pinned) return a.pinned ? -1 : 1;
    const at=a.updated||a.created||"", bt=b.updated||b.created||"";
    return String(bt).localeCompare(String(at)) || a.name.localeCompare(b.name);
  }

  // Fertiliser programs. Three tables because the three levels have genuinely different lifetimes:
  // a program is edited once a season, a round maybe twice, and items constantly. Flattening them
  // would mean rewriting every item row to rename a round.
  const FERT_UNITS = ["kg","g","L","ml"];

  function parseFertPrograms(recs){
    const F=CFG.f;
    return (recs||[]).map(r=>({
      id:r.id, name:r.fields[F.fp_name]||"", kind:r.fields[F.fp_kind]||"Amendment",
      notes:r.fields[F.fp_notes]||"", area:num(r.fields[F.fp_area]),
      order:num(r.fields[F.fp_order]), archived:!!r.fields[F.fp_archived],
      created:r.fields[F.fp_created]||"", updated:r.fields[F.fp_updated]||"",
    })).filter(p=>!p.archived)
      .sort((a,b)=>((a.order??1e9)-(b.order??1e9))||a.name.localeCompare(b.name));
  }

  function parseFertRounds(recs){
    const F=CFG.f;
    return (recs||[]).map(r=>({
      id:r.id, programId:(r.fields[F.fr_program]||[])[0]||null,
      name:r.fields[F.fr_name]||"", notes:r.fields[F.fr_notes]||"", order:num(r.fields[F.fr_order]),
    })).sort((a,b)=>((a.order??1e9)-(b.order??1e9))||a.name.localeCompare(b.name));
  }

  function parseFertItems(recs){
    const F=CFG.f;
    return (recs||[]).map(r=>({
      id:r.id,
      programId:(r.fields[F.fx_program]||[])[0]||null,
      roundId:(r.fields[F.fx_round]||[])[0]||null,
      blockId:(r.fields[F.fx_block]||[])[0]||null,
      blockLabel:r.fields[F.fx_blockLabel]||"",
      product:r.fields[F.fx_product]||"",
      rate:num(r.fields[F.fx_rate]),
      unit:r.fields[F.fx_unit]||"kg",
      lPerBed:num(r.fields[F.fx_lPerBed]),
      notes:r.fields[F.fx_notes]||"",
      order:num(r.fields[F.fx_order]),
    })).sort((a,b)=>((a.order??1e9)-(b.order??1e9))||a.product.localeCompare(b.product));
  }

  // kg/15m bed from a per-100m² rate. A 15 m x 0.75 m bed is 11.25 m², so the factor is 0.1125.
  // Verified against the old base's own formula column on all 45 round-1 rows. This is a WEIGHT —
  // it is deliberately not used to guess "L per bed", which the grower measures by volume.
  const FERT_BED_M2 = 11.25;
  function fertKgPerBed(ratePer100m2){
    return (ratePer100m2==null||ratePer100m2==="") ? null : (+ratePer100m2)*(FERT_BED_M2/100);
  }

  /* ---------- Mazzei 878-03 venturi injector ----------
     Transcribed from the manufacturer's "Model 878-03 Injector Performance Table" (REV 09.2014),
     water-suction page, US units. The US page is the source of truth rather than the metric page
     on the same sheet: it has the same rows but avoids a second rounding, so every metric figure
     the calculator shows is converted once from the printed PSIG/GPM/GPH numbers.

     Shape of the data, which is also the shape of the physics:
       - Each entry is one INLET pressure (upstream of the injector).
       - `motive` is the flow that passes through the injector at that inlet pressure. The table
         prints a single motive flow per inlet block, not one per outlet pressure — backpressure
         barely moves it until suction collapses, so treat it as constant across the block.
       - `zsp` is the Zero Suction Point: the outlet (downstream) pressure at which suction stops.
         Above it the injector draws nothing at all, which is the failure mode growers actually
         hit — it is never interpolated away, it's carried through as a hard ceiling.
       - `curve` is [outlet PSIG, water suction GPH] pairs, descending in suction as backpressure
         rises. The last printed point is well short of `zsp`; suction falls to zero at `zsp`. */
  const MAZZEI_878 = [
    { inlet:  5,  motive:  3.6, zsp:   4.1, curve: [[0,62.8],[1,36.1],[2,23.8],[3,7.3],[4,1.6]] },
    { inlet: 10,  motive:  5.2, zsp:   8.7, curve: [[0,93.7],[2,61.9],[5,36.4],[7,15.8],[8,3.7]] },
    { inlet: 15,  motive:  6.3, zsp:  12.5, curve: [[0,87.3],[5,62.1],[7,45.4],[10,23.6],[12,7.2]] },
    { inlet: 20,  motive:  7.3, zsp:  16.5, curve: [[0,82.8],[5,80.4],[10,48.6],[12,33.6],[15,21.0]] },
    { inlet: 25,  motive:  8.2, zsp:  21.0, curve: [[0,82.3],[5,81.3],[10,73.2],[15,45.3],[20,20.1]] },
    { inlet: 30,  motive:  8.9, zsp:  26.1, curve: [[0,79.9],[5,79.1],[10,76.9],[15,65.3],[20,35.3],[25,9.0]] },
    { inlet: 35,  motive:  9.7, zsp:  30.1, curve: [[0,79.3],[5,79.3],[10,77.5],[15,74.5],[20,52.3],[25,30.2]] },
    { inlet: 40,  motive: 10.3, zsp:  34.4, curve: [[0,77.4],[5,77.4],[10,77.4],[15,77.4],[20,73.6],[25,50.6],[30,28.2]] },
    { inlet: 45,  motive: 11.0, zsp:  38.4, curve: [[0,79.6],[5,79.6],[10,79.6],[15,79.6],[20,78.8],[25,67.0],[30,44.1],[35,22.0]] },
    { inlet: 50,  motive: 11.5, zsp:  42.3, curve: [[0,74.7],[5,74.7],[10,74.7],[15,74.7],[20,74.7],[25,68.3],[30,56.1],[35,36.6],[40,9.5]] },
    { inlet: 60,  motive: 12.6, zsp:  51.2, curve: [[0,72.4],[5,72.4],[10,72.4],[15,72.4],[20,72.4],[30,71.2],[35,63.3],[40,41.4],[45,16.3]] },
    { inlet: 70,  motive: 13.7, zsp:  58.3, curve: [[0,73.6],[5,73.6],[10,73.6],[15,73.6],[20,73.6],[30,73.6],[40,67.5],[45,46.9],[50,30.7],[55,12.9]] },
    { inlet: 80,  motive: 14.6, zsp:  67.5, curve: [[0,74.2],[5,74.2],[10,74.2],[15,74.2],[20,74.2],[30,74.2],[40,73.7],[50,56.9],[60,25.8],[65,7.9]] },
    { inlet: 90,  motive: 15.5, zsp:  75.6, curve: [[0,74.2],[5,74.2],[10,74.2],[20,74.2],[30,74.2],[40,74.2],[50,70.0],[60,47.8],[70,18.1],[75,0.84]] },
    { inlet:100,  motive: 16.3, zsp:  84.5, curve: [[0,76.3],[5,76.3],[10,76.3],[20,76.3],[30,76.3],[40,76.3],[50,74.5],[60,67.7],[70,44.6],[80,13.0]] },
    { inlet:120,  motive: 17.9, zsp: 101.0, curve: [[0,75.3],[5,75.3],[10,75.3],[20,75.3],[30,75.3],[40,75.3],[50,75.3],[60,74.9],[70,70.2],[80,61.2],[90,34.5],[100,8.5]] },
  ];

  // Unit conversions. Pressure is held internally in PSI and flow in the table's own units
  // (GPM motive, GPH suction) so that nothing is converted twice.
  const INJ_KPA_PER_PSI = 6.894757;
  const INJ_LPM_PER_GPM = 3.785412;      // US gallons
  const INJ_LPH_PER_GPH = 3.785412;

  function injToPsi(v, unit){
    if(v==null||v==="") return null;
    const n=+v; if(!isFinite(n)) return null;
    if(unit==="psi")  return n;
    if(unit==="bar")  return n*100/INJ_KPA_PER_PSI;
    return n/INJ_KPA_PER_PSI;             // kPa
  }
  function injFromPsi(psi, unit){
    if(psi==null) return null;
    if(unit==="psi") return psi;
    if(unit==="bar") return psi*INJ_KPA_PER_PSI/100;
    return psi*INJ_KPA_PER_PSI;
  }
  function injToGpm(v, unit){
    if(v==null||v==="") return null;
    const n=+v; if(!isFinite(n)) return null;
    if(unit==="gpm")  return n;
    if(unit==="lpm")  return n/INJ_LPM_PER_GPM;
    return n/60/INJ_LPM_PER_GPM;          // L/hr
  }

  // Suction at one outlet pressure, within a single inlet block. Linear between printed points,
  // then linear from the last printed point down to zero at the Zero Suction Point. Anything at
  // or above the ZSP is 0 — not "a bit of suction", zero.
  function injSuctionAt(row, outletPsi){
    if(outletPsi>=row.zsp) return 0;
    const c=row.curve;
    if(outletPsi<=c[0][0]) return c[0][1];
    for(let i=0;i<c.length-1;i++){
      const [x0,y0]=c[i], [x1,y1]=c[i+1];
      if(outletPsi<=x1){ const t=(outletPsi-x0)/(x1-x0); return y0+(y1-y0)*t; }
    }
    const [xl,yl]=c[c.length-1];
    const t=(outletPsi-xl)/(row.zsp-xl);
    return yl*(1-t);
  }

  /* Interpolate a whole synthetic inlet block for a pressure between two printed ones.
     Blending on raw outlet pressure would be wrong near the top of the curve — at 45 PSI inlet
     the 40 PSI block is already past its own ZSP while the 50 PSI block is still pulling, so a
     straight average invents suction that doesn't exist. Instead each block is sampled at the
     SAME FRACTION of its own ZSP, and the two samples are blended. The shape of the curve is
     preserved and the ceiling lands where it should. */
  function injBlock(inletPsi){
    const rows=MAZZEI_878;
    if(inletPsi<=rows[0].inlet) return {...rows[0], exact:true, inlet:rows[0].inlet};
    const last=rows[rows.length-1];
    if(inletPsi>=last.inlet) return {...last, exact:true, inlet:last.inlet};
    let lo=rows[0], hi=rows[1];
    for(let i=0;i<rows.length-1;i++){
      if(inletPsi>=rows[i].inlet && inletPsi<=rows[i+1].inlet){ lo=rows[i]; hi=rows[i+1]; break; }
    }
    if(inletPsi===lo.inlet) return {...lo, exact:true};
    if(inletPsi===hi.inlet) return {...hi, exact:true};
    const t=(inletPsi-lo.inlet)/(hi.inlet-lo.inlet);
    const zsp=lo.zsp+(hi.zsp-lo.zsp)*t;
    const motive=lo.motive+(hi.motive-lo.motive)*t;
    // Sample the blend on the union of both neighbours' fractional outlet positions.
    const fracs=new Set([0]);
    lo.curve.forEach(p=>fracs.add(p[0]/lo.zsp));
    hi.curve.forEach(p=>fracs.add(p[0]/hi.zsp));
    const curve=[...fracs].filter(f=>f<1).sort((a,b)=>a-b).map(f=>{
      const y=injSuctionAt(lo,f*lo.zsp)*(1-t)+injSuctionAt(hi,f*hi.zsp)*t;
      return [+(f*zsp).toFixed(2), +y.toFixed(1)];
    });
    return { inlet:inletPsi, motive, zsp, curve, exact:false, between:[lo.inlet,hi.inlet] };
  }

  /* The whole calculator in one call. Everything in and out is PSI / GPM / GPH; the UI converts.
       inletPsi   pressure available upstream of the injector (the pump's working pressure)
       pumpGpm    total flow the pump delivers, or null if unknown
       outletPsi  intended downstream pressure, or null to just report the block
     Returns the operating point plus the full curve, and `warnings` — the things that actually go
     wrong in the field, named rather than left for the grower to infer from a number. Warnings are
     structured `{code, ...}` with any pressures in PSI, not prose: the wording and the units both
     belong to whatever is displaying them, and this module has no idea whether the reader thinks
     in kPa, bar or PSI. */
  function injCalc({inletPsi, pumpGpm=null, outletPsi=null}){
    if(inletPsi==null||!isFinite(inletPsi)||inletPsi<=0) return null;
    const b=injBlock(inletPsi);
    const warn=[];
    if(inletPsi<MAZZEI_878[0].inlet) warn.push({code:"below_table", limitPsi:MAZZEI_878[0].inlet});
    if(inletPsi>MAZZEI_878[MAZZEI_878.length-1].inlet) warn.push({code:"above_table", limitPsi:MAZZEI_878[MAZZEI_878.length-1].inlet});
    if(pumpGpm!=null && pumpGpm>0 && pumpGpm<b.motive) warn.push({code:"pump_short"});
    let point=null;
    if(outletPsi!=null && isFinite(outletPsi)){
      const suction=injSuctionAt(b, outletPsi);
      point={
        outletPsi, suctionGph:suction,
        dropPsi: inletPsi-outletPsi,
        dropPct: inletPsi>0 ? (inletPsi-outletPsi)/inletPsi*100 : null,
        stopped: outletPsi>=b.zsp,
      };
      if(outletPsi>=b.zsp) warn.push({code:"no_suction", zspPsi:b.zsp, inletPsi});
      else if(outletPsi>b.zsp*0.9) warn.push({code:"near_zsp", zspPsi:b.zsp});
      if(outletPsi>=inletPsi) warn.push({code:"outlet_ge_inlet"});
    }
    const bypassGpm = (pumpGpm!=null && pumpGpm>0) ? pumpGpm-b.motive : null;
    return {
      model:"878-03", inletPsi, exact:b.exact, between:b.between||null,
      motiveGpm:b.motive, zspPsi:b.zsp, curve:b.curve,
      maxSuctionGph:b.curve.length?b.curve[0][1]:0,
      pumpGpm, bypassGpm,
      bypassPct: (bypassGpm!=null && pumpGpm>0) ? bypassGpm/pumpGpm*100 : null,
      point, warnings:warn,
    };
  }

  const FERT_METHODS = ["Spread","Incorporated","Banded","Fertigated"];

  function parseFertApplications(recs){
    const F=CFG.f;
    const arr = v => Array.isArray(v) ? v : [];
    return (recs||[]).map(r=>({
      id:r.id,
      date:r.fields[F.fa_date]||"",
      by:r.fields[F.fa_by]||"",
      programId:(r.fields[F.fa_program]||[])[0]||null,
      roundId:(r.fields[F.fa_round]||[])[0]||null,
      blockId:(r.fields[F.fa_block]||[])[0]||null,
      bedIds:arr(r.fields[F.fa_beds]).slice(),
      method:r.fields[F.fa_method]||"Spread",
      notes:r.fields[F.fa_notes]||"",
      photos:arr(r.fields[F.fa_photos]).slice(),
      created:r.fields[F.fa_created]||"",
      status:r.fields[F.fa_status]||"Logged",   // blank ⇒ Logged, as for sprays
      plantingId:arr(r.fields[F.fa_planting])[0]||null,
      planId:arr(r.fields[F.fa_plan])[0]||null,
      planOffset:num(r.fields[F.fa_planOffset]),
      prepOp:r.fields[F.fa_prepOp]||"",
      items:[],
    })).sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(b.id).localeCompare(String(a.id)));
  }

  function parseFertApplicationItems(recs){
    const F=CFG.f;
    return (recs||[]).map(r=>({
      id:r.id, appId:(r.fields[F.fai_app]||[])[0]||null,
      product:r.fields[F.fai_product]||"", rate:num(r.fields[F.fai_rate]),
      unit:r.fields[F.fai_unit]||"", total:num(r.fields[F.fai_total]), order:num(r.fields[F.fai_order]),
    })).sort((a,b)=>((a.order??1e9)-(b.order??1e9)));
  }

  // Nest items onto their application, same shape as attachSprayItems.
  function attachFertItems(apps, items){
    const by={}; (items||[]).forEach(i=>{ if(i.appId) (by[i.appId] ||= []).push(i); });
    apps.forEach(a=>{ a.items = by[a.id] || []; });
    return apps;
  }

  // Which beds are done for a program+round. The applications ARE the record — a bed is done
  // because something was logged against it, never because a flag was ticked somewhere else.
  // Returns a Set of bed ids.
  function fertBedsDone(apps, programId, roundId){
    const out=new Set();
    (apps||[]).forEach(a=>{
      if(a.status==="Planned") return;          // scheduled, not yet on the ground
      if(a.programId!==programId || a.roundId!==roundId) return;
      a.bedIds.forEach(b=>out.add(b));
    });
    return out;
  }

  /* ---------- Fertiliser costing ----------
     What this does and, more importantly, what it refuses to do.

     ONE RULE PRICES EVERYTHING: a Fert Item's `rate` is per 100 m² (that is the form's own label,
     roseberry-planner.html's fpFormHtml), so amount = rate * area/100 and cost = amount * $/unit.
     The shed page's two hero figures are both that same rule at different areas — kg/bed is it at
     11.25 m², the fertigation batch is it at the program's own Area m². Costing therefore never
     needs a second formula, and can't drift from what the grower reads in the shed.

     Consequence worth stating: a fertigation program is costed per BED here, not per batch. Summing
     the per-bed share over the beds it covers is the same number as the batch, scaled to the area
     actually planted. Adding the batch on top would double count, so we never do.

     `lPerBed` is not used and must not be. It is a measured volume the grower fills in from the
     shed, blank on most rows, and in a different dimension from the priced unit. Deriving cost from
     it would produce an authoritative-looking guess — the exact failure the fert page's own header
     comment warns about.

     Every function returns unpriced products alongside the total rather than silently treating a
     missing price as zero. A total that quietly understates itself is worse than no total. */

  // Bed area in m². Defaults to the same 15 m x 0.75 m bed FERT_BED_M2 encodes, so a bed with no
  // dimensions recorded prices identically to the shed page's kg/bed figure. `bm` (bed metres) is
  // the partial-bed case: a planting occupying 8 m of a bed is fertilised over 8 m, not the lot.
  function fertBedArea(bed, bm){
    const width = (bed && bed.wid!=null && bed.wid>0) ? bed.wid : 0.75;
    const metres = (bm!=null && bm>0) ? bm
                 : ((bed && bed.len!=null && bed.len>0) ? bed.len : (FERT_BED_M2/0.75));
    return metres*width;
  }

  // g and ml are the same substance as kg and L, priced per kg and per L. Anything else is left
  // alone and will simply fail to match the product's unit, which surfaces as unpriced.
  const FERT_UNIT_BASE = { kg:["kg",1], g:["kg",0.001], L:["L",1], ml:["L",0.001] };
  function fertToBaseUnit(amount, unit){
    const conv = FERT_UNIT_BASE[unit];
    if(!conv || amount==null) return null;
    return { amount: amount*conv[1], unit: conv[0] };
  }

  /* Pack price / pack size. BOTH are required, deliberately.

     An earlier version read a missing pack size as "the price is already per unit". That is a trap:
     leave the field blank on a $16 bag of gypsum and the product silently prices at $16/kg instead
     of $0.64/kg — a 25x overstatement produced by an empty field, on a page whose whole job is to
     be trusted with money. A blank pack size now means "not priced yet" and says so.

     Someone who genuinely knows a per-kilo price enters pack size 1 and that price, which reads
     correctly and is a choice rather than an omission. */
  function fertCostPerUnit(product){
    if(!product || product.packPrice==null) return null;
    if(product.packSize==null || product.packSize<=0) return null;
    return product.packPrice/product.packSize;
  }

  const fertNameKey = s => String(s||"").trim().toLowerCase().replace(/\s+/g," ");

  // The browser app parks parsed applications on `data.fertApps`; a Node-side reader following the
  // table key would call it `fertApplications`. Accept either rather than rename a global the whole
  // fert records page already reads.
  const fertAppsOf = data => data.fertApplications || data.fertApps || [];

  // Free-text product name -> catalog row. The fert tables store product as text (see the
  // CFG.tables comment), so this normalised-name lookup is the only join available. Later
  // duplicates lose to earlier ones so the sorted-by-name catalog is deterministic.
  function indexFertProducts(products){
    const by={};
    (products||[]).forEach(p=>{ const k=fertNameKey(p.name); if(k && !by[k]) by[k]=p; });
    return by;
  }

  // Cost one product line at a given area. Returns a line even when it can't be priced, flagged
  // with `why`, so the UI can tell "no price entered" apart from "priced in the wrong unit".
  function fertLineCost(item, productIndex, areaM2){
    const base = fertToBaseUnit(item.rate!=null ? item.rate*areaM2/100 : null, item.unit);
    const prod = productIndex[fertNameKey(item.product)] || null;
    const rowUnit = base ? base.unit : null;
    const line = {
      product:item.product||"—", amount: base?base.amount:null, unit:rowUnit,
      costPerUnit:null, cost:null, why:null,
    };
    if(base==null){ line.why = item.rate==null ? "no_rate" : "unknown_unit"; return line; }
    if(!prod){ line.why="no_product"; return line; }
    const cpu = fertCostPerUnit(prod);
    if(cpu==null){ line.why="no_price"; return line; }
    // A product priced per kg cannot price a rate given in litres. Refusing is the point.
    if(prod.unit && rowUnit && prod.unit!==rowUnit){ line.why="unit_mismatch"; return line; }
    line.costPerUnit=cpu; line.cost=base.amount*cpu;
    return line;
  }

  // Cost a set of items (one round, one bed) at an area. `unpriced` names the products that
  // contributed nothing, which is what the UI warns on.
  function fertRoundCost(items, productIndex, areaM2){
    const lines=(items||[]).map(i=>fertLineCost(i, productIndex, areaM2));
    const total=lines.reduce((s,l)=>s+(l.cost||0),0);
    const unpriced=[...new Set(lines.filter(l=>l.cost==null).map(l=>l.product))];
    return { total, lines, unpriced, complete: unpriced.length===0 };
  }

  // A fertigation program is farm-wide (its items carry no block — see fpVisibleItems), so it runs
  // on every block. An amendment program runs on a block only where it has rates for it.
  function fertProgramRunsOnBlock(program, items, blockId, blockName){
    if(!program) return false;
    if(program.kind==="Fertigation") return true;
    return (items||[]).some(i=>i.programId===program.id &&
      (i.blockId ? i.blockId===blockId : (i.blockLabel && blockName && i.blockLabel===blockName)));
  }

  // Plantings on a bed, oldest sow first — the order that decides which round each one draws.
  // `parked` plantings are excluded, matching every other read path (see pl_parked).
  function plantingsForBed(plantings, bedId){
    return (plantings||[])
      .filter(p=>!p.parked && !p.skipped && p.bedIds && p.bedIds[0]===bedId)
      .sort((a,b)=>String(a.sow||a.tp||"").localeCompare(String(b.sow||b.tp||""))
                 || String(a.id).localeCompare(String(b.id)));
  }

  // The Nth planting in a bed draws the Nth round, and past the last round it draws nothing.
  // "Then stop" is a deliberate choice over wrapping: a fifth planting on a four-round program is
  // more likely to mean the program is finished for that bed than that it restarts.
  function roundForPlantingIndex(rounds, idx){
    return (rounds||[])[idx] || null;
  }

  /* Season forecast. Walks bed -> its block's programs -> its plantings in date order -> the round
     each one draws -> the cost of that round over that planting's area. Returns the roll-ups the
     page renders, plus `rows` so a block can be drilled into.

     Beds whose block resolves to nothing are reported in `orphanBeds` rather than dropped. This is
     a live data problem, not a hypothetical: the Blocks table has DN/DS while every D bed is still
     labelled "D", so those beds would otherwise silently forecast zero. */
  function fertSeasonForecast(data, opts){
    const o=opts||{};
    const productIndex=indexFertProducts(data.fertProducts);
    const programs=(data.fertPrograms||[]).filter(p=>!o.programId || p.id===o.programId);
    const items=data.fertItems||[];
    const blocksById={}; (data.blocks||[]).forEach(b=>{ blocksById[b.id]=b; });
    const blockByName={}; (data.blocks||[]).forEach(b=>{ blockByName[String(b.name).trim()]=b; });

    const rows=[], orphanBeds=[], unpriced=new Set();
    const byProduct={}, byProgram={}, byBlock={};
    let total=0;

    (data.beds||[]).forEach(bed=>{
      const block=blockByName[String(bed.block||"").trim()]||null;
      if(!block){ orphanBeds.push(bed); return; }
      const plants=plantingsForBed(data.plantings, bed.id);
      if(!plants.length) return;

      programs.forEach(prog=>{
        if(!fertProgramRunsOnBlock(prog, items, block.id, block.name)) return;
        const rounds=(data.fertRounds||[]).filter(r=>r.programId===prog.id);
        plants.forEach((p, idx)=>{
          const round=roundForPlantingIndex(rounds, idx);
          if(!round) return;                       // past the last round: forecast nothing
          const roundItems=items.filter(i=>i.programId===prog.id && i.roundId===round.id &&
            (prog.kind==="Fertigation" ? true
              : (i.blockId ? i.blockId===block.id : i.blockLabel===block.name)));
          if(!roundItems.length) return;
          const area=fertBedArea(bed, p.bm);
          const res=fertRoundCost(roundItems, productIndex, area);
          res.unpriced.forEach(u=>unpriced.add(u));
          total+=res.total;
          byProgram[prog.id]=(byProgram[prog.id]||0)+res.total;
          byBlock[block.id]=(byBlock[block.id]||0)+res.total;
          res.lines.forEach(l=>{
            const e=(byProduct[l.product] ||= {product:l.product, amount:0, unit:l.unit, cost:0, priced:true});
            if(l.amount!=null && (e.unit==null || e.unit===l.unit)){ e.amount+=l.amount; e.unit=l.unit; }
            if(l.cost==null) e.priced=false; else e.cost+=l.cost;
          });
          rows.push({ blockId:block.id, blockName:block.name, bedId:bed.id, bedName:bed.name,
                      plantingId:p.id, crop:p.crop, variety:p.variety, sow:p.sow||p.tp||"",
                      plantingIndex:idx, programId:prog.id, programName:prog.name,
                      roundId:round.id, roundName:round.name, areaM2:area,
                      cost:res.total, lines:res.lines, complete:res.complete });
        });
      });
    });

    return { total, rows, byProduct, byProgram, byBlock,
             unpriced:[...unpriced], orphanBeds,
             beds:(data.beds||[]).length, plantings:(data.plantings||[]).length };
  }

  /* Cost of what was actually applied.

     There is a real wrinkle here, and it is a property of the farm's data rather than a bug to fix.
     The log records what the GROWER MEASURED, and for anything with a litres-per-bed figure that is
     LITRES — see the log-beds-done modal, which prefers lPerBed and stamps unit "L". But a dry
     amendment like compost or gypsum is bought and priced BY WEIGHT. Converting the logged litres
     to kilos would need a bulk density per product, which this codebase deliberately refuses to
     guess (the fertiliser page's own header comment explains why: an authoritative-looking guess is
     the expensive kind of error to make with fertiliser).

     So there are two ways to cost an application, and both are honest about which was used:

       "log"   — the logged amount priced directly. Used whenever it CAN be: the product is in the
                 catalogue and the logged unit converts to the priced unit. This is the best answer,
                 because it's what actually went out.
       "rates" — the application names its program, round, block and beds, so the round's own rates
                 (always kg or L per 100 m²) can be costed over those beds' area, exactly as the
                 forecast does. Used when the logged units can't be priced. It says what that work
                 cost according to the plan it was carried out from.

     An application with neither — no priceable log lines and no program/round to fall back on —
     contributes nothing and names its products in `unpriced`. It is never silently zeroed.        */
  function fertActualCost(data, opts){
    const o=opts||{};
    const productIndex=indexFertProducts(data.fertProducts);
    const bedById={}; (data.beds||[]).forEach(b=>{ bedById[b.id]=b; });
    const byProduct={}, byProgram={}; const unpriced=new Set(); const rows=[];
    let total=0;

    fertAppsOf(data).forEach(a=>{
      if(o.from && String(a.date)<o.from) return;
      if(o.to && String(a.date)>o.to) return;

      // 1. price the logged lines where possible
      let appTotal=0, priced=0; const lines=[];
      (a.items||[]).forEach(it=>{
        const amount = it.total!=null ? it.total
                     : (it.rate!=null ? it.rate*Math.max(1,(a.bedIds||[]).length) : null);
        const base=fertToBaseUnit(amount, it.unit||"kg");
        const prod=productIndex[fertNameKey(it.product)]||null;
        const cpu=prod?fertCostPerUnit(prod):null;
        const ok = base && cpu!=null && (!prod.unit || prod.unit===base.unit);
        const cost = ok ? base.amount*cpu : null;
        if(cost!=null){ appTotal+=cost; priced++; }
        lines.push({product:it.product||"—", amount:base?base.amount:null,
                    unit:base?base.unit:null, cost});
      });

      // 2. nothing priceable in the log? cost the round it was carried out from instead
      let basis = priced ? "log" : null;
      if(!priced && a.programId && a.roundId){
        const prog=(data.fertPrograms||[]).find(p=>p.id===a.programId);
        const block=(data.blocks||[]).find(b=>b.id===a.blockId);
        const items=(data.fertItems||[]).filter(i=>i.programId===a.programId && i.roundId===a.roundId &&
          (prog && prog.kind==="Fertigation" ? true
            : (i.blockId ? i.blockId===a.blockId : (block && i.blockLabel===block.name))));
        if(items.length){
          const area=(a.bedIds||[]).reduce((s,id)=>s+fertBedArea(bedById[id], null), 0);
          if(area>0){
            const res=fertRoundCost(items, productIndex, area);
            if(res.total>0){
              basis="rates"; appTotal=res.total;
              lines.length=0; res.lines.forEach(l=>lines.push(l));
            }
          }
        }
      }

      lines.forEach(l=>{
        if(l.cost==null) unpriced.add(l.product||"—");
        const e=(byProduct[l.product||"—"] ||= {product:l.product||"—", amount:0, unit:l.unit, cost:0, priced:true});
        if(l.amount!=null && (e.unit==null||e.unit===l.unit)){ e.amount+=l.amount; e.unit=l.unit; }
        if(l.cost==null) e.priced=false; else e.cost+=l.cost;
      });

      total+=appTotal;
      if(a.programId) byProgram[a.programId]=(byProgram[a.programId]||0)+appTotal;
      rows.push({ id:a.id, date:a.date, programId:a.programId, roundId:a.roundId,
                  blockId:a.blockId, beds:(a.bedIds||[]).length, method:a.method,
                  cost:appTotal, lines, basis:basis||"none" });
    });
    rows.sort((x,y)=>String(y.date).localeCompare(String(x.date)));
    return { total, rows, byProduct, byProgram, unpriced:[...unpriced],
             fromRates: rows.filter(r=>r.basis==="rates").length };
  }

  /* The dollar figure on a week-planner row. Resolves the library task's Fert program, then the
     round from where this task's planting sits in its bed, then prices that round over the area the
     planting occupies. Returns null for any task with no program set, which is most of them.

     Planned sprays resolve differently — through the mix's own product lines — but price through
     the same fertLineCost, so a spray and a fert round on the same page are the same kind of
     number. A spray is costed over the beds it names, at whole-bed area. */
  function fertTaskCost(row, data){
    if(!row) return null;
    const productIndex=indexFertProducts(data.fertProducts);
    const bedById={}; (data.beds||[]).forEach(b=>{ bedById[b.id]=b; });

    if(row.kind==="spray"){
      const app=row.app; if(!app || !app.fromMixId) return null;
      const mix=(data.sprayMixes||[]).find(m=>m.id===app.fromMixId); if(!mix) return null;
      const prodById={}; (data.sprayProducts||[]).forEach(p=>{ prodById[p.id]=p; });
      const items=(data.sprayMixItems||[]).filter(i=>i.mixId===mix.id).map(i=>({
        product:(prodById[i.productId]||{}).name||"", rate:i.rate, unit:i.unit||"L",
      }));
      if(!items.length) return null;
      const sprayIndex=indexFertProducts(data.sprayProducts);
      const area=(app.bedIds||[]).reduce((s,id)=>s+fertBedArea(bedById[id], null), 0) || FERT_BED_M2;
      const res=fertRoundCost(items, sprayIndex, area);
      return { ...res, label:mix.name, kind:"spray" };
    }

    /* Find the library task this row came from. The id path covers tasks generated from a crop's
       schedule. The name path covers MANUAL tasks — the ones added straight from the week planner's
       ＋ Add task, which carry only a label and a bed (wkCollect gives them a synthetic planting and
       a `task` object with no id). On this farm every logged bed-prep job is one of those, so
       without the name fallback the badge would never appear on the exact case it exists for. */
    const byId = row.task && row.task.id ? ctTaskById(data, row.task.id) : null;
    const label = String((row.task && row.task.name) || "").trim().toLowerCase();
    const byName = byId ? null : (data.tasks||[]).find(t =>
      String(t.name||"").trim().toLowerCase()===label && t.fertProgramId);
    const task = byId || byName;
    const progId=task && task.fertProgramId;
    if(!progId) return null;
    const prog=(data.fertPrograms||[]).find(p=>p.id===progId); if(!prog) return null;

    const p=row.p; const bedId=p && p.bedIds && p.bedIds[0]; if(!bedId) return null;
    const bed=bedById[bedId]; if(!bed) return null;
    const block=(data.blocks||[]).find(b=>String(b.name).trim()===String(bed.block||"").trim());
    if(!block && prog.kind!=="Fertigation") return null;

    /* Which round this job is. For a task tied to a planting it's that planting's position in the
       bed. For a manual task there is no planting, so it's however many plantings that bed has
       already had by the task's due date — a bed-prep job before the bed's third crop is round 3.
       Falls back to the first round when the date is unknown, rather than guessing further. */
    const plants=plantingsForBed(data.plantings, bedId);
    let idx=plants.findIndex(x=>x.id===(p.id||""));
    if(idx<0){
      const dueISO = row.due instanceof Date ? wkISO(row.due) : (row.t && row.t.due) || "";
      idx = dueISO ? plants.filter(x=>String(x.sow||x.tp||"")<=dueISO).length : 0;
      if(idx>0) idx--;                 // the planting this prep is FOR is the one it precedes
    }
    const rounds=(data.fertRounds||[]).filter(r=>r.programId===prog.id);
    const round=roundForPlantingIndex(rounds, idx<0?0:idx);
    if(!round) return null;                        // past the last round: nothing to do or cost

    const items=(data.fertItems||[]).filter(i=>i.programId===prog.id && i.roundId===round.id &&
      (prog.kind==="Fertigation" ? true
        : (i.blockId ? i.blockId===block.id : i.blockLabel===block.name)));
    if(!items.length) return null;
    const res=fertRoundCost(items, productIndex, fertBedArea(bed, p.bm));
    return { ...res, label:`${prog.name} · ${round.name}`, kind:"fert",
             programId:prog.id, roundId:round.id, roundName:round.name, programName:prog.name };
  }

  function parseFertProducts(recs){
    const F=CFG.f;
    return (recs||[]).map(r=>({
      id:r.id, name:r.fields[F.fpd_name]||"", unit:r.fields[F.fpd_unit]||"kg",
      packSize:num(r.fields[F.fpd_packSize]), packPrice:num(r.fields[F.fpd_packPrice]),
      supplier:r.fields[F.fpd_supplier]||"", active:r.fields[F.fpd_active]!==false,
      notes:r.fields[F.fpd_notes]||"", order:num(r.fields[F.fpd_order]),
    })).sort((a,b)=>((a.order??1e9)-(b.order??1e9))||a.name.localeCompare(b.name));
  }

  /* Every product the programs or the log use that will NOT contribute to a total, and why.

     "Has no price" is not the only way to fail to price: a product sold by the kilo cannot price a
     rate given in litres, and that row is just as absent from the total. Both reasons are reported
     here so the page's warning band and its "N products not priced" footnote can never disagree —
     an earlier version counted only missing prices and quietly understated the problem by three.

     `reason` is one of:
       "no_price"      — no catalogue row at all, or a row with no pack price. Needs a price.
       "no_pack_size"  — a price is entered but the pack size is blank, so there is nothing to
                         divide by. Called out separately because "no price" would read as wrong to
                         someone looking at a price they just typed in.
       "unit_mismatch" — priced, but in a unit the rate can't be converted to. Needs the unit fixed
                         on one side or the other.
     Three reasons, three different fixes, so they are never lumped together. */
  function fertUnpricedProducts(data){
    const have=indexFertProducts(data.fertProducts);
    const seen=new Map();
    const note=(name, unit, where)=>{
      const k=fertNameKey(name); if(!k) return;
      const prod=have[k];
      const priced=prod && fertCostPerUnit(prod)!=null;
      const base=FERT_UNIT_BASE[unit] ? FERT_UNIT_BASE[unit][0] : null;
      const mismatch = priced && prod.unit && base && prod.unit!==base;
      if(priced && !mismatch) return;
      // A price with no pack size is a different (and more surprising) problem from no price.
      const noSize = !!prod && prod.packPrice!=null && (prod.packSize==null || prod.packSize<=0);
      const e=seen.get(k) || {name:String(name).trim(), inCatalog:!!prod,
                              reason: mismatch?"unit_mismatch":(noSize?"no_pack_size":"no_price"),
                              rateUnit:base||unit||null, pricedUnit:prod?prod.unit:null,
                              where:new Set()};
      // A product used in two units is a unit problem even if one of the uses was fine.
      if(mismatch) e.reason="unit_mismatch";
      e.where.add(where); seen.set(k,e);
    };
    (data.fertItems||[]).forEach(i=>note(i.product, i.unit, "program"));
    fertAppsOf(data).forEach(a=>(a.items||[]).forEach(i=>note(i.product, i.unit||"kg", "log")));
    return [...seen.values()].map(e=>({...e, where:[...e.where]}))
      .sort((a,b)=>a.name.localeCompare(b.name));
  }

  function parseTasks(taskRecords){
    const F=CFG.f;
    return taskRecords.map(t => ({
      id:t.id,
      name:t.fields[F.tk_name] || "",
      category:t.fields[F.tk_need] || "",   // Need replaced Category 2026-11-07
      desc:t.fields[F.tk_desc] || "",
      anchor:t.fields[F.tk_anchor] || "",
      offset:num(t.fields[F.tk_offset]),
      repeat:num(t.fields[F.tk_repeat]),
      until:t.fields[F.tk_until] || "",
      duration:num(t.fields[F.tk_duration]),
      fwTag:"",
      need:t.fields[F.tk_need] || "",
      walk:!!t.fields[F.tk_walk],
      walkLabel:t.fields[F.tk_walkLabel] || "",
      fertProgramId:(t.fields[F.tk_fertProgram]||[])[0] || null,
    })).sort((a,b)=>a.name.localeCompare(b.name));
  }

  // Variety mix → clean list. Only meaningful with 2+ named entries; anything less is a plain
  // single-variety planting. pct is a share of the planting (0-100) or null; bedIds a subset of
  // the planting's own beds, or [] for "spread across all of them".
  function parseVarietyMix(raw){
    let a=raw;
    if(typeof a==="string"){ try{ a=JSON.parse(a); }catch(e){ a=null; } }
    if(!Array.isArray(a)) return [];
    const out=a.map(v=>({
      name:String((v&&v.name)||"").trim(),
      pct:(v&&v.pct!=null&&v.pct!=="")?+v.pct:null,
      bedIds:Array.isArray(v&&v.bedIds)?v.bedIds.filter(Boolean):[],
    })).filter(v=>v.name);
    return out.length>=2 ? out : [];
  }
  // What a planting shows where its variety goes: "3 varieties" for a mix, else the variety text.
  function varietyLabel(mix, text){ return mix && mix.length>=2 ? `${mix.length} varieties` : (text||""); }

  function parsePlantings(plantingRecords, cropsMap){
    const F=CFG.f;
    return plantingRecords.map(p=>({
      id:p.id,
      cropId:(p.fields[F.pl_crop]||[])[0],
      crop: cropsMap[(p.fields[F.pl_crop]||[])[0]] || "—",
      varietyMix:parseVarietyMix(p.fields[F.pl_varMix]),
      varietyNames:p.fields[F.pl_var]||"",
      variety:varietyLabel(parseVarietyMix(p.fields[F.pl_varMix]), p.fields[F.pl_var]), status:p.fields[F.pl_status]||"", notes:p.fields[F.pl_notes]||"",
      sow:p.fields[F.pl_sow], tp:p.fields[F.pl_tp],
      h1:p.fields[F.pl_h1], h2:p.fields[F.pl_h2],
      sowStart:num(p.fields[F.pl_sowStart]), tpStart:num(p.fields[F.pl_tpStart]),
      sowAssignee:p.fields[F.pl_sowAssignee]||"", tpAssignee:p.fields[F.pl_tpAssignee]||"",
      h1Assignee:p.fields[F.pl_h1Assignee]||"", h2Assignee:p.fields[F.pl_h2Assignee]||"",
      sowDuration:num(p.fields[F.pl_sowDuration]), tpDuration:num(p.fields[F.pl_tpDuration]),
      sowTtId:p.fields[F.pl_sowTtId]||"", tpTtId:p.fields[F.pl_tpTtId]||"",
      sowGcalId:p.fields[F.pl_sowGcalId]||"", tpGcalId:p.fields[F.pl_tpGcalId]||"",
      sowOpsId:p.fields[F.pl_sowOpsId]||"", tpOpsId:p.fields[F.pl_tpOpsId]||"",
      group:p.fields[F.pl_group]||"", bm:num(p.fields[F.pl_bm]),
      bedIds:(p.fields[F.pl_bed]||[]).slice(),
      seedRef:p.fields[F.pl_seedRef]||"", traysSown:num(p.fields[F.pl_traysSown]),
      sowActual:p.fields[F.pl_sowActual]||"", tpActual:p.fields[F.pl_tpActual]||"",
      h1Actual:p.fields[F.pl_h1Actual]||"", h2Actual:p.fields[F.pl_h2Actual]||"",
      parked:!!p.fields[F.pl_parked],
      failed:!!p.fields[F.pl_failed], failureDate:p.fields[F.pl_failureDate]||"",
      skipped:!!p.fields[F.pl_skipped], skippedDate:p.fields[F.pl_skippedDate]||"",
      ...readDefaultFields(p.fields, "pl", PLANTING_DEFAULT_KEYS),
    }));
  }

  // Tarpings. `plantingId` is nullable by design — a tarp either terminates a specific crop or
  // stands alone on a bed, and both render identically. `bm` null means "the whole bed".
  function parseTarpings(tarpRecords){
    const F=CFG.f;
    return tarpRecords.map(t=>({
      id:t.id,
      bedId:(t.fields[F.tr_bed]||[])[0] || null,
      plantingId:(t.fields[F.tr_planting]||[])[0] || null,
      start:t.fields[F.tr_start]||"", end:t.fields[F.tr_end]||"",
      bm:num(t.fields[F.tr_bm]),
      status:t.fields[F.tr_status]||"Planned",
      laidActual:t.fields[F.tr_laidActual]||"", pulledActual:t.fields[F.tr_pulledActual]||"",
      notes:t.fields[F.tr_notes]||"",
      // per-job scheduling + sync state; keys match TARP_STEPS' assignee/startMin/ttId/gcalId
      layAssignee:t.fields[F.tr_layAssignee]||"", pullAssignee:t.fields[F.tr_pullAssignee]||"",
      layStart:num(t.fields[F.tr_layStart]), pullStart:num(t.fields[F.tr_pullStart]),
      layMin:num(t.fields[F.tr_layMin]), pullMin:num(t.fields[F.tr_pullMin]),
      layTtId:t.fields[F.tr_layTtId]||"", pullTtId:t.fields[F.tr_pullTtId]||"",
      layGcalId:t.fields[F.tr_layGcalId]||"", pullGcalId:t.fields[F.tr_pullGcalId]||"",
      layOpsId:t.fields[F.tr_layOpsId]||"", pullOpsId:t.fields[F.tr_pullOpsId]||"",
    }));
  }

  // Bed zones. `bedId` null is meaningful, not missing data — a zone with no bed is a DEMAND row
  // ("60 m of solanaceous in spring, somewhere") that hasn't been placed yet, and renders in the
  // Crop Map's Unassigned sidebar rather than on a bed track. `cropId` null means the zone is
  // still type-level; set, it has been refined to one crop but stays a zone, not a planting.
  function parseBedZones(zoneRecords){
    const F=CFG.f;
    return zoneRecords.map(z=>({
      id:z.id,
      name:z.fields[F.zn_name]||"",
      bedId:(z.fields[F.zn_beds]||[])[0] || null,
      type:z.fields[F.zn_type]||"",
      cropId:(z.fields[F.zn_crop]||[])[0] || null,
      start:z.fields[F.zn_start]||"", end:z.fields[F.zn_end]||"",
      m:num(z.fields[F.zn_m]),
      parkedIds:(z.fields[F.zn_parked]||[]).slice(),
      notes:z.fields[F.zn_notes]||"",
    }));
  }

  // Farm Map overlay features — irrigation lines and point markers. `points` is always an array of
  // {x,y} pairs in the same world-metres space as bed/block frames: one pair for a point marker,
  // two-or-more for a line, so mapFeatureLength() below can sum real segment distances directly.
  function parseMapFeatures(recs){
    const F=CFG.f;
    return recs.map(r=>({
      id:r.id,
      name:r.fields[F.mf_name]||"",
      kind:r.fields[F.mf_kind]||"",
      shape:r.fields[F.mf_shape]||"point",
      points:Array.isArray(r.fields[F.mf_points]) ? r.fields[F.mf_points] : [],
      label:r.fields[F.mf_label]||"",
      detail:r.fields[F.mf_detail]||"",
      colour:r.fields[F.mf_colour]||"",
      order:num(r.fields[F.mf_order]),
      notes:r.fields[F.mf_notes]||"",
    }));
  }
  // Real length of a line feature, in the same metres its points are already in.
  function mapFeatureLength(f){
    const pts=f&&f.points||[];
    let d=0;
    for(let i=1;i<pts.length;i++) d+=Math.hypot(pts[i].x-pts[i-1].x, pts[i].y-pts[i-1].y);
    return d;
  }

  // Does this planting count against this zone's reservation? A zone refined to a crop only claims
  // that crop; an unrefined one claims its whole type. Callers have already matched bed and window.
  function zoneMatchesPlanting(zone, planting, cropType){
    if(!zone) return false;
    if(zone.cropId) return planting.cropId === zone.cropId;
    return !!zone.type && cropType === zone.type;
  }

  // NET DRAWDOWN — the rule that lets the coarse and fine layers coexist without double-counting.
  //
  // A zone is a budget, not an occupant. Plantings that match it draw the budget down, so a 30 m
  // greens zone holding 12 m of lettuce is only still reserving 18 m. Fill it in completely and it
  // stops consuming anything at all, which is exactly the behaviour you want as a loose plan turns
  // into a real one.
  //
  // `plantings` should already be filtered to this zone's bed and overlapping its window; parked
  // plantings must be excluded by the caller (they're represented by the zone itself now).
  function zoneRemaining(zone, plantings, cropTypeOf){
    if(zone.m==null) return null;                      // no budget stated ⇒ nothing to draw down
    let claimed=0;
    (plantings||[]).forEach(p=>{
      if(!zoneMatchesPlanting(zone, p, cropTypeOf(p))) return;
      if(p.bm!=null) claimed += p.bm;
    });
    return Math.max(0, zone.m - claimed);
  }

  // Tarp lifecycle, deliberately shaped like apLifecycle so the weekly planner can treat a tarp's
  // two jobs as milestones: laying it puts the tarp On, pulling it marks it Removed.
  const TARP_STATUS_ORDER=["Planned","On","Removed"];
  function tarpRank(s){ const i=TARP_STATUS_ORDER.indexOf(s); return i<0?0:i; }
  // Each step carries the full set of keys for its own job — app-side property names (assignee,
  // startMin, ttId, gcalId) and the matching CFG.f keys (fAssignee, fStart, fTt, fGcal). Consumers
  // look everything up through the step, so no caller has to branch on lay-vs-pull.
  const TARP_STEPS=[
    {step:"lay",  label:"Lay tarp",  stage:"On",      df:"start", actual:"laidActual",
     assignee:"layAssignee",  startMin:"layStart",  ttId:"layTtId",  gcalId:"layGcalId",
     opsId:"layOpsId", minutes:"layMin", fMin:"tr_layMin",
     fAssignee:"tr_layAssignee",  fStart:"tr_layStart",  fTt:"tr_layTtId",  fGcal:"tr_layGcalId",
     fOps:"tr_layOpsId"},
    {step:"pull", label:"Pull tarp", stage:"Removed", df:"end",   actual:"pulledActual",
     assignee:"pullAssignee", startMin:"pullStart", ttId:"pullTtId", gcalId:"pullGcalId",
     opsId:"pullOpsId", minutes:"pullMin", fMin:"tr_pullMin",
     fAssignee:"tr_pullAssignee", fStart:"tr_pullStart", fTt:"tr_pullTtId", fGcal:"tr_pullGcalId",
     fOps:"tr_pullOpsId"},
  ];
  function tarpStep(step){ return TARP_STEPS.find(s=>s.step===step) || null; }

  // Tarp analogue of buildMilestonePatch — same linear-stepper contract (tick advances to that
  // stage and stamps the actual date if blank; unticking the frontier steps back one and clears
  // the stamp; already-past-it is a locked no-op). Returns app-side keys, not Airtable names.
  function buildTarpPatch(tarp, step, todayISO){
    const i=TARP_STEPS.findIndex(s=>s.step===step);
    if(i<0) return null;
    const cur=tarpRank(tarp.status), sr=tarpRank(TARP_STEPS[i].stage);
    const actualKey=TARP_STEPS[i].actual;
    if(cur<sr){
      const patch={status:TARP_STEPS[i].stage};
      patch[actualKey]=todayISO;
      return patch;
    }
    if(cur===sr){
      const patch={status: i===0?"Planned":TARP_STEPS[i-1].stage};
      patch[actualKey]=null;
      return patch;
    }
    return null; // already past this step — locked
  }

  /* ---------- Spray log ---------- */
  // The five spray tables are parsed here (like Tarpings/Bed Issues) so any Node-side reader —
  // e.g. the one-off migration script — builds the same shapes the browser app does. Items are
  // returned flat; the caller (loadAll / the script) nests them onto their parent by id.
  function parseSprayProducts(recs){
    const F=CFG.f;
    return recs.map(r=>({
      id:r.id,
      name:r.fields[F.spp_name]||"",
      category:r.fields[F.spp_cat]||"",
      unit:r.fields[F.spp_unit]||"",
      defaultRate:num(r.fields[F.spp_rate]),
      basis:r.fields[F.spp_basis]||"",
      whp:num(r.fields[F.spp_whp]),
      organic:r.fields[F.spp_organic]||"",
      active:r.fields[F.spp_active]!==false,   // default-on: only an explicit false retires it
      notes:r.fields[F.spp_notes]||"",
      packSize:num(r.fields[F.spp_packSize]),
      packPrice:num(r.fields[F.spp_packPrice]),
      supplier:r.fields[F.spp_supplier]||"",
    })).sort((a,b)=>a.name.localeCompare(b.name));
  }

  function parseSprayMixes(recs){
    const F=CFG.f;
    return recs.map(r=>({
      id:r.id,
      name:r.fields[F.smx_name]||"",
      target:r.fields[F.smx_target]||"",
      water:num(r.fields[F.smx_water]),
      waterBasis:r.fields[F.smx_waterBasis]||"",
      method:r.fields[F.smx_method]||"",
      whp:num(r.fields[F.smx_whp]),
      favourite:!!r.fields[F.smx_fav],
      active:r.fields[F.smx_active]!==false,
      items:[],
    }));
  }

  function parseSprayMixItems(recs){
    const F=CFG.f;
    return recs.map(r=>({
      id:r.id,
      mixId:(r.fields[F.smi_mix]||[])[0]||null,
      productId:(r.fields[F.smi_product]||[])[0]||null,
      rate:num(r.fields[F.smi_rate]),
      unit:r.fields[F.smi_unit]||"",
      order:num(r.fields[F.smi_order]),
    }));
  }

  function parseSprayApplications(recs){
    const F=CFG.f;
    return recs.map(r=>({
      id:r.id,
      name:r.fields[F.sap_name]||"",
      date:r.fields[F.sap_date]||"",
      sprayedBy:r.fields[F.sap_by]||"",
      bedIds:(r.fields[F.sap_beds]||[]).slice(),
      cropIds:(r.fields[F.sap_crops]||[]).slice(),
      locationNote:r.fields[F.sap_locNote]||"",
      fromMixId:(r.fields[F.sap_fromMix]||[])[0]||null,
      method:r.fields[F.sap_method]||"",
      amount:num(r.fields[F.sap_amount]),
      amountUnit:r.fields[F.sap_amountUnit]||"",
      reason:r.fields[F.sap_reason]||"",
      whp:num(r.fields[F.sap_whp]),
      photos:(r.fields[F.sap_photos]||[]).slice(),
      notes:r.fields[F.sap_notes]||"",
      legacyRef:r.fields[F.sap_legacy]||"",
      opsId:r.fields[F.sap_opsid]||"",
      status:r.fields[F.sap_status]||"Logged",   // blank ⇒ Logged, so legacy rows need no backfill
      followUpOfId:(r.fields[F.sap_followUp]||[])[0]||null,
      sprayer:r.fields[F.sap_sprayer]||"",
      tanks:num(r.fields[F.sap_tanks]),
      zoneIds:(r.fields[F.sap_zones]||[]).slice(),
      valveIds:(r.fields[F.sap_valves]||[]).slice(),
      runMin:num(r.fields[F.sap_runMin]),
      mixVolL:num(r.fields[F.sap_mixVol]),
      plantingId:(r.fields[F.sap_planting]||[])[0]||null,
      planId:(r.fields[F.sap_plan]||[])[0]||null,
      planOffset:num(r.fields[F.sap_planOffset]),
      durationMin:num(r.fields[F.sap_duration]),
      startMin:num(r.fields[F.sap_start]),
      items:[],
    }));
  }

  function parseSprayApplicationItems(recs){
    const F=CFG.f;
    return recs.map(r=>({
      id:r.id,
      applicationId:(r.fields[F.sai_app]||[])[0]||null,
      productId:(r.fields[F.sai_product]||[])[0]||null,
      rate:num(r.fields[F.sai_rate]),
      unit:r.fields[F.sai_unit]||"",
      amountUsed:num(r.fields[F.sai_amountUsed]),
      order:num(r.fields[F.sai_order]),
    }));
  }

  // Nest flat item rows onto their parent (mix or application) by id, sorted by Order then id so
  // the shed list and record detail render ingredients in a stable, editable order.
  function attachSprayItems(parents, items, parentKey){
    const byParent={};
    (items||[]).forEach(it=>{ const p=it[parentKey]; if(p) (byParent[p] ||= []).push(it); });
    parents.forEach(p=>{
      p.items=(byParent[p.id]||[]).slice().sort((a,b)=>((a.order??1e9)-(b.order??1e9))||String(a.id).localeCompare(b.id));
    });
    return parents;
  }

  // An application's / mix's withholding period is the longest WHP of the products it contains.
  // `productsById` maps product id -> parsed product (with a `whp`). Returns 0 when nothing is
  // known, so a nutrient-only mix never raises a false harvest flag.
  function mixWhp(items, productsById){
    let max=0;
    (items||[]).forEach(it=>{
      const p=productsById&&productsById[it.productId];
      const w=p&&p.whp!=null?p.whp:0;
      if(w>max) max=w;
    });
    return max;
  }

  // The date a bed sprayed on `dateISO` with `whp` days becomes safe to harvest again. WHP 0 ⇒ the
  // application date itself (never flags, since applications are dated on/before today).
  function safeAfterISO(dateISO, whp){
    if(!dateISO) return "";
    return wkISO(wkAddDays(wkParse(dateISO), whp||0));
  }

  // The application currently keeping `bedId` inside a withholding period on `onISO` (today by
  // default), or null. When several overlap, returns the one with the latest safe-after date (the
  // binding one). ISO date strings compare correctly with <, so no Date objects are needed here.
  function bedWhpActive(applications, bedId, onISO){
    onISO = onISO || wkISO(new Date());
    let best=null;
    (applications||[]).forEach(a=>{
      if(!a.date || !(a.bedIds||[]).includes(bedId)) return;
      if(a.status==="Planned") return;           // an overdue planned spray hasn't gone on yet
      const whp = a.whp!=null ? a.whp : 0;
      if(!whp) return;
      const safe = safeAfterISO(a.date, whp);
      if(a.date <= onISO && onISO < safe && (!best || safe > best.safeAfter)){
        best={application:a, safeAfter:safe, whp};
      }
    });
    return best;
  }

  /* ---------- Spray & fert log (2026-11 redesign) ---------- */

  // The farm's sprayers. Electric backpack is the everyday one; the manual backpacks and the
  // tractor sprayer get used less. Overridden by farm_settings."Sprayers" once that's set.
  const SPRAYERS_DEFAULT = [
    {name:"Electric", litres:18, default:true}, {name:"Manual", litres:15}, {name:"Tractor", litres:60},
  ];

  // The sprayers the log offers, from the farm settings row ([{name, litres, default}]), falling
  // back to SPRAYERS_DEFAULT. Exactly one comes back flagged default (the first, if none is).
  function sprayersFrom(farmSettings){
    const raw = farmSettings && farmSettings[CFG.f.fs_sprayers];
    let list = Array.isArray(raw)
      ? raw.filter(s=>s && s.name && +s.litres>0).map(s=>({name:String(s.name), litres:+s.litres, default:!!s.default}))
      : [];
    if(!list.length) list = SPRAYERS_DEFAULT.map(s=>Object.assign({}, s));
    const d = list.findIndex(s=>s.default);
    list.forEach((s,i)=>{ s.default = i===(d<0 ? 0 : d); });
    return list;
  }

  // Litres put out: tank fills × the sprayer's tank size, to 0.1 L. Tanks may be halves.
  function tanksToLitres(tanks, litres){
    const t=+tanks, l=+litres;
    if(!(t>0) || !(l>0)) return null;
    return Math.round(t*l*10)/10;
  }

  // Every irrigation valve and the beds it waters, for logging fertigation by valve. Same split as
  // irrigPlan: overhead per zone (per block when the block has no zone), drip per block. Ids are
  // stable: an irrigation_zones id, or "drip:<block id>" / "overhead:<block id>".
  function valvesList(beds, blocks, settings, zones){
    const by={};
    (beds||[]).forEach(bed=>{
      const sys=irrigSystemsFor(bed, blocks, settings, zones);
      const bName=(sys.block && sys.block.name) || bed.block || "—";
      const bId=(sys.block && sys.block.id) || bName;
      const add=(id, name, method, zoneId)=>{
        (by[id] || (by[id]={id, name, method, zoneId, block:bName, bedIds:[]})).bedIds.push(bed.id);
      };
      if(sys.drip) add("drip:"+bId, bName+" · drip", "drip", null);
      if(sys.overhead){
        if(sys.zone) add(sys.zone.id, sys.zone.name, "overhead", sys.zone.id);
        else add("overhead:"+bId, bName+" · overhead", "overhead", null);
      }
    });
    return Object.values(by).sort((a,b)=>a.name.localeCompare(b.name, undefined, {numeric:true}));
  }

  // Union of the beds behind a set of valves (valvesList entries) or spray zones, in first-seen order.
  function bedsForValves(valves, ids){
    const want=new Set(ids||[]), out=[], seen=new Set();
    (valves||[]).forEach(v=>{ if(want.has(v.id)) v.bedIds.forEach(b=>{ if(!seen.has(b)){ seen.add(b); out.push(b); } }); });
    return out;
  }
  function bedsForZones(zones, ids){ return bedsForValves(zones, ids); }

  function parseSprayZones(recs){
    const F=CFG.f;
    return (recs||[]).map(r=>({
      id:r.id,
      name:r.fields[F.sz_name]||"",
      bedIds:(r.fields[F.sz_beds]||[]).slice(),
      colour:r.fields[F.sz_colour]||"",
      notes:r.fields[F.sz_notes]||"",
      order:num(r.fields[F.sz_order]),
      archived:!!r.fields[F.sz_archived],
    })).sort((a,b)=>((a.order??1e9)-(b.order??1e9)) || a.name.localeCompare(b.name, undefined, {numeric:true}));
  }

  function parseCropPlans(recs){
    const F=CFG.f;
    return (recs||[]).map(r=>({
      id:r.id,
      name:r.fields[F.cp_name]||"",
      plantingId:(r.fields[F.cp_planting]||[])[0]||null,
      source:r.fields[F.cp_source]||"",
      anchor:r.fields[F.cp_anchor]==="sow" ? "sow" : "transplant",
      created:r.fields[F.cp_created]||"",
    }));
  }

  // The date a planned step is due. A step from a crop plan counts from its planting (transplant,
  // or sow when the plan is anchored on sowing or the crop is direct-sown), so moving the planting
  // moves the step. Anything else — or a planting with no date yet — keeps its stored date.
  function planStepDate(app, plantingsById, plansById){
    if(!app) return "";
    if(app.planId && app.planOffset!=null && app.plantingId){
      const p=plantingsById && plantingsById[app.plantingId];
      const plan=plansById && plansById[app.planId];
      const anchor = !p ? null : (plan && plan.anchor==="sow") ? (p.sow||p.tp) : (p.tp||p.sow);
      if(anchor) return wkISO(wkAddDays(wkParse(anchor), app.planOffset));
    }
    return app.date||"";
  }

  // Planned sprays, soonest first, each with its effective due date and an overdue flag. Undated
  // ones sort last. `ctx` = {plantingsById, plansById} for plan steps.
  function comingUp(apps, todayISO, ctx){
    ctx=ctx||{};
    return (apps||[]).filter(a=>a.status==="Planned").map(a=>{
      const due=planStepDate(a, ctx.plantingsById, ctx.plansById);
      return {app:a, due, overdue:!!due && due<todayISO};
    }).sort((x,y)=>String(x.due||"9999").localeCompare(String(y.due||"9999")));
  }

  // Bed-prep operations a fert log can close out: "Fertaliser Spread" (sic, as in the targets
  // table), "Fertiliser Spread", "Compost Spread".
  const isFertPrepOp = op => /^(fert\w*|compost)\s+spread$/i.test(String(op||"").trim());

  // What the fert log offers above the form for the week starting `weekISO`: planned fert steps
  // due by the week's end (overdue included), then bed-prep spreading passes not yet done. `bp` is
  // a bpPlanForWeek() result for the same week. Soonest first.
  function fertDueThisWeek(fertApps, bp, weekISO, ctx){
    ctx=ctx||{};
    const end=wkISO(wkAddDays(wkParse(weekISO), 6));
    const out=[];
    (fertApps||[]).filter(a=>a.status==="Planned").forEach(a=>{
      const due=planStepDate(a, ctx.plantingsById, ctx.plansById);
      if(due && due<=end) out.push({kind:"plan", app:a, due, bedIds:a.bedIds.slice(), overdue:due<weekISO});
    });
    ((bp && bp.passes)||[]).forEach(pass=>(pass.ops||[]).forEach(g=>{
      if(!isFertPrepOp(g.op) || !(g.beds||[]).length) return;
      const needBy=g.beds.map(b=>b.needBy).filter(Boolean).sort()[0]||null;
      const plantingIds=[...new Set(g.beds.map(b=>b.plantingId || (b.schedPlanting && b.schedPlanting.id)).filter(Boolean))];
      out.push({kind:"prep", op:g.op, bedIds:g.beds.map(b=>b.bedId), needBy, plantingIds});
    }));
    return out.sort((a,b)=>String(a.due||a.needBy||"9999").localeCompare(String(b.due||b.needBy||"9999")));
  }

  /* ---------- Bed placement suggestions ---------- */
  // Ranks candidate beds for a planting (not yet saved, or being re-homed) by how well each bed
  // fits its date window + size, whether the grower's own Bed Issues flag it for this crop/type
  // (reusing bedConflicts above rather than inventing a separate rotation-interval guess), whether
  // it keeps a succession group together, and whether the block prefers this crop's type.
  // Deliberately advisory only — same contract as bedConflicts/bedTarpedIn: a bed is only ever
  // excluded from the list for a hard physical reason (too small, already full), never a soft one.
  // Tunable starting point, not a farm-confirmed balance — adjustable live via the Crop Map's
  // "Auto-place" priorities panel (roseberry-planner.html), persisted to localStorage there.
  const SUGGEST_WEIGHTS = { fit:0.35, rotation:0.25, succession:0.10, weekCluster:0.15, blockPref:0.15 };

  // Ground-occupancy window for a planting — start = Sow date, matching planWindow()'s existing
  // convention, so this engine never disagrees with the app's own drag-fit / Bed Issue checks
  // about what "occupies the bed" means.
  function groundWindow(p){
    const s = p.sow || null;
    const e = p.h2 || p.h1 || s;
    return { s, e };
  }
  function isoWindowsOverlap(aS, aE, bS, bE){
    if(!bS && !bE) return false;                 // occupant has no dates ⇒ doesn't block
    if(!aS || !aE || !bS || !bE) return true;     // partial dates ⇒ assume a clash (safe default)
    return aS<=bE && bS<=aE;
  }
  function monthsBetweenISO(aISO,bISO){
    if(!aISO||!bISO) return null;
    return Math.abs(wkParse(bISO)-wkParse(aISO))/(1000*60*60*24*30.44);
  }
  function indexPlantingsByBed(data, excludePlantingId){
    const byBed={};
    (data.plantings||[]).forEach(p=>{
      if(p.id===excludePlantingId) return;
      // Parked and skipped plantings don't hold ground, so they mustn't make a bed look full.
      if(p.parked || p.skipped) return;
      const bedId=p.bedIds[0]; if(!bedId) return;
      (byBed[bedId] ||= []).push(p);
    });
    return byBed;
  }
  const clamp01 = x => Math.max(0, Math.min(1, x));
  const fmtM = x => (Math.round(x*10)/10).toString();
  // Same "unknown-size occupant fills the whole bed" convention as the app's own bedFreeInfo().
  function bedUsage(bed, overlapping){
    let used=0, unknownOccupant=false;
    overlapping.forEach(p=>{ if(p.bm!=null) used+=p.bm; else unknownOccupant=true; });
    const usedEff = unknownOccupant ? bed.len : used;
    return { used:usedEff, free: bed.len - usedEff };
  }
  function excludedCandidate(bed, geometryKnown, reason){
    return { bed, hardExclude:true, geometryKnown, score:0, factors:{}, reasons:[reason] };
  }

  function scoreBedCandidate(bed, input, byBed, data, weights = SUGGEST_WEIGHTS){
    const groundStart = input.sow || null;
    const groundEnd = input.h2 || input.h1 || groundStart;
    const occupants = byBed[bed.id] || [];
    const overlapping = occupants.filter(p=>{
      const w=groundWindow(p);
      return isoWindowsOverlap(groundStart, groundEnd, w.s, w.e);
    });
    const geometryKnown = bed.len != null;
    const needM = input.bm!=null ? input.bm : (geometryKnown ? bed.len : null); // unknown size ⇒ needs a whole free bed

    if(geometryKnown){
      const { free } = bedUsage(bed, overlapping);
      const need = needM!=null ? needM : bed.len;
      if(need > bed.len) return excludedCandidate(bed, geometryKnown, `Bed is only ${fmtM(bed.len)} m — this needs ${fmtM(need)} m.`);
      if(free < need - 0.001) return excludedCandidate(bed, geometryKnown, `Only ${fmtM(Math.max(0,free))} m free during that window (needs ${fmtM(need)} m).`);
    } else if(overlapping.length){
      return excludedCandidate(bed, geometryKnown, "Bed size unknown and it looks occupied during that window — can't verify it fits.");
    }

    // ---- fit / fragmentation ----
    let fit;
    if(geometryKnown){
      const { used, free } = bedUsage(bed, overlapping);
      const need = needM!=null ? needM : bed.len;
      const leftover = free - need;
      let s = clamp01(1 - leftover/bed.len);
      if(used===0 && need < 0.4*bed.len) s *= 0.85;   // fragmentation penalty: don't carve a sliver out of an empty long bed
      fit = { score:s, applicable:true, reason:`${fmtM(free)} m free, uses ${fmtM(need)} m, leaves ${fmtM(Math.max(0,leftover))} m.` };
    } else {
      fit = { score:0.5, applicable:true, reason:"No recorded bed size — appears free, but fit isn't verified." };
    }
    // Tarps don't hard-block (same advisory contract as bedTarpedIn) — just softens fit + flags it.
    const tarpHit = (data.tarps||[]).some(t=> t.bedId===bed.id && t.start && t.end && isoWindowsOverlap(groundStart, groundEnd, t.start, t.end));
    if(tarpHit) fit = { score: fit.score*0.5, applicable:true, reason: (fit.reason+" Bed is tarped during part of this window.").trim() };

    // ---- rotation: reuse the grower's own curated Bed Issues, not a guessed heuristic ----
    const cropType = (data.cropDefs[input.cropId]||{}).type || "";
    const conflicts = bedConflicts({ issues:data.bedIssues, bedId:bed.id, cropId:input.cropId, cropType, win:{s:groundStart,e:groundEnd} });
    let rotation;
    if(!conflicts.length){
      rotation = { score:1, applicable:true, reason:"No recorded bed issues for this crop." };
    } else {
      const avoid = conflicts.some(c=>c.severity==="Avoid");
      const label = conflicts.map(c=>(c.type||"Issue")+(c.notes?" — "+c.notes.split("\n")[0].trim():"")).join("; ");
      rotation = { score: avoid?0.05:0.45, applicable:true, reason:(avoid?"Avoid: ":"")+label };
    }

    // ---- succession continuity ----
    let succession;
    const siblings = input.group ? (data.plantings||[]).filter(p=> p.id!==input.excludePlantingId && p.group===input.group && p.bedIds[0]) : [];
    if(!siblings.length){
      succession = { score:1, applicable:false, reason:"" };
    } else {
      let best=0.2, reason="Different block from its succession siblings.";
      siblings.forEach(sib=>{
        const sibBed=(data.beds||[]).find(b=>b.id===sib.bedIds[0]); if(!sibBed) return;
        if(sibBed.id===bed.id){ if(best<1){ best=1; reason="Same bed as a succession sibling."; } }
        else if(sibBed.block===bed.block){
          let s,r;
          if(sibBed.order!=null && bed.order!=null){ s=Math.max(0.3, 0.85-0.1*Math.abs(sibBed.order-bed.order)); r="Close to its succession siblings."; }
          else { s=0.6; r="Same block as its succession siblings."; }
          if(s>best){ best=s; reason=r; }
        }
      });
      succession = { score:best, applicable:true, reason };
    }

    // ---- week clustering: pull same-week sowings toward each other spatially ----
    let weekCluster;
    const inputWeekKey = groundStart ? wkISO(wkMonday(wkParse(groundStart))) : null;
    if(!inputWeekKey){
      weekCluster = { score:1, applicable:false, reason:"" };
    } else {
      const sameWeek = (data.plantings||[]).filter(p=>
        p.id!==input.excludePlantingId && p.bedIds[0] && p.sow &&
        wkISO(wkMonday(wkParse(p.sow)))===inputWeekKey
      );
      if(!sameWeek.length){
        weekCluster = { score:1, applicable:false, reason:"" };
      } else {
        let best=0.2, reason="Different block from this week's other sowings.";
        sameWeek.forEach(sib=>{
          const sibBed=(data.beds||[]).find(b=>b.id===sib.bedIds[0]); if(!sibBed) return;
          if(sibBed.id===bed.id){ if(best<1){ best=1; reason="Same bed as another sowing this week."; } }
          else if(sibBed.block===bed.block){
            let s,r;
            if(sibBed.order!=null && bed.order!=null){ s=Math.max(0.3, 0.85-0.1*Math.abs(sibBed.order-bed.order)); r="Close to this week's other sowings."; }
            else { s=0.6; r="Same block as this week's other sowings."; }
            if(s>best){ best=s; reason=r; }
          }
        });
        weekCluster = { score:best, applicable:true, reason };
      }
    }

    // ---- block-type preference ----
    let blockPref;
    const block=(data.blocks||[]).find(b=>String(b.name).trim()===bed.block);
    if(!block || !block.preferredCropTypes || !block.preferredCropTypes.length || !cropType){
      blockPref = { score:1, applicable:false, reason:"" };
    } else {
      const match = block.preferredCropTypes.includes(cropType);
      blockPref = { score: match?1:0.4, applicable:true, reason: match ? `Block prefers ${cropType}.` : `Block doesn't list ${cropType} as preferred.` };
    }

    const factors = { fit, rotation, succession, weekCluster, blockPref };
    let wSum=0, sSum=0;
    Object.keys(factors).forEach(k=>{ const f=factors[k]; if(f.applicable){ wSum+=weights[k]; sSum+=weights[k]*f.score; } });
    const score = Math.round(100*(wSum>0 ? sSum/wSum : fit.score));

    const reasons = Object.keys(factors)
      .filter(k=>factors[k].applicable && factors[k].reason)
      .sort((a,b)=>factors[a].score-factors[b].score)
      .slice(0,2)
      .map(k=>factors[k].reason);
    if(!reasons.length) reasons.push(fit.reason);

    return { bed, hardExclude:false, geometryKnown, score, factors, reasons };
  }

  // input: { cropId, bm, sow, h1, h2, group, excludePlantingId }
  function suggestBedsForPlanting(data, input, opts={}){
    const weights = opts.weights || SUGGEST_WEIGHTS;
    const byBed = indexPlantingsByBed(data, input.excludePlantingId);
    const scored = (data.beds||[]).map(bed => scoreBedCandidate(bed, input, byBed, data, weights));
    const candidates = scored.filter(r=>!r.hardExclude)
      .sort((a,b)=> (b.geometryKnown - a.geometryKnown) || (b.score - a.score));
    return { candidates: candidates.slice(0, opts.limit ?? 8), excluded: scored.filter(r=>r.hardExclude), total: candidates.length };
  }

  // Batch draft/simulate for the Crop Map's Unassigned sidebar: proposes a bed for every
  // unassigned planting in one pass, earliest-sow-first, staging each pick onto a shallow clone
  // of data.plantings so later plantings' scoring (fit/capacity, weekCluster) sees earlier picks
  // from THIS run — without ever touching the live `data` object or writing to the backend.
  // The caller (roseberry-planner.html's bulk-apply flow) does the real writes.
  function suggestBedsForUnassigned(data, opts={}){
    const weights = opts.weights || SUGGEST_WEIGHTS;
    const perLimit = opts.limit ?? 6;
    const working = { ...data, plantings: (data.plantings||[]).map(p=>({...p, bedIds:p.bedIds.slice()})) };
    const targets = working.plantings
      .filter(p=>!p.bedIds.length)
      .sort((a,b)=> String(a.sow||"9999-99-99").localeCompare(String(b.sow||"9999-99-99")));

    const proposals=[], skipped=[];
    targets.forEach(p=>{
      const input = { cropId:p.cropId, bm:p.bm, sow:p.sow, h1:p.h1, h2:p.h2, group:p.group, excludePlantingId:p.id };
      const { candidates, excluded } = suggestBedsForPlanting(working, input, { limit:perLimit, weights });
      if(!candidates.length){
        skipped.push({ planting:p, reason: excluded[0] ? excluded[0].reasons[0] : "No beds available." });
        return;
      }
      const top = candidates[0];
      working.plantings.find(x=>x.id===p.id).bedIds = [top.bed.id];   // stage on the clone only
      proposals.push({ planting:p, bed:top.bed, score:top.score, reasons:top.reasons,
                        geometryKnown:top.geometryKnown, candidates });
    });
    return { proposals, skipped };
  }

  // Generic Airtable REST wrapper for Node-side use (the browser app keeps its own copy closed
  // over the mutable `PAT` global — see this file's header comment for why it isn't shared).
  // getPat: () => string, called fresh on every request.
  function createAirtableClient(getPat){
    async function atFetch(base, table, opts={}){
      let records=[], offset;
      do{
        const url = new URL(`https://api.airtable.com/v0/${base}/${table}`);
        url.searchParams.set("pageSize","100");
        if(offset) url.searchParams.set("offset",offset);
        const r = await fetch(url, {headers:{Authorization:`Bearer ${getPat()}`}});
        if(!r.ok){
          const t = await r.text().catch(()=> "");
          throw new Error(`${table.slice(0,6)}… ${r.status}: ${t.slice(0,120)}`);
        }
        const j = await r.json();
        records = records.concat(j.records);
        offset = j.offset;
      } while(offset);
      return records;
    }
    async function atPatch(base,table,id,fields){
      const r=await fetch(`https://api.airtable.com/v0/${base}/${table}/${id}`,{
        method:"PATCH",
        headers:{Authorization:`Bearer ${getPat()}`,"Content-Type":"application/json"},
        body:JSON.stringify({fields,typecast:true}),
      });
      if(!r.ok){const t=await r.text().catch(()=>"");throw new Error(`${r.status}: ${t.slice(0,160)}`);}
      return r.json();
    }
    async function atCreate(base,table,recordList){
      const created=[];
      for(let i=0;i<recordList.length;i+=10){
        const chunk=recordList.slice(i,i+10).map(fields=>({fields}));
        const r=await fetch(`https://api.airtable.com/v0/${base}/${table}`,{
          method:"POST",
          headers:{Authorization:`Bearer ${getPat()}`,"Content-Type":"application/json"},
          body:JSON.stringify({records:chunk,typecast:true}),
        });
        if(!r.ok){const t=await r.text().catch(()=>"");throw new Error(`${r.status}: ${t.slice(0,160)}`);}
        const j=await r.json(); created.push(...j.records);
      }
      return created;
    }
    async function atDelete(base,table,ids){
      for(let i=0;i<ids.length;i+=10){
        const chunk=ids.slice(i,i+10);
        const url=new URL(`https://api.airtable.com/v0/${base}/${table}`);
        chunk.forEach(id=>url.searchParams.append("records[]",id));
        const r=await fetch(url,{method:"DELETE",headers:{Authorization:`Bearer ${getPat()}`}});
        if(!r.ok){const t=await r.text().catch(()=>"");throw new Error(`${r.status}: ${t.slice(0,160)}`);}
      }
    }
    return {atFetch, atPatch, atCreate, atDelete};
  }

  /* =========================================================================
     Irrigation — parsers and the dripline inheritance
     =========================================================================
     The water-balance kernel itself (ET0, Kc, the soil bucket, run times) lands in the next
     section. What lives here is the plumbing underneath it: reading the three new tables, and
     answering "what dripline is on this bed, and what soil is under it" — a question with three
     possible answers and a defined order of precedence. */

  // Farm-wide fallbacks. These are the values used when irrigation_settings hasn't been touched,
  // and they match the DEFAULTs in the DDL so the two can't drift apart quietly.
  const IRRIG_DEFAULTS = {
    lat:-28.60, elev:150, anemHeight:2.0,
    soil:"Clay loam",
    // Two irrigation methods, two application-rate models. Drip wets a strip along the bed and its
    // rate is derived from emitter spacing and flow. Overhead (wobblers, impacts, micro-sprays)
    // wets the whole bed footprint at once, and the honest way to know that rate is a catch-can
    // test, not a spacing calculation -- wobbler output varies too much with nozzle, pressure and
    // riser height for a formula to be trustworthy. `precipRate` is that measured figure.
    method:"drip",
    emitSpacing:30, emitFlow:1.6, lines:2, wetWidth:null,
    // 8 mm/hr is a mid-range published figure for ag wobblers on a typical grid at typical
    // operating pressure -- a placeholder to keep the page usable before anyone has run a catch-can
    // test, not a number to trust. irrigSpecFor() flags a bed still sitting on this exact value.
    precipRate:8,
    percentile:75, overshoot:0.10,
    eff:0.90,        // drip: FAO-56's own typical distribution efficiency for well-maintained tape
    effOverhead:0.70, // overhead: lower because wind drift and evaporation take more before it lands
    pumpFlow:null, start:null,
  };

  function parseWeatherObs(records){
    const F=CFG.f;
    return records.map(r => ({
      id:r.id, date:r.fields[F.wx_date]||"", station:r.fields[F.wx_station]||"",
      tmax:num(r.fields[F.wx_tmax]), tmin:num(r.fields[F.wx_tmin]),
      rhMax:num(r.fields[F.wx_rhmax]), rhMin:num(r.fields[F.wx_rhmin]),
      rhMean:num(r.fields[F.wx_rhmean]),
      wind:num(r.fields[F.wx_wind]), gust:num(r.fields[F.wx_gust]),
      solarW:num(r.fields[F.wx_solarW]), solarMJ:num(r.fields[F.wx_solarMJ]),
      rain:num(r.fields[F.wx_rain]), et0:num(r.fields[F.wx_et0]),
      method:r.fields[F.wx_method]||"", points:num(r.fields[F.wx_points]),
      raw:r.fields[F.wx_raw]||null, created:r.fields[F.wx_created]||"",
    })).sort((a,b)=> String(a.date).localeCompare(String(b.date)));
  }

  // Index by ISO date for the day-by-day balance walk. Two stations on the same day would collide;
  // the last one wins, which is the right answer while there is only ever one station.
  function indexWeatherByDate(obs){
    const m={}; (obs||[]).forEach(o=>{ if(o.date) m[String(o.date).slice(0,10)]=o; });
    return m;
  }

  function parseIrrigationEvents(records){
    const F=CFG.f;
    const arr = v => Array.isArray(v) ? v : [];
    return records.map(r => ({
      id:r.id, date:String(r.fields[F.ie_date]||"").slice(0,10),
      block:r.fields[F.ie_block]||"", bedIds:arr(r.fields[F.ie_beds]).slice(),
      minutes:num(r.fields[F.ie_minutes]), mm:num(r.fields[F.ie_mm]),
      source:r.fields[F.ie_source]||"logged", by:r.fields[F.ie_by]||"",
      notes:r.fields[F.ie_notes]||"", created:r.fields[F.ie_created]||"",
    })).sort((a,b)=> a.date.localeCompare(b.date));
  }

  // The single 'farm' row. Missing table, missing row and missing column all collapse to the same
  // thing — the defaults above — so the page works before anyone has opened the settings card.
  function parseIrrigSettings(records){
    const F=CFG.f, D=IRRIG_DEFAULTS;
    const r=(records||[])[0];
    const f=r ? (r.fields||{}) : {};
    const pick=(key, dflt)=>{ const v=num(f[key]); return v==null ? dflt : v; };
    return {
      id:r ? r.id : "farm",
      lat:pick(F.is_lat, D.lat), elev:pick(F.is_elev, D.elev),
      anemHeight:pick(F.is_anemHeight, D.anemHeight),
      soil:f[F.is_soil]||D.soil,
      method:f[F.is_method]||D.method,
      // Which systems a bed has when nothing closer says. Before these two columns existed the
      // single method decided it, so that is the fallback.
      drip: triBool(f[F.is_drip])!=null ? f[F.is_drip] : String(f[F.is_method]||D.method).toLowerCase()!=="overhead",
      overhead: triBool(f[F.is_overhead])!=null ? f[F.is_overhead] : String(f[F.is_method]||"").toLowerCase()==="overhead",
      precipRate:pick(F.is_precip, D.precipRate),
      emitSpacing:pick(F.is_emitSpacing, D.emitSpacing),
      emitFlow:pick(F.is_emitFlow, D.emitFlow),
      lines:pick(F.is_lines, D.lines),
      wetWidth:pick(F.is_wetWidth, D.wetWidth),
      percentile:pick(F.is_percentile, D.percentile),
      overshoot:pick(F.is_overshoot, D.overshoot),
      eff:pick(F.is_eff, D.eff),
      effOverhead:pick(F.is_effOverhead, D.effOverhead),
      pumpFlow:pick(F.is_pumpFlow, D.pumpFlow),
      start:String(f[F.is_start]||"").slice(0,10) || null,
      notes:f[F.is_notes]||"",
    };
  }

  // Resolve a bed's block. Exact name first, then longest prefix — because the live data has a
  // Blocks table carrying DN and DS while every D bed is still labelled plain "D" (the same drift
  // fertSeasonForecast reports as orphanBeds). Without the prefix pass, an entire block of beds
  // would silently inherit farm defaults instead of its own valve's dripline, and the only symptom
  // would be a run time that is quietly wrong. Returns null when nothing matches, so callers can
  // surface the bed rather than pretend.
  function blockForBed(bed, blocks){
    return blockMatch(bed, blocks).block;
  }

  // The same resolution, with its working shown. `ambiguous` matters: label "D" prefix-matches both
  // DN and DS, and picking one of them is a coin toss that changes a run time. Sorting by name
  // keeps the choice stable across reloads (an unstable one would be far worse — the number would
  // change for no visible reason), but the flag is what lets the page say so out loud rather than
  // present a guess as a fact.
  function blockMatch(bed, blocks){
    const want=String((bed&&bed.block)||"").trim();
    if(!want) return { block:null, how:"none", ambiguous:false, candidates:[] };
    const list=blocks||[];
    const exact=list.find(b=>String(b.name||"").trim()===want);
    if(exact) return { block:exact, how:"exact", ambiguous:false, candidates:[exact] };
    const pre=list.filter(b=>String(b.name||"").trim().indexOf(want)===0)
                  .sort((a,b)=>String(a.name).localeCompare(String(b.name)));
    if(!pre.length) return { block:null, how:"none", ambiguous:false, candidates:[] };
    return { block:pre[0], how:"prefix", ambiguous:pre.length>1, candidates:pre };
  }

  // Available water capacity, mm of water per metre of soil depth. Ordinary FAO-56 midpoints —
  // the spread between soil types is far larger than the error within any one of them, so picking
  // roughly the right texture matters and picking exactly the right number does not.
  const SOIL_TYPES = {
    "Sand":60, "Loamy sand":80, "Sandy loam":110, "Loam":150,
    "Silt loam":170, "Clay loam":160, "Clay":150,
  };
  function soilAWC(name){
    const k=Object.keys(SOIL_TYPES).find(s=>s.toLowerCase()===String(name||"").trim().toLowerCase());
    return k ? SOIL_TYPES[k] : SOIL_TYPES["Clay loam"];
  }

  // What is actually lying on this bed, and where each number came from. `from` is carried through
  // to the UI on purpose: when a run time looks wrong, the first question is always which of the
  // three tiers supplied the figure, and answering it should not require opening Supabase.
  //
  // Method branches here because drip and overhead don't share a model, not just a number. Drip
  // wets a strip along the bed — application rate comes from emitter spacing and flow. Overhead
  // (wobblers, impacts, micro-sprays) wets the whole bed footprint at once, at a rate that varies
  // too much with nozzle, pressure and riser height to derive from spacing alone; the only honest
  // figure is a measured one (a catch-can test), so `precipRate` is taken as given rather than
  // calculated.
  // ---- Overhead zones. A zone is one solenoid's worth of heads. Its rate comes from the
  // hardware: total flow over the area it covers (heads × head flow ÷ width × length), or one
  // head's flow over its own riser × lateral rectangle when the area isn't entered. A catch-can
  // reading, when there is one, beats both — it's what actually landed.
  // Jang JP-series rollers (Johnny's comparison chart): code -> hole mm, depth mm, holes, uses.
  const JANG_ROLLERS = {
    "A-6": {holeMm:13.5, depthMm:6, holes:6, uses:"large sunflowers, common oats, chickling vetch"},
    "AA-6": {holeMm:12, depthMm:6, holes:6, uses:"small peas, large sunflowers, common oats"},
    "C-6": {holeMm:11, depthMm:5.5, holes:6, uses:"popcorn, large sunflowers, barley"},
    "C-12": {holeMm:11, depthMm:5.5, holes:12, uses:"popcorn, large sunflowers, barley"},
    "B-12": {holeMm:10, depthMm:7.5, holes:12, uses:"small soybeans, small nasturtiums, field peas"},
    "BL-12": {holeMm:10, depthMm:7.5, holes:12, uses:"granular or powdered fertiliser"},
    "G-6": {holeMm:9, depthMm:4.5, holes:6, uses:"pelleted fennel, pelleted parsnip, medium sunflowers, sweet peas, buckwheat, cowpeas, field peas"},
    "G-12": {holeMm:9, depthMm:4.5, holes:12, uses:"pelleted fennel, pelleted parsnip, medium sunflowers, sweet peas, buckwheat, cowpeas, field peas"},
    "R-12": {holeMm:9, depthMm:3.5, holes:12, uses:"euphorbia, medium sunflowers, barley, hulless oats, wheat"},
    "R-24": {holeMm:9, depthMm:3.5, holes:24, uses:"euphorbia, medium sunflowers, barley, hulless oats, wheat"},
    "Q-6": {holeMm:8, depthMm:3, holes:6, uses:"small melons, medium sunflowers, lovage"},
    "Q-12": {holeMm:8, depthMm:3, holes:12, uses:"small melons, medium sunflowers, lovage"},
    "LV-12": {holeMm:8, depthMm:5, holes:12, uses:"swiss chard, large-seeded beets"},
    "LV-24": {holeMm:8, depthMm:5, holes:24, uses:"swiss chard, large-seeded beets"},
    "LJ-6": {holeMm:7.5, depthMm:3.7, holes:6, uses:"small-seeded beets, okra, spinach, cilantro, small sunflowers, hairy vetch, pelleted carrots, pelleted lettuce, pelleted onion, swiss chard, basil"},
    "LJ-12": {holeMm:7.5, depthMm:3.7, holes:12, uses:"small-seeded beets, okra, spinach, cilantro, small sunflowers, hairy vetch, pelleted carrots, pelleted lettuce, pelleted onion, swiss chard, basil"},
    "LJ-24": {holeMm:7.5, depthMm:3.7, holes:24, uses:"small-seeded beets, okra, spinach, cilantro, small sunflowers, hairy vetch, pelleted carrots, pelleted lettuce, pelleted onion, swiss chard, basil"},
    "L-12": {holeMm:7, depthMm:2.5, holes:12, uses:"spinach, baby leaf spinach, cumin, agrostemma, centaurea, ryegrass, wheat, sudangrass"},
    "L-24": {holeMm:7, depthMm:2.5, holes:24, uses:"spinach, baby leaf spinach, cumin, agrostemma, centaurea, ryegrass, wheat, sudangrass"},
    "MJ-4": {holeMm:6, depthMm:3.5, holes:4, uses:"multiseed pelleted parsley, oilseed radish"},
    "MJ-6": {holeMm:6, depthMm:3.5, holes:6, uses:"multiseed pelleted parsley, oilseed radish"},
    "MJ-12": {holeMm:6, depthMm:3.5, holes:12, uses:"multiseed pelleted parsley, oilseed radish"},
    "MJ-24": {holeMm:6, depthMm:3.5, holes:24, uses:"multiseed pelleted parsley, oilseed radish"},
    "MM-12": {holeMm:6, depthMm:2.5, holes:12, uses:"cilantro (monogerm), bells of ireland, didiscus, sudangrass"},
    "MM-24": {holeMm:6, depthMm:2.5, holes:24, uses:"cilantro (monogerm), bells of ireland, didiscus, sudangrass"},
    "F-6": {holeMm:5, depthMm:2.5, holes:6, uses:"large radish, carrots (#12.5 pellet), sage, baby leaf kale, brassica mixes, tokyo bekana"},
    "F-12": {holeMm:5, depthMm:2.5, holes:12, uses:"large radish, carrots (#12.5 pellet), sage, baby leaf kale, brassica mixes, tokyo bekana"},
    "F-24": {holeMm:5, depthMm:2.5, holes:24, uses:"large radish, carrots (#12.5 pellet), sage, baby leaf kale, brassica mixes, tokyo bekana"},
    "M-6": {holeMm:5, depthMm:2, holes:6, uses:"endive, small daikon radish, anise, garlic chives, leaf fennel, millet"},
    "M-12": {holeMm:5, depthMm:2, holes:12, uses:"endive, small daikon radish, anise, garlic chives, leaf fennel, millet"},
    "X-4": {holeMm:4, depthMm:2, holes:4, uses:"brussels sprouts, cabbage, cauliflower, chicory, collards, kale, leeks, mache, onion, small radish, shallots, dill, nigella, phlox, dianthus, larkspur, mustards, clover, baby leaf brassicas"},
    "X-6": {holeMm:4, depthMm:2, holes:6, uses:"brussels sprouts, cabbage, cauliflower, chicory, collards, kale, leeks, mache, onion, small radish, shallots, dill, nigella, phlox, dianthus, larkspur, mustards, clover, baby leaf brassicas"},
    "X-12": {holeMm:4, depthMm:2, holes:12, uses:"brussels sprouts, cabbage, cauliflower, chicory, collards, kale, leeks, mache, onion, small radish, shallots, dill, nigella, phlox, dianthus, larkspur, mustards, clover, baby leaf brassicas"},
    "X-24": {holeMm:4, depthMm:2, holes:24, uses:"brussels sprouts, cabbage, cauliflower, chicory, collards, kale, leeks, mache, onion, small radish, shallots, dill, nigella, phlox, dianthus, larkspur, mustards, clover, baby leaf brassicas"},
    "Y-4": {holeMm:3.5, depthMm:1.5, holes:4, uses:"broccoli, brussels sprouts, cabbage, chicory, kale, kohlrabi, bunching onion, chives, parsley, ammi, bupleurum, rudbeckia, arugula, crimson clover, millet, baby leaf brassicas"},
    "Y-6": {holeMm:3.5, depthMm:1.5, holes:6, uses:"broccoli, brussels sprouts, cabbage, chicory, kale, kohlrabi, bunching onion, chives, parsley, ammi, bupleurum, rudbeckia, arugula, crimson clover, millet, baby leaf brassicas"},
    "Y-12": {holeMm:3.5, depthMm:1.5, holes:12, uses:"broccoli, brussels sprouts, cabbage, chicory, kale, kohlrabi, bunching onion, chives, parsley, ammi, bupleurum, rudbeckia, arugula, crimson clover, millet, baby leaf brassicas"},
    "Y-24": {holeMm:3.5, depthMm:1.5, holes:24, uses:"broccoli, brussels sprouts, cabbage, chicory, kale, kohlrabi, bunching onion, chives, parsley, ammi, bupleurum, rudbeckia, arugula, crimson clover, millet, baby leaf brassicas"},
    "YYJ-6": {holeMm:3, depthMm:1.7, holes:6, uses:"basil, columbine"},
    "YYJ-12": {holeMm:3, depthMm:1.7, holes:12, uses:"basil, columbine"},
    "YYJ-24": {holeMm:3, depthMm:1.7, holes:24, uses:"basil, columbine"},
    "YX-4": {holeMm:2.5, depthMm:1.5, holes:4, uses:"broccoli raab, pac choi, basil, root parsley, dianthus, matricaria, shiso, white clover"},
    "YX-6": {holeMm:2.5, depthMm:1.5, holes:6, uses:"broccoli raab, pac choi, basil, root parsley, dianthus, matricaria, shiso, white clover"},
    "YX-12": {holeMm:2.5, depthMm:1.5, holes:12, uses:"broccoli raab, pac choi, basil, root parsley, dianthus, matricaria, shiso, white clover"},
    "YX-24": {holeMm:2.5, depthMm:1.5, holes:24, uses:"broccoli raab, pac choi, basil, root parsley, dianthus, matricaria, shiso, white clover"},
    "YYX-12": {holeMm:2, depthMm:1.8, holes:12, uses:"wild arugula, claytonia, watercress, amaranth"},
    "YYX-24": {holeMm:2, depthMm:1.8, holes:24, uses:"wild arugula, claytonia, watercress, amaranth"},
  };
  // Sprocket tooth counts the JP-1 ships with (from the chain-cover chart).
  const JANG_SPROCKETS = [9,10,11,13,14];
  // Holes per turn for a roller name: the chart first, else the number after the dash ("X-24").
  function rollerHoles(name){
    const k=String(name||"").toUpperCase().replace(/\s+/g,"");
    if(JANG_ROLLERS[k]) return JANG_ROLLERS[k].holes;
    const m=/-(\d+)\s*$/.exec(k); return m ? +m[1] : null;
  }
  // Rollers whose chart "uses" mention this crop — first word match, plural-tolerant.
  function jangRollerSuggest(cropName){
    const words=String(cropName||"").toLowerCase().split(/[^a-z]+/).filter(w=>w.length>2)
      .map(w=>w.replace(/(es|s)$/,""));
    if(!words.length) return [];
    return Object.entries(JANG_ROLLERS).filter(([,r])=>words.some(w=>r.uses.includes(w))).map(([code,r])=>({code, ...r}));
  }

  // ---- Seeders. A seeder's name is what crops/plantings store in "Seeder type", so renaming one
  // is a rename everywhere it's used (the page does that). Rollers belong to one seeder.
  function parseSeeders(records){
    const F=CFG.f;
    return (records||[]).map(r=>{ const f=r.fields||{}; return {
      id:r.id, name:f[F.sd_name]||"Seeder", kind:f[F.sd_kind]||"", sprockets:!!f[F.sd_sprockets],
      wheel:num(f[F.sd_wheel]), notes:f[F.sd_notes]||"", active:f[F.sd_active]!==false, order:num(f[F.sd_order]),
    }; }).sort((a,b)=>(a.order??999)-(b.order??999) || a.name.localeCompare(b.name));
  }
  function parseSeederRollers(records){
    const F=CFG.f;
    return (records||[]).map(r=>{ const f=r.fields||{}; return {
      id:r.id, seederId:f[F.sr_seeder]||"", name:f[F.sr_name]||"", holes:num(f[F.sr_holes]),
      notes:f[F.sr_notes]||"", order:num(f[F.sr_order]),
    }; }).sort((a,b)=>(a.order??999)-(b.order??999) || a.name.localeCompare(b.name,undefined,{numeric:true}));
  }
  function parseSowingRecords(records){
    const F=CFG.f;
    return (records||[]).map(r=>{ const f=r.fields||{}; return {
      id:r.id, plantingId:f[F.so_planting]||"", date:String(f[F.so_date]||"").slice(0,10),
      seeder:f[F.so_seeder]||"", roller:f[F.so_roller]||"", front:num(f[F.so_front]), rear:num(f[F.so_rear]),
      brush:f[F.so_brush]||"", felt:f[F.so_felt]||"", lot:f[F.so_lot]||"", result:f[F.so_result]||"",
      bedIds:(f[F.so_beds]||[]).slice(), notes:f[F.so_notes]||"", created:f[F.so_created]||"",
    }; }).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  }
  // Seed spacing in the row, cm, for a geared seeder: one turn of the ground wheel moves the
  // seeder `wheel` cm and turns the roller front/rear of a turn, dropping `holes` seeds per roller
  // turn. Needs the wheel circumference entered on the seeder — null until then, never a guess.
  function seederSpacing(seeder, roller, front, rear){
    if(!seeder || !(seeder.wheel>0) || !roller || !(roller.holes>0)) return null;
    const ratio = seeder.sprockets ? ((front>0 && rear>0) ? front/rear : null) : 1;
    if(ratio==null) return null;
    return seeder.wheel / (ratio * roller.holes);
  }

  function parseIrrigZones(records){
    const F=CFG.f;
    return (records||[]).map(r=>{ const f=r.fields||{}; return {
      id:r.id, name:f[F.iz_name]||"Zone", block:(f[F.iz_block]||"").trim(),
      headModel:f[F.iz_head]||"", nozzle:f[F.iz_nozzle]||"", pressure:num(f[F.iz_pressure]),
      headFlow:num(f[F.iz_headFlow]), heads:num(f[F.iz_heads]), laterals:num(f[F.iz_laterals]),
      risers:num(f[F.iz_risers]), latSpacing:num(f[F.iz_latSpacing]), risSpacing:num(f[F.iz_risSpacing]),
      areaW:num(f[F.iz_areaW]), areaL:num(f[F.iz_areaL]), throwDia:num(f[F.iz_throw]),
      latPipe:num(f[F.iz_latPipe]), headerPipe:num(f[F.iz_headerPipe]), supply:f[F.iz_supply]||"",
      measured:num(f[F.iz_measured]), order:num(f[F.iz_order]), notes:f[F.iz_notes]||"",
    }; }).sort((a,b)=>(a.order??999)-(b.order??999) || String(a.name).localeCompare(String(b.name),undefined,{numeric:true}));
  }
  function zoneHeads(z){
    if(z.heads>0) return z.heads;
    if(z.laterals>0 && z.risers>0) return z.laterals*z.risers;
    return null;
  }
  function zonePrecip(z){
    if(!z) return {rate:null, how:null, flowLph:null, warnings:[]};
    const heads=zoneHeads(z);
    const flowLph = heads!=null && z.headFlow>0 ? heads*z.headFlow : null;
    const warnings=[];
    // Spacing past ~65% of the throw diameter leaves dry patches between heads; head-to-head
    // (spacing = radius) is the ideal. Flag rather than refuse.
    const radius = z.throwDia>0 ? z.throwDia/2 : null;
    if(radius && z.latSpacing>0.65*z.throwDia) warnings.push({code:"wide_laterals", spacing:z.latSpacing, throwDia:z.throwDia});
    if(radius && z.risSpacing>0.65*z.throwDia) warnings.push({code:"wide_risers", spacing:z.risSpacing, throwDia:z.throwDia});
    // 19 mm poly carries roughly 1.5 m/s at ~1500 L/hr; past that friction loss eats the pressure
    // the nozzle table assumes. Only a sanity check — it doesn't change the rate.
    if(z.latPipe>0 && z.headFlow>0 && z.risers>0){
      const d=z.latPipe/1000, area=Math.PI*d*d/4;
      const v=(z.risers*z.headFlow/1000/3600)/area;
      if(v>1.5) warnings.push({code:"lateral_velocity", mps:v, pipeMm:z.latPipe});
    }
    if(z.measured>0) return {rate:z.measured, how:"measured", flowLph, heads, warnings};
    if(flowLph!=null && z.areaW>0 && z.areaL>0) return {rate:flowLph/(z.areaW*z.areaL), how:"area", flowLph, heads, warnings};
    if(z.headFlow>0 && z.latSpacing>0 && z.risSpacing>0) return {rate:z.headFlow/(z.latSpacing*z.risSpacing), how:"spacing", flowLph, heads, warnings};
    return {rate:null, how:null, flowLph, heads, warnings};
  }

  // Published nozzle tables, so a zone can be filled in by picking head + nozzle + pressure.
  // Flow L/hr and high-angle throw diameter (m) at 0.46 m riser height, by pressure (bar).
  const SPRINKLER_HEADS = {
    "Hunter Xcel-Wobbler": { pressures:[0.69,1.03,1.38,1.72], nozzles:{
      "#6 Gold (2.38 mm)":       {flow:[177,216,250,279],     throwDia:[11.1,12.5,13.7,14.0]},
      "#7 Lime (2.78 mm)":       {flow:[241,295,341,382],     throwDia:[12.2,14.2,14.3,15.4]},
      "#8 Lavender (3.18 mm)":   {flow:[318,388,450,502],     throwDia:[12.8,14.2,14.3,15.7]},
      "#9 Grey (3.57 mm)":       {flow:[409,500,577,645],     throwDia:[13.4,14.3,15.4,16.0]},
      "#10 Turquoise (3.97 mm)": {flow:[504,618,713,797],     throwDia:[13.6,14.9,15.4,16.3]},
      "#11 Yellow (4.37 mm)":    {flow:[611,749,865,968],     throwDia:[13.6,15.4,15.7,16.5]},
      "#12 Red (4.76 mm)":       {flow:[734,899,1038,1161],   throwDia:[14.0,15.4,15.9,16.6]},
      "#13 White (5.16 mm)":     {flow:[863,1056,1222,1365],  throwDia:[14.2,15.6,16.0,16.9]},
      "#14 Blue (5.56 mm)":      {flow:[999,1224,1415,1583],  throwDia:[14.3,15.6,16.2,16.9]},
    }},
  };
  // Flow and throw for a head/nozzle at any pressure, interpolated between the table's columns.
  function sprinklerLookup(model, nozzle, bar){
    const h=SPRINKLER_HEADS[model], n=h && h.nozzles[nozzle];
    if(!n || !(bar>0)) return null;
    const P=h.pressures;
    const at=arr=>{
      if(bar<=P[0]) return arr[0];
      if(bar>=P[P.length-1]) return arr[arr.length-1];
      for(let i=1;i<P.length;i++) if(bar<=P[i]){
        const t=(bar-P[i-1])/(P[i]-P[i-1]); return arr[i-1]+t*(arr[i]-arr[i-1]);
      }
    };
    return {flow:at(n.flow), throwDia:at(n.throwDia), outOfRange: bar<P[0]||bar>P[P.length-1]};
  }

  // Which systems are on a bed, and which overhead zone it sits in. Each walks bed -> block ->
  // farm separately. The old single "Irrigation method" still counts where the two new switches
  // are both blank, so nothing set before they existed changes meaning.
  function irrigSystemsFor(bed, blocks, settings, zones){
    const set=settings||parseIrrigSettings([]);
    const blk=blockMatch(bed, blocks).block;
    const legacy=(o,key)=>{
      if(!o || o.drip!=null || o.overhead!=null || !o.method) return null;
      const m=String(o.method).toLowerCase();
      return key==="overhead" ? m==="overhead" : m!=="overhead";
    };
    const from={};
    const pick=key=>{
      for(const [o,tier] of [[bed,"bed"],[blk,"block"]]){
        if(o && o[key]!=null){ from[key]=tier; return o[key]; }
        const l=legacy(o,key); if(l!=null){ from[key]=tier; return l; }
      }
      from[key]="farm"; return !!set[key];
    };
    const drip=pick("drip"), overhead=pick("overhead");
    const zl=zones||[];
    let zone=null;
    if(bed && bed.zoneId){ zone=zl.find(z=>z.id===bed.zoneId)||null; if(zone) from.zone="bed"; }
    if(!zone && blk && blk.zoneId){ zone=zl.find(z=>z.id===blk.zoneId)||null; if(zone) from.zone="block"; }
    if(!zone && blk){
      // A block with exactly one zone needs no explicit link.
      const mine=zl.filter(z=>z.block && z.block===blk.name);
      if(mine.length===1){ zone=mine[0]; from.zone="block"; }
    }
    return {drip, overhead, zone, from, block:blk};
  }

  // One spec per system that's on, drip first. Never empty: a bed with both switched off still
  // gets its drip spec so the page has something to explain.
  function irrigSpecsFor(bed, blocks, settings, zones){
    const sys=irrigSystemsFor(bed, blocks, settings, zones);
    const out=[];
    if(sys.drip) out.push(irrigSpecFor(bed, blocks, settings, zones, "drip"));
    if(sys.overhead) out.push(irrigSpecFor(bed, blocks, settings, zones, "overhead"));
    if(!out.length){ const s=irrigSpecFor(bed, blocks, settings, zones, "drip"); s.off=true; out.push(s); }
    return out;
  }

  function irrigSpecFor(bed, blocks, settings, zones, forMethod){
    const set=settings||parseIrrigSettings([]);
    const bm=blockMatch(bed, blocks);
    const blk=bm.block;
    const from={};
    const sys=irrigSystemsFor(bed, blocks, set, zones);
    const pick=(key, dflt)=>{
      if(bed && bed[key]!=null && bed[key]!==""){ from[key]="bed"; return bed[key]; }
      if(blk && blk[key]!=null && blk[key]!==""){ from[key]="block"; return blk[key]; }
      from[key]="farm"; return dflt;
    };
    const method = forMethod==="overhead" || forMethod==="drip" ? forMethod
      : (sys.drip ? "drip" : sys.overhead ? "overhead" : "drip");
    from.method = sys.from[method];
    const soil   = pick("soil", set.soil);
    const len=num(bed && bed.len), wid=num(bed && bed.wid);

    if(method==="overhead"){
      // A rate typed on the bed is an override (a catch-can test on that bed). Otherwise the
      // zone's hardware decides, then a block-level figure, then the farm placeholder.
      const zp=zonePrecip(sys.zone);
      let precipRate;
      if(bed && bed.precipRate!=null){ precipRate=bed.precipRate; from.precipRate="bed"; }
      else if(zp.rate>0){ precipRate=zp.rate; from.precipRate="zone"; }
      else precipRate = pick("precipRate", set.precipRate);
      // Whole bed, not a wetted strip — overhead covers everything under the pattern, walkways
      // included on some layouts, but the bed footprint is the number the balance can act on.
      const wetArea = (len!=null && wid!=null) ? len*wid : null;
      const appRateMmHr = precipRate>0 ? precipRate : null;
      return { block:blk, blockName:blk?blk.name:"", blockMatch:bm, from, method,
               zone:sys.zone, zoneHow:from.precipRate==="zone"?zp.how:null, zoneWarnings:zp.warnings,
               soil, awc:soilAWC(soil), precipRate, wetArea, appRateMmHr,
               eff: set.effOverhead,
               // Still sitting on the shipped placeholder, not a catch-can reading. Distinct from
               // the "which tier supplied it" question `from` already answers -- a farm-level value
               // someone deliberately set from their own test is a real number; this checks whether
               // anyone has touched it at all.
               unmeasured: from.precipRate==="farm" && precipRate === IRRIG_DEFAULTS.precipRate,
               known: appRateMmHr!=null && appRateMmHr>0 && wetArea>0 };
    }

    const emitSpacing=pick("emitSpacing", set.emitSpacing);
    const emitFlow   =pick("emitFlow",    set.emitFlow);
    const lines      =pick("lines",       set.lines);
    // Wetted width has a fourth fallback the others don't: the bed's own width. A single dripline
    // does not wet a 1.5 m bed, but two or three do, and the bed width is the closest thing to a
    // measured answer that already exists in the data.
    let wetWidth=pick("wetWidth", set.wetWidth);
    if(wetWidth==null){ wetWidth = wid; if(wetWidth!=null) from.wetWidth="bed size"; }

    // floor(), not round(): a 30 m bed on 30 cm spacing has 100 emitters, and half an emitter
    // delivers nothing.
    const emitters = (len!=null && emitSpacing>0)
      ? Math.floor(len*100/emitSpacing) * Math.max(1, lines||1) : null;
    const flowLph  = emitters!=null && emitFlow!=null ? emitters*emitFlow : null;
    const wetArea  = (len!=null && wetWidth!=null) ? len*wetWidth : null;
    // 1 L spread over 1 m² is 1 mm deep, so L/hr over m² is millimetres per hour with no constant.
    const appRateMmHr = (flowLph!=null && wetArea>0) ? flowLph/wetArea : null;

    return { block:blk, blockName:blk?blk.name:"", blockMatch:bm, from, method,
             emitSpacing, emitFlow, lines, wetWidth, soil, awc:soilAWC(soil),
             emitters, flowLph, wetArea, appRateMmHr,
             eff: set.eff,
             known: appRateMmHr!=null && appRateMmHr>0 };
  }

  // Minutes to put `mm` of water on this bed, and the litres it takes to do it. Efficiency covers
  // everything the model refuses to itemise — distribution uniformity down the line, the wet patch
  // that misses the root zone, evaporation off the surface — in one honest fudge factor, and it
  // differs by method (drip loses much less to wind and evaporation than overhead does), so the
  // default comes from the spec itself rather than one setting applied to every bed regardless.
  function irrigRunTime(spec, mm, eff){
    const e=(eff!=null && eff>0) ? eff
          : (spec && spec.eff>0) ? spec.eff
          : IRRIG_DEFAULTS.eff;
    if(!spec || !spec.known || !(mm>0)) return { minutes:0, litres:0 };
    const minutes = mm / spec.appRateMmHr * 60 / e;
    const litres  = mm * spec.wetArea / e;
    return { minutes, litres };
  }

  /* =========================================================================
     Climate — moved here from roseberry-planner.html
     =========================================================================
     This used to live in the page, where only the page could reach it. The irrigation kernel needs
     the same growth-stage clock to decide which crop coefficient applies on a given day, and the
     weather ingest job runs in Node with no page at all, so it moves down here unchanged. The page
     now delegates to these, so there is still exactly one definition of a crop's adjusted DTM. */

  // Local-time ISO helpers. Deliberately not Date.parse/toISOString: those go through UTC, and a
  // farm at UTC+10 would see every date slip a day for half the year.
  function irIsoToDate(iso){ const [y,m,d]=String(iso).slice(0,10).split("-").map(Number); return new Date(y,m-1,d); }
  function irDateToISO(dt){ return dt.getFullYear()+"-"+String(dt.getMonth()+1).padStart(2,"0")+"-"+String(dt.getDate()).padStart(2,"0"); }
  function irAddDays(iso,n){ const dt=irIsoToDate(iso); dt.setDate(dt.getDate()+(n||0)); return irDateToISO(dt); }
  function irDiffDays(a,b){ if(!a||!b) return null; return Math.round((irIsoToDate(b)-irIsoToDate(a))/86400000); }
  function irDayOfYear(iso){
    const d=irIsoToDate(iso);
    return Math.round((d - new Date(d.getFullYear(),0,0))/86400000);
  }

  // Plants develop on accumulated warmth, not calendar days. We bank the crop's heat requirement
  // forward from its growth-start date through the farm's monthly average temperatures; warm months
  // bank faster (fewer days), cold months slower (more days).
  // CLIMATE.meanC = mean daily temp °C per month (Jan..Dec). Sourced from the farm's own weather
  // station (EasyWeather WIFI4DA1), 1075 daily means over 3 years (Jul 2023 – Jul 2026).
  const CLIMATE = { meanC:[23.8,23.3,21.7,18.6,16.1,12.1,11.8,14.3,16.8,20.6,21.8,23.9] };
  CLIMATE.annual = CLIMATE.meanC.reduce((a,b)=>a+b,0)/12;   // ≈19.0 °C
  const WARM_CROPS = ["tomato","capsicum","chilli","chili","eggplant","cucumber","zucchini",
    "pumpkin","squash","basil","bean","corn","melon","okra","sweet potato"];
  function isWarmCrop(name){ const n=(name||"").toLowerCase(); return WARM_CROPS.some(w=>n.includes(w)); }
  function baseTempFor(name){ return isWarmCrop(name) ? 10 : 4.5; }   // °C threshold
  const CLIMATE_DAMP = 0.5;   // pull toward nominal so the swing matches Heirloom's

  function climateAdjustedDTM(cropName, nominalDTM, startISO){
    if(!startISO || !nominalDTM || nominalDTM<=0) return nominalDTM;
    const base = baseTempFor(cropName);
    const reqGDD = nominalDTM * Math.max(0.5, CLIMATE.annual - base);
    const d = irIsoToDate(startISO);
    const cap = nominalDTM*3 + 60;
    let acc=0, days=0;
    while(acc < reqGDD && days < cap){
      acc += Math.max(0, CLIMATE.meanC[d.getMonth()] - base);
      d.setDate(d.getDate()+1); days++;
    }
    let adj = Math.round(nominalDTM + CLIMATE_DAMP*(days - nominalDTM));
    // warm-season crops are at their genetic minimum in summer — they can't beat the rated days,
    // they only slow down off-season
    if(isWarmCrop(cropName)) adj = Math.max(adj, nominalDTM);
    return Math.max(1, adj);
  }

  /* =========================================================================
     ET0 — FAO-56 Penman-Monteith
     =========================================================================
     Reference evapotranspiration: how much water a short, well-watered grass sward would use on a
     given day. It is the whole basis of the irrigation page — every crop's demand is this number
     scaled by a crop coefficient — so it is also the one calculation here with a published right
     answer to check against, and it is checked (FAO-56 Example 18, Brussels, 3.9 mm/day).

     Everything below is FAO-56 Chapters 3-4 in the paper's own notation, so each line can be read
     against the source rather than trusted. Units: temperature °C, wind m/s at 2 m, radiation
     MJ/m2/day, pressure kPa, result mm/day. */

  const ET0_ALBEDO = 0.23;          // grass reference
  const ET0_SB = 4.903e-9;          // Stefan-Boltzmann, MJ K^-4 m^-2 day^-1
  const ET0_SOLAR_CONST = 0.0820;   // MJ m^-2 min^-1
  const ET0_MAX = 15;               // sanity ceiling, mm/day — above this a sensor has died

  // Saturation vapour pressure at temperature t (kPa). FAO-56 eq. 11.
  function svp(t){ return 0.6108 * Math.exp(17.27*t/(t+237.3)); }

  // Extraterrestrial radiation for a day and latitude, MJ/m2/day. FAO-56 eqs. 21-25. Pure astronomy
  // — no weather in it at all — which is why it doubles as the check that a station's measured
  // solar figure is physically possible.
  function et0Ra(latDeg, doy){
    const phi = latDeg * Math.PI/180;
    const dr  = 1 + 0.033*Math.cos(2*Math.PI*doy/365);
    const dec = 0.409*Math.sin(2*Math.PI*doy/365 - 1.39);
    // Inside the polar circles this argument leaves [-1,1] — clamped so a latitude typo yields a
    // bounded wrong number rather than a NaN propagating silently into every run time.
    const x   = Math.max(-1, Math.min(1, -Math.tan(phi)*Math.tan(dec)));
    const ws  = Math.acos(x);
    return (24*60/Math.PI) * ET0_SOLAR_CONST * dr *
           (ws*Math.sin(phi)*Math.sin(dec) + Math.cos(phi)*Math.cos(dec)*Math.sin(ws));
  }

  // Wind measured at height zw, converted to the 2 m the equation assumes. FAO-56 eq. 47.
  function et0WindTo2m(uz, zw){
    if(uz==null) return null;
    const h = (zw==null||!(zw>0)) ? 2 : zw;
    return h===2 ? uz : uz * 4.87 / Math.log(67.8*h - 5.42);
  }

  // Bound the answer, but never silently: a figure outside this range is not a hot day, it is a
  // dead sensor, and the warning is the part that matters.
  function clampEt0(v, warnings){
    if(v==null || !isFinite(v)) return null;
    if(v < 0 || v > ET0_MAX) warnings.push({code:"et0_out_of_range", value:v});
    return Math.max(0, Math.min(ET0_MAX, v));
  }

  /* Daily ET0.
     `d`:    {date, tmax, tmin, rhMax, rhMin, rhMean, wind, solarMJ | solarW}
     `site`: {lat, elev, anemHeight}
     Returns {et0, method, ...intermediates, warnings}. Never throws, and returns et0 null when
     there is genuinely nothing to work with — a missing day must read as missing, not as a day on
     which the crop used no water. */
  function et0Daily(d, site){
    const S = site||{};
    const lat  = S.lat!=null ? S.lat : IRRIG_DEFAULTS.lat;
    const elev = S.elev!=null ? S.elev : IRRIG_DEFAULTS.elev;
    const warnings = [];
    const out = { et0:null, method:null, warnings };

    const tmax = num(d.tmax), tmin = num(d.tmin);
    if(tmax==null || tmin==null){ warnings.push({code:"no_temp"}); return out; }
    if(tmin > tmax){ warnings.push({code:"temp_inverted", tmax, tmin}); return out; }

    const doy = d.date ? irDayOfYear(d.date) : 1;
    const Ra  = et0Ra(lat, doy);
    // FAO-56 is explicit that this is the mean of the EXTREMES, not the mean of the day's readings.
    const Tmean = (tmax+tmin)/2;
    out.Ra = Ra; out.Tmean = Tmean;

    // Solar: accept MJ/m2/day directly, or a mean W/m2 from the station.
    let Rs = num(d.solarMJ);
    if(Rs==null && num(d.solarW)!=null) Rs = num(d.solarW)*86400/1e6;

    const P = 101.3 * Math.pow((293 - 0.0065*elev)/293, 5.26);
    const gamma = 0.000665 * P;
    const delta = 4098 * svp(Tmean) / Math.pow(Tmean+237.3, 2);

    const es = (svp(tmax) + svp(tmin))/2;
    let ea = null;
    if(num(d.rhMax)!=null && num(d.rhMin)!=null){
      ea = (svp(tmin)*d.rhMax/100 + svp(tmax)*d.rhMin/100)/2;   // eq. 17, the preferred form
    }else if(num(d.rhMean)!=null){
      ea = es * d.rhMean/100;                                    // eq. 19, the fallback
      warnings.push({code:"rh_mean_only"});
    }

    const u2 = et0WindTo2m(num(d.wind), S.anemHeight);

    // Hargreaves-Samani. No solar (or no humidity or wind to use it with) means the full equation
    // cannot run. A temperature-only estimate is roughly +/-15-20% here, which is far better than
    // recording a zero — a zero would read as "the crop used no water today" and quietly suppress
    // an irrigation that was needed.
    if(Rs==null || ea==null || u2==null){
      if(Rs==null) warnings.push({code:"no_solar"});
      if(ea==null) warnings.push({code:"no_humidity"});
      if(u2==null) warnings.push({code:"no_wind"});
      const et0h = 0.0023 * (Tmean+17.8) * Math.sqrt(Math.max(0, tmax-tmin)) * 0.408 * Ra;
      out.et0 = clampEt0(et0h, warnings); out.method = "hargreaves";
      return out;
    }

    const Rso = (0.75 + 2e-5*elev) * Ra;
    // Measured Rs above the clear-sky ceiling is physically impossible, so it means a miscalibrated
    // or wrongly-united sensor. The ratio below is capped at 1 regardless; the warning is what
    // matters, because that is a station fault to fix rather than a weather event.
    if(Rs > Rso*1.05) warnings.push({code:"solar_above_clear_sky", Rs, Rso});

    const Rns = (1-ET0_ALBEDO)*Rs;
    const Rnl = ET0_SB
      * ((Math.pow(tmax+273.16,4) + Math.pow(tmin+273.16,4))/2)
      * (0.34 - 0.14*Math.sqrt(Math.max(0,ea)))
      * (1.35*Math.min(Rso>0 ? Rs/Rso : 1, 1.0) - 0.35);
    const Rn = Rns - Rnl;
    const G = 0;   // daily step: soil heat flux is negligible over 24 h (FAO-56 eq. 42)

    const numer = 0.408*delta*(Rn-G) + gamma*(900/(Tmean+273))*u2*(es-ea);
    const denom = delta + gamma*(1 + 0.34*u2);

    Object.assign(out, { Rs, Rso, Rns, Rnl, Rn, es, ea, u2, delta, gamma, P });
    out.et0 = clampEt0(numer/denom, warnings);
    out.method = "pm";
    return out;
  }

  /* =========================================================================
     Crop coefficients
     =========================================================================
     Single Kc (FAO-56 Table 12), keyed off the rotation family the planner already stores on every
     crop, with a name-substring override for the few that differ sharply from their family. The
     dual Kcb+Ke form is more correct on paper and is deliberately not used: it needs per-bed
     wetted-fraction and evaporation-layer bookkeeping, and the accuracy it buys is smaller than the
     error in guessing the soil texture.

     `zr` is rooting depth in metres and `p` the fraction of available water the crop can draw down
     before it is stressed. Those two feed the trigger point; the Kc numbers feed the demand. */
  const KC_FALLBACK = { ini:0.60, mid:1.00, end:0.90, zr:0.40, p:0.40 };
  const KC_BARE     = { ini:0.30, mid:0.30, end:0.30, zr:0.30, p:0.50 };

  const KC_BY_TYPE = {
    "leafy greens":{ini:0.70,mid:1.00,end:0.95,zr:0.30,p:0.30},
    "leafy":       {ini:0.70,mid:1.00,end:0.95,zr:0.30,p:0.30},
    "salad":       {ini:0.70,mid:1.00,end:0.95,zr:0.30,p:0.30},
    "brassica":    {ini:0.70,mid:1.05,end:0.95,zr:0.45,p:0.40},
    "allium":      {ini:0.70,mid:1.05,end:0.75,zr:0.30,p:0.30},
    "solanaceae":  {ini:0.60,mid:1.15,end:0.80,zr:0.60,p:0.40},
    "nightshade":  {ini:0.60,mid:1.15,end:0.80,zr:0.60,p:0.40},
    "cucurbit":    {ini:0.50,mid:1.00,end:0.80,zr:0.60,p:0.50},
    "root":        {ini:0.50,mid:1.05,end:0.95,zr:0.40,p:0.40},
    "legume":      {ini:0.50,mid:1.05,end:0.90,zr:0.50,p:0.45},
    "potato":      {ini:0.50,mid:1.15,end:0.75,zr:0.45,p:0.35},
    "herb":        {ini:0.60,mid:1.00,end:0.90,zr:0.40,p:0.40},
    "flower":      {ini:0.50,mid:1.00,end:0.85,zr:0.40,p:0.45},
  };
  // Checked before the family table. Sweet corn is the one that matters most: it is nobody's idea
  // of a leafy green but often sits in a family alongside things far shallower-rooted than it.
  const KC_BY_NAME = [
    ["sweet corn", {ini:0.30,mid:1.15,end:1.05,zr:0.60,p:0.50}],
    ["corn",       {ini:0.30,mid:1.15,end:1.05,zr:0.60,p:0.50}],
    ["garlic",     {ini:0.70,mid:1.00,end:0.70,zr:0.30,p:0.30}],
    ["onion",      {ini:0.70,mid:1.05,end:0.75,zr:0.30,p:0.30}],
    ["strawberr",  {ini:0.40,mid:0.85,end:0.75,zr:0.25,p:0.20}],
    ["asparagus",  {ini:0.50,mid:0.95,end:0.30,zr:1.20,p:0.45}],
    ["potato",     {ini:0.50,mid:1.15,end:0.75,zr:0.45,p:0.35}],
  ];

  function kcProfile(cropName, cropType){
    const n=String(cropName||"").toLowerCase();
    const hit=KC_BY_NAME.find(function(e){ return n.indexOf(e[0])>=0; });
    if(hit) return hit[1];
    const t=String(cropType||"").toLowerCase().trim();
    if(KC_BY_TYPE[t]) return KC_BY_TYPE[t];
    const key=Object.keys(KC_BY_TYPE).find(function(k){ return t.indexOf(k)>=0; });
    return key ? KC_BY_TYPE[key] : KC_FALLBACK;
  }

  // Stage boundaries as fractions of the season. Rounded FAO-56 Table 11 proportions for vegetable
  // crops — the exact split matters far less than having development ramp rather than step, which
  // is what stops a bed jumping from 0.70 to 1.15 overnight.
  const KC_STAGES = { ini:0.20, dev:0.50, mid:0.85 };

  // Kc on a given day, from how far through its season the planting is. Before the clock starts the
  // ground is bare; past the end of harvest it is bare again.
  function kcOnDay(prof, frac){
    if(frac==null) return prof.mid;
    if(frac < 0) return KC_BARE.ini;
    const S=KC_STAGES;
    if(frac <= S.ini) return prof.ini;
    if(frac <= S.dev) return prof.ini + (prof.mid-prof.ini)*(frac-S.ini)/(S.dev-S.ini);
    if(frac <= S.mid) return prof.mid;
    if(frac <= 1)     return prof.mid + (prof.end-prof.mid)*(frac-S.mid)/(1-S.mid);
    return prof.end;
  }

  /* =========================================================================
     Soil-water balance
     =========================================================================
     A bucket per bed, walked one day at a time. Each day the crop takes ETc out, rain and any
     logged irrigation put water back, and what is left is the deficit — how many millimetres short
     of field capacity the root zone is right now. When the deficit passes the readily-available
     water for that crop and soil, the bed is due.

     Two things make this honest rather than decorative. The first is that irrigation_events feed
     back in, so watering actually resets the model. The second is that the deficit is capped at
     total available water: without that, one gap in the weather data compounds forever and the
     page ends up recommending a 200 mm run with complete confidence. */

  const IRRIG_INTERCEPTION_MM = 2.0;   // canopy and surface losses before rain reaches the root zone
  const IRRIG_TUNNEL_FACTOR   = 0.75;  // under plastic: no wind, lower ET, and no rain at all
  // How far back the balance starts when nothing is configured. Deliberately short. The bucket only
  // knows about irrigation that has been logged, so every unlogged day pushes the deficit further
  // from the truth; a long default window all but guarantees the model saturates and starts
  // recommending absurd runs. Three weeks is long enough to span a dry spell and short enough that
  // a few missed logs don't compound into nonsense.
  const IRRIG_DEFAULT_DAYS    = 21;

  // How far through its season a planting is on `iso`, as a fraction: 0 at the start of growth,
  // 1 at the end of harvest. Null before the clock starts.
  //
  // The clock starts at transplanting for transplanted crops and at sowing for direct-sown ones,
  // preferring the actual date over the planned one — a planting that went in three weeks late is
  // three weeks less thirsty than the plan says, and using the planned date would have the model
  // watering a bare bed.
  function plantingSeasonFrac(p, iso, dtmDays){
    const start = p.tpActual || p.tp || p.sowActual || p.sow;
    if(!start) return null;
    const startISO = String(start).slice(0,10);
    // End of the season: last harvest if known, else first harvest, else sow plus the crop's
    // (climate-adjusted) days to maturity.
    let endISO = p.h2 || p.h1 || null;
    if(endISO) endISO = String(endISO).slice(0,10);
    if(!endISO){
      const dtm = dtmDays || climateAdjustedDTM(p.crop, num(p.dtm) || 70, startISO);
      endISO = irAddDays(startISO, Math.max(1, Math.round(dtm)));
    }
    const span = irDiffDays(startISO, endISO);
    if(span==null || span<=0) return null;
    const gone = irDiffDays(startISO, iso);
    if(gone==null) return null;
    return gone/span;
  }

  /* The bed's crop coefficient and root-zone parameters on one day.

     A bed can carry several plantings at once, at different stages, so Kc is the bed-metre-weighted
     mean across the occupants with the unplanted metres counted as bare ground. That gives the
     right water DEMAND for the bed as a whole.

     Root depth and depletion fraction are taken as the MINIMUM across occupants instead, because
     they set the trigger, not the demand — and the shallowest-rooted crop is the one that runs out
     of water first. Averaging them would let a deep-rooted tomato's reserves excuse a lettuce
     alongside it drying out, which is precisely the failure this page exists to prevent. */
  function bedCropStateOn(bed, plantings, iso){
    const occupants=[];
    (plantings||[]).forEach(p=>{
      if(p.parked || p.skipped) return;
      if(!p.bedIds || p.bedIds[0]!==bed.id) return;
      const w=groundWindow(p);
      if(!isoWindowsOverlap(iso, iso, w.s, w.e)) return;
      occupants.push(p);
    });

    const bedLen = num(bed.len);
    if(!occupants.length){
      return { kc:KC_BARE.ini, zr:KC_BARE.zr, p:KC_BARE.p, occupants:[], bare:true };
    }

    let kcM=0, usedM=0, zr=Infinity, dep=Infinity;
    const detail=[];
    occupants.forEach(p=>{
      const prof=kcProfile(p.crop, p.cropType || p.type);
      const frac=plantingSeasonFrac(p, iso);
      const kc=kcOnDay(prof, frac);
      // A planting with no recorded bed metres is treated as filling the bed — the same assumption
      // bedUsage() already makes for occupancy, so the two can't disagree about the same bed.
      const m = num(p.bm) != null ? num(p.bm) : (bedLen || 0);
      kcM += kc*m; usedM += m;
      zr = Math.min(zr, prof.zr); dep = Math.min(dep, prof.p);
      detail.push({ id:p.id, crop:p.crop, kc, frac, m });
    });

    const freeM = bedLen!=null ? Math.max(0, bedLen-usedM) : 0;
    const totalM = usedM + freeM;
    const kc = totalM>0 ? (kcM + freeM*KC_BARE.ini)/totalM : KC_BARE.ini;

    return { kc, zr:isFinite(zr)?zr:KC_BARE.zr, p:isFinite(dep)?dep:KC_BARE.p,
             occupants:detail, bare:false, usedM, freeM };
  }

  /* Walk one bed's bucket from `startISO` to `endISO`.

     `ctx` = { weatherByDate, plantings, spec, settings }. Returns the final state plus the whole
     series, because the series is what makes the model arguable — a grower who can see the deficit
     fall to zero on the day it rained will believe the number at the end of it. */
  function irrigBedBalance(bed, ctx, startISO, endISO){
    const wx = ctx.weatherByDate||{};
    const spec = ctx.spec || irrigSpecFor(bed, ctx.blocks, ctx.settings);
    const events = ctx.eventsByBed && ctx.eventsByBed[bed.id] ? ctx.eventsByBed[bed.id] : {};
    const warnings=[], series=[];

    let D=0, missing=0, capped=0;
    let iso=startISO;
    let last=null;

    while(iso <= endISO){
      const o = wx[iso];
      const st = bedCropStateOn(bed, ctx.plantings, iso);
      const taw = spec.awc * st.zr;

      let et0 = o ? num(o.et0) : null;
      if(et0==null){
        missing++;
        // A day with no weather is carried at the trailing mean rather than zero. Zero would read
        // as "the crop used nothing", which understates the deficit and suppresses an irrigation;
        // the trailing mean at least keeps the bucket moving at the rate the week has been going.
        et0 = last!=null ? last : null;
      }else{
        last = et0;
      }

      const etc = et0!=null ? et0 * st.kc * (bed.tunnel ? IRRIG_TUNNEL_FACTOR : 1) : 0;
      const rainRaw = o ? (num(o.rain)||0) : 0;
      const peff = bed.tunnel ? 0 : Math.max(0, rainRaw - IRRIG_INTERCEPTION_MM);
      const irr = events[iso] || 0;

      const before = D;
      D = D + etc - peff - irr;
      if(D < 0) D = 0;
      if(D > taw){ D = taw; capped++; }

      series.push({ date:iso, et0, kc:st.kc, etc, rain:rainRaw, peff, irr, d:D, taw,
                    raw:st.p, bare:st.bare });
      iso = irAddDays(iso, 1);
      void before;
    }

    const st = bedCropStateOn(bed, ctx.plantings, endISO);
    const taw = spec.awc * st.zr;
    // FAO-56 eq. 22: a crop under high evaporative demand wilts at a smaller depletion than the
    // same crop on a mild day, so the trigger moves with the weather rather than sitting still.
    const recentEtc = series.length ? mean_(series.slice(-7).map(s=>s.etc)) : 3;
    const pAdj = Math.max(0.1, Math.min(0.8, st.p + 0.04*(5 - recentEtc)));
    const raw = pAdj * taw;

    // Saturated means the bucket hit the soil's total capacity and stayed there — at which point it
    // has stopped counting and the real deficit is "at least this much", not "this much". It happens
    // for one reason in practice: irrigation was applied and never logged. Reporting it as an
    // ordinary deficit would put a seven-hour run on the screen on the first morning anyone opened
    // the page, which is the fastest possible way to make the whole thing untrustworthy.
    const saturated = taw>0 && D >= taw - 1e-6;
    if(missing) warnings.push({code:"missing_weather_days", days:missing});
    if(capped)  warnings.push({code:"deficit_capped", days:capped});
    if(saturated) warnings.push({code:"balance_saturated"});
    if(!spec.known) warnings.push({code: spec.method==="overhead" ? "no_precip_rate" : "no_dripline_spec"});
    if(spec.known && spec.method==="overhead" && spec.unmeasured) warnings.push({code:"precip_unmeasured"});

    return {
      bed, spec, series, warnings, saturated,
      deficit:D, taw, raw, pAdj, kc:st.kc, zr:st.zr,
      occupants:st.occupants, bare:st.bare,
      stress: raw>0 ? D/raw : 0,
      needsWater: raw>0 && D >= raw,
      // Days until the deficit reaches the trigger at the recent rate. This is the number that
      // plans a week, rather than only answering about today.
      daysToTrigger: (recentEtc>0.05 && raw>D) ? (raw-D)/(recentEtc||1) : 0,
    };
  }

  function mean_(a){ const v=a.filter(x=>x!=null&&isFinite(x)); return v.length ? v.reduce((x,y)=>x+y,0)/v.length : 0; }

  // Value at percentile P of a set of {value, weight} pairs, weights being bed metres so a 45 m bed
  // counts for more than a 12 m one.
  //
  // Sorted by `value` — the millimetres — and that ordering is load-bearing. Sorting by the stress
  // ratio instead was tried first, on the reasoning that urgency is stress rather than depth, and
  // it produced a percentile that was not monotone in P: the most-stressed bed is not necessarily
  // the deepest-deficit one, so raising the slider could ask for LESS water. A control that moves
  // the wrong way is worse than a slightly cruder rule, and the stress ranking still does its real
  // job — deciding which beds are urgent, and in what order they are shown.
  function weightedPercentile(items, P){
    if(!items.length) return 0;
    const sorted=items.slice().sort((a,b)=>a.value-b.value);
    const total=sorted.reduce((s,i)=>s+(i.weight||0),0);
    if(total<=0) return sorted[Math.min(sorted.length-1, Math.floor(sorted.length*P/100))].value;
    const want=total*Math.max(0,Math.min(100,P))/100;
    let acc=0;
    for(const it of sorted){ acc += (it.weight||0); if(acc >= want) return it.value; }
    return sorted[sorted.length-1].value;
  }

  /* Turn a block's per-bed deficits into one run time.

     One valve waters the whole block, so whatever number is chosen, some beds get too much and
     others too little. Two rules resolve that:

       1. Aim at the Pth percentile of the block's deficits, ranked by stress and weighted by bed
          metres. P defaults to 75 — cover three-quarters of the demand and accept that the driest
          quarter runs a little short. P=100 is "match the driest bed", P=50 a weighted median, so
          the grower can dial the compromise seasonally against what they actually see.

       2. Never exceed the smallest bed's deficit plus a little overshoot. Water past that is
          drainage: it goes below the root zone, taking nitrate with it, and on clay loam it also
          means an anaerobic root zone. This is a hard ceiling, a min not an average, and it
          overrides the percentile whenever the block's spread is wide.

     When the ceiling bites, the shortfall is not hidden — it comes back as `short`, so the page can
     name the beds that will still be dry afterwards. A follow-up the grower can act on beats a
     cleverer single number they can't check. */
  function irrigBlockPlan(blockName, balances, settings){
    const set = settings || parseIrrigSettings([]);
    const P = set.percentile!=null ? set.percentile : IRRIG_DEFAULTS.percentile;
    const over = set.overshoot!=null ? set.overshoot : IRRIG_DEFAULTS.overshoot;
    const warnings=[];

    const usable = balances.filter(b=>b.spec && b.spec.known);
    if(!usable.length){
      return { block:blockName, beds:balances, targetMm:0, minutes:0, litres:0,
               needsWater:false, warnings:[{code:"no_usable_beds"}] };
    }

    const items = usable.map(b=>({
      key: b.stress, value: b.deficit, weight: num(b.bed.len) || 1,
    }));
    let target = weightedPercentile(items, P);

    // The ceiling: never put on more than the wettest bed can take without draining.
    //
    // Bare beds are excluded from it. They have no roots to suffocate and no crop whose nitrate is
    // worth conserving, and leaving them in makes one empty bed veto irrigation for everything
    // around it — a block with a single fallow bed watered yesterday would be held to a couple of
    // millimetres while the crop beside it sat two-and-a-half times past its trigger. That is the
    // behaviour that would get the page ignored. They are still reported as over-watered below, so
    // the cost of the choice stays visible.
    const ceilingBeds = usable.filter(b => !b.bare);
    const ceiling = ceilingBeds.length
      ? Math.min(...ceilingBeds.map(b => b.deficit + over*b.taw))
      : Infinity;
    let ceilingBit = false;
    if(isFinite(ceiling) && target > ceiling){ target = ceiling; ceilingBit = true; }
    if(target < 0) target = 0;

    // Who this compromise leaves wrong, and by how much.
    const beds = usable.map(b=>{
      const after = b.deficit - target;
      return Object.assign({}, b, {
        applied: target,
        after,                                   // >0 still short, <0 past field capacity
        shortMm: after > 0.5 ? after : 0,
        overMm: after < -0.5 ? -after : 0,
        drains: after < -over*b.taw,
      });
    });

    const short = beds.filter(b=>b.shortMm > 0.5);
    if(ceilingBit && short.length) warnings.push({code:"block_split_needed", beds:short.map(b=>b.bed.name)});
    if(beds.some(b=>b.drains)) warnings.push({code:"over_capacity", beds:beds.filter(b=>b.drains).map(b=>b.bed.name)});

    // Run time is set by the driest bed's own spec — its dripline, or its measured precipitation
    // rate — since one valve means one duration; each bed's own litres then differ because their
    // hardware does. Each irrigRunTime() call takes its efficiency from that bed's own spec (drip
    // vs overhead), not one setting applied to every bed regardless of method.
    const worst = beds.slice().sort((a,b)=>b.stress-a.stress)[0];
    const rt = irrigRunTime(worst.spec, target);
    const litres = beds.reduce((s,b)=> s + irrigRunTime(b.spec, target).litres, 0);
    // Flow-rate aggregation only means anything for drip (head flow isn't modelled for overhead —
    // wobbler output varies too much with pressure to trust a formula, same reasoning as the
    // application rate itself) — overhead beds contribute 0 and are silently excluded from the
    // pump-capacity check. A block mixing drip and overhead on one valve is unusual in practice; if
    // it happens here, this check under-reports true flow for it.
    const blockFlow = beds.reduce((s,b)=> s + (b.spec.method==="drip" ? (b.spec.flowLph||0) : 0), 0);

    if(set.pumpFlow && blockFlow > set.pumpFlow){
      warnings.push({code:"over_pump", blockFlowLph:blockFlow, pumpLph:set.pumpFlow});
    }
    // Overhead legitimately runs at a higher precipitation rate than drip — it's spread across the
    // whole bed rather than concentrated in a narrow wetted strip — so "too fast" and "too slow"
    // sit at different thresholds for each method rather than one band for both.
    const APP_RATE_BAND = { drip:{low:3, high:15}, overhead:{low:5, high:25} };
    beds.forEach(b=>{
      const rate=b.spec.appRateMmHr; if(!(rate>0)) return;
      const band=APP_RATE_BAND[b.spec.method]||APP_RATE_BAND.drip;
      if(rate<band.low)  warnings.push({code:"low_app_rate",  mmPerHr:rate, method:b.spec.method, bed:b.bed.name});
      if(rate>band.high) warnings.push({code:"high_app_rate", mmPerHr:rate, method:b.spec.method, bed:b.bed.name});
    });

    // If the beds driving this recommendation have saturated, the number is a lower bound on a
    // quantity the model no longer knows. The page shows a prompt to log a run instead of minutes.
    const saturated = beds.some(b => b.saturated && b.needsWater);
    if(saturated) warnings.push({code:"uncalibrated"});

    return {
      block: blockName, saturated,
      beds: beds.sort((a,b)=>b.stress-a.stress),
      targetMm: target, minutes: rt.minutes, litres, blockFlowLph: blockFlow,
      needsWater: beds.some(b=>b.needsWater),
      driest: beds[0],
      // Soonest any bed in the block hits its trigger — what makes "ok, 4 days away" possible.
      daysToTrigger: Math.min(...beds.map(b=>b.daysToTrigger)),
      ceilingBit, warnings,
    };
  }

  // Index logged irrigation as bedId -> ISO date -> millimetres, which is the shape the day walk
  // wants. An event with no beds listed covers every bed in its block, which is the normal case:
  // one valve, everything under it.
  function indexIrrigationByBed(events, beds, blocks){
    const out={};
    const bedsByBlock={};
    (beds||[]).forEach(b=>{
      const blk=blockForBed(b, blocks);
      const key=blk ? blk.name : (b.block||"");
      (bedsByBlock[key] ||= []).push(b);
    });
    (events||[]).forEach(e=>{
      if(!e.date || e.mm==null) return;
      const targets = (e.bedIds && e.bedIds.length)
        ? e.bedIds
        : (bedsByBlock[e.block]||[]).map(b=>b.id);
      targets.forEach(id=>{
        out[id] ||= {};
        out[id][e.date] = (out[id][e.date]||0) + e.mm;
      });
    });
    return out;
  }

  /* The whole page in one call: every block, ordered most urgent first.
     `data` = {beds, blocks, plantings, weatherByDate, irrigEvents, irrigSettings}. */
  function irrigPlan(data, todayISO){
    const set = data.irrigSettings || parseIrrigSettings([]);
    const today = todayISO || irDateToISO(new Date());
    const start = set.start || irAddDays(today, -IRRIG_DEFAULT_DAYS);
    const eventsByBed = indexIrrigationByBed(data.irrigEvents, data.beds, data.blocks);

    const ctx = { weatherByDate:data.weatherByDate||{}, plantings:data.plantings||[],
                  blocks:data.blocks||[], settings:set, eventsByBed };

    // One recommendation per valve. Drip is valved per block; overhead per zone (AB and I each
    // have two). A bed with both systems sits in both lists — the soil balance is the same bed,
    // only the run time differs — and the grower picks which one to open.
    const byValve={}, valveMeta={};
    (data.beds||[]).forEach(bed=>{
      irrigSpecsFor(bed, data.blocks, set, data.irrigZones).forEach(spec=>{
        const bal = irrigBedBalance(bed, Object.assign({}, ctx, {spec}), start, today);
        const blockName = spec.blockName || bed.block || "—";
        const key = spec.method==="overhead"
          ? (spec.zone ? spec.zone.name : `${blockName} · overhead`)
          : (spec.off ? blockName : `${blockName} · drip`);
        (byValve[key] ||= []).push(bal);
        valveMeta[key] ||= {method:spec.off?null:spec.method, zone:spec.method==="overhead"?spec.zone:null, blockName};
      });
    });

    const blocks = Object.keys(byValve)
      .map(name => Object.assign(irrigBlockPlan(name, byValve[name], set), valveMeta[name]))
      .sort((a,b)=>{
        if(a.needsWater !== b.needsWater) return a.needsWater ? -1 : 1;
        return (b.driest ? b.driest.stress : 0) - (a.driest ? a.driest.stress : 0);
      });

    const obs = data.weatherObs || [];
    const latest = obs.length ? obs[obs.length-1] : null;
    const staleDays = latest ? irDiffDays(String(latest.date).slice(0,10), today) : null;

    return { today, start, blocks, latest, staleDays,
             rain7: sumRecent(obs, today, 7, "rain"),
             et07:  sumRecent(obs, today, 7, "et0") };
  }

  function sumRecent(obs, todayISO, days, key){
    const from = irAddDays(todayISO, -(days-1));
    let s=0, n=0;
    (obs||[]).forEach(o=>{
      const d=String(o.date).slice(0,10);
      if(d>=from && d<=todayISO && num(o[key])!=null){ s+=num(o[key]); n++; }
    });
    return n ? s : null;
  }

  return {
    CFG, num, PG_TABLES, AT_ID_TO_PG, parseVarietyMix, varietyLabel,
    IRRIG_DEFAULTS, SOIL_TYPES, soilAWC,
    parseBlocks, parseWeatherObs, indexWeatherByDate, parseIrrigationEvents, parseIrrigSettings,
    blockForBed, blockMatch, irrigSpecFor, irrigSpecsFor, irrigSystemsFor, irrigRunTime,
    parseSeeders, parseSeederRollers, parseSowingRecords, seederSpacing,
    JANG_ROLLERS, JANG_SPROCKETS, rollerHoles, jangRollerSuggest,
    parseIrrigZones, zonePrecip, zoneHeads, SPRINKLER_HEADS, sprinklerLookup, triBool,
    CLIMATE, WARM_CROPS, isWarmCrop, baseTempFor, CLIMATE_DAMP, climateAdjustedDTM,
    irIsoToDate, irDateToISO, irAddDays, irDiffDays, irDayOfYear,
    svp, et0Ra, et0WindTo2m, et0Daily, ET0_MAX,
    KC_BY_TYPE, KC_BY_NAME, KC_FALLBACK, KC_BARE, KC_STAGES, kcProfile, kcOnDay,
    IRRIG_INTERCEPTION_MM, IRRIG_TUNNEL_FACTOR, IRRIG_DEFAULT_DAYS,
    plantingSeasonFrac, bedCropStateOn, irrigBedBalance, weightedPercentile,
    irrigBlockPlan, indexIrrigationByBed, irrigPlan,
    DEFAULT_KEYS, SELECT_DEFAULT_KEYS, PLANTING_DEFAULT_KEYS, readDefaultFields, yieldFromSpacing,
    STATUS_ORDER, statusRank, apLifecycle,
    wkParse, wkISO, wkMonday, wkAddDays, wkSameDay,
    ctTaskById, bedNameOf, wkCollect, nextMilestoneStep, buildMilestonePatch,
    bedShares, bedShare,
    CU_MS_LABEL, cuAdd, cuDiff, cuLive, cuMovable, cuGroundStart, cuGroundEnd, cuBedAfter,
    cuNextSowing, cuGroupPos, cuShift, cuClashes, cuPlanChange, cuClashFixes, cuSetH2, cuWrites,
    cuWeekDue, cuCollect,
    TARP_STATUS_ORDER, TARP_STEPS, tarpStep, tarpRank, buildTarpPatch,
    parsePlantingTaskRecord, parseCropsAndDefs, parseBeds, parseTasks, parsePlantings, parseTarpings,
    parseBedIssues, parseBedPrepEvents, parseBedPrepTargets, parseBedPrepPlan,
    bpOperations, bpPlanForWeek, bpBedOrder, rangesOverlap, bedConflicts,
    parseBedZones, zoneMatchesPlanting, zoneRemaining,
    parseMapFeatures, mapFeatureLength,
    parseSprayProducts, parseSprayMixes, parseSprayMixItems, parseSprayApplications,
    parseSprayApplicationItems, attachSprayItems, mixWhp, safeAfterISO, bedWhpActive,
    SPRAYERS_DEFAULT, sprayersFrom, tanksToLitres, valvesList, bedsForValves, bedsForZones,
    parseSprayZones, parseCropPlans, planStepDate, comingUp, isFertPrepOp, fertDueThisWeek,
    parseFieldWalks, parseWalkObservations, parseWalkLists, parseWalkListItems, attachWalkItems,
    parseFieldWalkTags,
    FARM_INFO_CATS, parseFarmInfo, farmInfoSort,
    FERT_UNITS, FERT_BED_M2, fertKgPerBed,
    MAZZEI_878, INJ_KPA_PER_PSI, INJ_LPM_PER_GPM, INJ_LPH_PER_GPH,
    injToPsi, injFromPsi, injToGpm, injSuctionAt, injBlock, injCalc,
    parseFertPrograms, parseFertRounds, parseFertItems,
    FERT_METHODS, parseFertApplications, parseFertApplicationItems, attachFertItems, fertBedsDone,
    parseFertProducts, fertCostPerUnit, indexFertProducts, fertBedArea, fertToBaseUnit,
    fertLineCost, fertRoundCost, fertProgramRunsOnBlock, plantingsForBed, roundForPlantingIndex,
    fertSeasonForecast, fertActualCost, fertTaskCost, fertUnpricedProducts,
    SUGGEST_WEIGHTS, groundWindow, isoWindowsOverlap, indexPlantingsByBed, scoreBedCandidate,
    suggestBedsForPlanting, suggestBedsForUnassigned,
    createAirtableClient,
  };
});
