import type { SearchOption } from "@sibylline-labs/ui";

/** Enough of the network to outgrow one list. */
const NAMES = {
  KGX: "London King's Cross", EUS: "London Euston", PAD: "London Paddington", VIC: "London Victoria", WAT: "London Waterloo",
  LST: "London Liverpool Street", LBG: "London Bridge", STP: "London St Pancras International", MYB: "London Marylebone",
  CHX: "London Charing Cross", CST: "London Cannon Street", FST: "London Fenchurch Street", MAN: "Manchester Piccadilly",
  MCV: "Manchester Victoria", BHM: "Birmingham New Street", BMO: "Birmingham Moor Street", LDS: "Leeds", YRK: "York",
  NCL: "Newcastle", EDB: "Edinburgh", GLC: "Glasgow Central", GLQ: "Glasgow Queen Street", ABD: "Aberdeen", INV: "Inverness",
  DEE: "Dundee", PTH: "Perth", STG: "Stirling", CDF: "Cardiff Central", SWA: "Swansea", NWP: "Newport", BRI: "Bristol Temple Meads",
  BPW: "Bristol Parkway", BTH: "Bath Spa", EXD: "Exeter St Davids", PLY: "Plymouth", PNZ: "Penzance", TRU: "Truro", RDG: "Reading",
  OXF: "Oxford", CBG: "Cambridge", NRW: "Norwich", IPS: "Ipswich", PBO: "Peterborough", LEI: "Leicester", NOT: "Nottingham",
  DBY: "Derby", SHF: "Sheffield", DON: "Doncaster", HUL: "Hull", LIV: "Liverpool Lime Street", CTR: "Chester", CRE: "Crewe",
  PRE: "Preston", LAN: "Lancaster", CAR: "Carlisle", SOU: "Southampton Central", BMH: "Bournemouth", BTN: "Brighton",
};

export const STATIONS: readonly SearchOption[] = Object.entries(NAMES).map(([value, label]) => ({ value, label, hint: value }));
