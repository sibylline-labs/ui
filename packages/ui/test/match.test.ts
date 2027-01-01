import { expect, test } from "bun:test";
import { matchOptions, type SearchOption } from "../src/match.ts";

const STATIONS = [
  { value: "LAN", label: "Lancaster", hint: "LAN" },
  { value: "EUS", label: "London Euston", hint: "EUS" },
  { value: "MAN", label: "Manchester Piccadilly", hint: "MAN" },
  { value: "MCV", label: "Manchester Victoria", hint: "MCV" },
  { value: "VIC", label: "London Victoria", hint: "VIC", keywords: "Gatwick" },
];
const find = (query: string) => matchOptions(STATIONS, query).map(({ value }) => value);

// admits: algorithmic: a code typed in full has to beat every name it begins, or Enter chooses the wrong station.
test.each([
  ["man", ["MAN", "MCV"]],
  ["vic", ["VIC", "MCV"]],
  ["LAN", ["LAN"]],
  ["  eus ", ["EUS"]],
  ["gatwick", ["VIC"]],
  ["zzz", []],
])("%p finds its best match first", (query, found) => expect(find(query)).toEqual(found));

// admits: algorithmic: a field opened on its chosen value holds that value's text, which would otherwise match only itself.
test("an untouched field offers every option", () => {
  expect(find("")).toHaveLength(5);
  expect(find("London Euston (EUS)")).toHaveLength(5);
});

const PADDINGTON: readonly SearchOption[] = [
  { value: "PAD", label: "London Paddington", hint: "PAD", keywords: "London Paddington" },
  { value: "PADE", label: "Paddington (Elizabeth line)", hint: "PADE" },
  { value: "NPAD", label: "New Paddington", hint: "NPAD", keywords: "" },
  { value: "ELIZ", label: "Old Ddington", hint: "ELIZ" },
];

// admits: algorithmic: an exact or prefix keyword match must rank at tier 1 alongside a name start so option order decides ties and earlier terminals win.
test.each([
  ["paddington", ["PAD", "PADE", "NPAD"]],
  ["padd", ["PAD", "PADE", "NPAD"]],
  ["PADDINGTON", ["PAD", "PADE", "NPAD"]],
  ["  padd  ", ["PAD", "PADE", "NPAD"]],
  ["london pad", ["PAD"]],
  // Exact hint code remains tier 0 and beats both name-start and keyword-start tier-1 matches.
  ["pad", ["PAD", "PADE", "NPAD"]],
  // Mid-word substring inside a keyword stays at tier 3 and never beats a later-word label start (tier 2).
  ["ddington", ["ELIZ", "PAD", "PADE", "NPAD"]],
])("keyword ranking for %p orders exact code, keyword/name start, later word, then substring", (query, expected) => {
  expect(matchOptions(PADDINGTON, query).map(({ value }) => value)).toEqual(expected);
});

// admits: algorithmic: a tier-1 keyword start beats a tier-2 later-word label match even when the label match comes earlier, and exact code still beats a keyword start.
test("keyword start beats earlier later-word label match while losing to exact hint code", () => {
  const options: readonly SearchOption[] = [
    { value: "LATER", label: "South Gatwick", hint: "SGW" },
    { value: "KEY", label: "London Victoria", hint: "VIC", keywords: "Airport Gatwick" },
    { value: "CODE", label: "West Terminal", hint: "GAT" },
  ];
  expect(matchOptions(options, "gatwick").map(({ value }) => value)).toEqual(["KEY", "LATER"]);
  expect(matchOptions(options, "gat").map(({ value }) => value)).toEqual(["CODE", "KEY", "LATER"]);
});
